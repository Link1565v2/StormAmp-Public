"""Logins: everyone signs in with Plex (plexauth.py), the server owner included.

A sign-in gets a random session token in an HttpOnly cookie; only the token's SHA-256 is
kept (sessions.json), so restarting the app doesn't log devices out and a copied sessions
file can't be used to log in. A session lasts SESSION_DAYS from when the device last used
it, so a device in regular use stays logged in. Each session belongs to a user: "owner"
(the server owner's Plex account), or "plex:<account id>".
"""
import base64
import hashlib
import hmac
import json
import re
import os
import secrets
import threading
import time

import jsonstore

SESSION_DAYS = 30                # (180 until 2026-11-12: sessions from then are cut down as they're read)
OLD_SESSION_DAYS = 180
COOKIE = "ppe_session"
OWNER = "owner"
STREAM_KEY_HOURS = 12
COVER_DAYS = 30            # how long a now-playing cover's public address lasts (Show On Discord)
API_SCOPES = ("read", "control", "play", "tvapps")   # (play, 2026-11-13: control, and choosing what plays: keyplay.py;
# tvapps, 27 Dec 2026: the owner's only, updating the Samsung TV app: samsungtv.py)
MAX_API_KEYS = 10
KEY_LOCK_DAYS = 30   # (a person no longer allowed API keys: theirs are locked this long, then deleted)


def _damaged(path, e):
    # (damaged, e.g. cut short, and no good copy before it: said plainly, and never started over it, which would
    # write an empty one)
    raise SystemExit(f"{path} is damaged ({e}). Put back a copy from a backup, or move it away to start "
                     f"without it (settings.json: StormAmp is set up again; sessions.json: everyone signs in again).") from None


def _read(path, default):
    """The file; damaged → the copy before it (.prev, jsonstore); damaged with none → stop, saying so."""
    return jsonstore.load_strict(path, default, _damaged)


def _write(path, data, forget=False):
    """Saved safely (jsonstore: fsync, the copy before kept as .prev; audit 2026-11-27 L10), as it was written
    before (indent 1). forget: something was taken away on purpose (a session ended, a key revoked), so the
    copy before goes too: a damaged file later can't bring it back."""
    jsonstore.save(path, data, indent=1)
    if forget:
        jsonstore.forget_prev(path)


def _token_key(token):
    return hashlib.sha256(token.encode("ascii", "replace")).hexdigest()


class Auth:
    # StormLight was called Marquee VR until 24 Dec 2026: sign-ins named before then, or by a copy from before
    RENAMED = {"Marquee VR": "StormLight", "Marquee VR on Quest": "StormLight on Quest", "Marquee VR on PC": "StormLight on PC"}

    def __init__(self, settings_path):
        self.path = settings_path
        self.sessions_path = os.path.join(os.path.dirname(os.path.abspath(settings_path)), "sessions.json")
        self._lock = threading.Lock()
        self.settings = _read(self.path, {})
        # sha256(token) -> {"exp": expiry, "uid": user}; older files hold just the expiry (owner)
        self._sessions = {k: v if isinstance(v, dict) else {"exp": v, "uid": OWNER}
                          for k, v in _read(self.sessions_path, {}).items()}
        # a session from when they lasted OLD_SESSION_DAYS ends SESSION_DAYS after it was last used (its expiry was
        # set OLD_SESSION_DAYS on from then, or "seen" says later)
        now = time.time()
        for s in self._sessions.values():
            if s["exp"] > now + SESSION_DAYS * 86400:
                last = max(s.get("seen") or 0, s["exp"] - OLD_SESSION_DAYS * 86400)
                s["exp"] = min(s["exp"], last + SESSION_DAYS * 86400)
        self.keys_path = os.path.join(os.path.dirname(os.path.abspath(settings_path)), "apikeys.json")
        self._keys = _read(self.keys_path, {})   # sha256(key) -> {"uid", "name", "scope", "since", "seen"}

    # API keys (2026-11-12, for Home Assistant and the like): each person makes their own in Settings, names it and
    # says what it may do: "read" (their players and what's on them, and cover art) or "control" (that, and play,
    # pause, skip, seek, volume, shuffle, repeat on them). Never the library, playlists, settings or sign-in (app.py
    # API_KEY_PATHS). The key is shown once; only its SHA-256 is kept, like sessions. It never expires, but can be
    # revoked, and goes when the person is signed out everywhere or loses access to the server.
    def has_sessions(self):
        """Is anyone signed in at all?"""
        return bool(self._sessions)

    def new_api_key(self, uid, name, scope):
        if scope not in API_SCOPES:
            raise ValueError("Unknown scope")
        name = re.sub(r"\s+", " ", str(name or "")).strip()[:60]
        if not name:
            raise ValueError("Give the key a name")
        key, now = "sak_" + secrets.token_urlsafe(32), int(time.time())
        with self._lock:
            if sum(1 for v in self._keys.values() if v["uid"] == uid) >= MAX_API_KEYS:
                raise ValueError(f"You already have {MAX_API_KEYS} keys. Revoke one first.")
            self._keys[_token_key(key)] = {"uid": uid, "name": name, "scope": scope, "since": now, "seen": None}
            _write(self.keys_path, self._keys)
        return key

    def api_key(self, key):
        """(user, scope) for a valid key, else None. Its last use is kept to within 5 minutes (written with the
        next change, like sessions)."""
        if not key or not key.startswith("sak_"):
            return None
        self._purge_locked()
        k = self._keys.get(_token_key(key))
        if not k or k.get("locked"):
            return None
        now = int(time.time())
        if now - (k.get("seen") or 0) >= 300:
            k["seen"] = now
        return k["uid"], k["scope"]

    def api_keys_of(self, uid):
        """This person's keys, newest first. An id is the start of the key's hash: it names the key, and can't be
        used as one."""
        self._purge_locked()
        out = [{"id": h[:16], "name": v["name"], "scope": v["scope"], "since": v["since"], "seen": v.get("seen"),
                **({"locked": v["locked"], "deleteAt": v["locked"] + KEY_LOCK_DAYS * 86400} if v.get("locked") else {})}
               for h, v in list(self._keys.items()) if v["uid"] == uid]
        return sorted(out, key=lambda x: -x["since"])

    # A person no longer allowed API keys (2026-11-13, Settings > People): their keys are locked (refused, as if
    # revoked) for KEY_LOCK_DAYS, then deleted; allowed again before then, they work again as they were. The owner
    # can also delete them at once (wipe_api_keys).
    def api_key_locked(self, key):
        """When this key was locked, if it's a locked key (to say so, rather than "not valid"); else None."""
        k = self._keys.get(_token_key(key or "")) if (key or "").startswith("sak_") else None
        return k.get("locked") if k else None

    def lock_api_keys(self, uid):
        """Lock this person's keys (those not locked already). How many."""
        now, n = int(time.time()), 0
        with self._lock:
            for v in self._keys.values():
                if v["uid"] == uid and not v.get("locked"):
                    v["locked"], n = now, n + 1
            if n:
                _write(self.keys_path, self._keys, forget=True)
        return n

    def unlock_api_keys(self, uid):
        """Their locked keys work again (allowed again before they were deleted). How many."""
        n = 0
        with self._lock:
            for v in self._keys.values():
                if v["uid"] == uid and v.pop("locked", None):
                    n += 1
            if n:
                _write(self.keys_path, self._keys)
        return n

    def wipe_api_keys(self, uid):
        """Delete all this person's keys now (locked or not). How many."""
        with self._lock:
            n = sum(1 for v in self._keys.values() if v["uid"] == uid)
            self._drop_keys(uid)
        return n

    def _purge_locked(self):
        """Delete keys locked KEY_LOCK_DAYS ago or more."""
        old = time.time() - KEY_LOCK_DAYS * 86400
        if not any(v.get("locked") and v["locked"] <= old for v in self._keys.values()):
            return
        with self._lock:
            self._keys = {h: v for h, v in self._keys.items() if not (v.get("locked") and v["locked"] <= old)}
            _write(self.keys_path, self._keys, forget=True)

    def revoke_api_key(self, uid, kid):
        """Revoke one of this person's keys by its id. Whether it did."""
        with self._lock:
            gone = [h for h, v in self._keys.items() if v["uid"] == uid and h[:16] == kid]
            for h in gone:
                del self._keys[h]
            if gone:
                _write(self.keys_path, self._keys, forget=True)
        return bool(gone)

    def _drop_keys(self, uid=None):
        """(holding the lock) Revoke this person's keys, or with None everyone's."""
        before = len(self._keys)
        self._keys = {h: v for h, v in self._keys.items() if uid is not None and v["uid"] != uid}
        if len(self._keys) != before:
            _write(self.keys_path, self._keys, forget=True)

    def save_setting(self, key, value):
        """Store (or with None, remove) a setting."""
        with self._lock:
            if value is None:
                self.settings.pop(key, None)
            else:
                self.settings[key] = value
            _write(self.path, self.settings)

    def new_session(self, uid, device=""):
        """A new session token for this user. `device`: what it's on, in a few words (Signed-In Devices)."""
        token, now = secrets.token_urlsafe(32), time.time()
        with self._lock:
            self._sessions = {k: v for k, v in self._sessions.items() if v["exp"] > now}
            self._sessions[_token_key(token)] = {"exp": now + SESSION_DAYS * 86400, "uid": uid, "since": int(now),
                                                 "seen": int(now), "dev": str(device or "")[:80]}
            _write(self.sessions_path, self._sessions)
        return token

    # Signed-In Devices (2026-11-11): each session also keeps what it's on ("dev"), when it was made ("since"),
    # when it was last used ("seen", to within 5 minutes; kept in memory and written with the next change, so
    # after a restart it can be up to a day behind) and whether that was from outside ("away"). Ones from
    # before have none of these: what they're on is filled in when they're next used, and "seen" is worked
    # out from the expiry.
    def touch(self, token, device="", away=None):
        """This session's in use now."""
        with self._lock:                          # (audit 2026-11-17: the writes below iterate it)
            s = self._sessions.get(_token_key(token or ""))
            if not s:
                return
            now = int(time.time())
            if now - s.get("seen", 0) >= 300:
                s["seen"] = now
                if away is not None:
                    s["away"] = bool(away)
            if device and not s.get("dev"):
                s["dev"] = str(device)[:80]

    def sessions_of(self, uid, token=None):
        """This person's sessions: the one asking (`token`) first, then the latest used. An id is the start
        of the token's hash: it names the session, and can't be used to sign in."""
        cur, now = _token_key(token or ""), time.time()
        out = [{"id": k[:16], "device": self.RENAMED.get(s.get("dev"), s.get("dev") or ""), "since": s.get("since"),
                "seen": s.get("seen") or int(s["exp"] - SESSION_DAYS * 86400), "away": s.get("away"), "current": k == cur}
               for k, s in list(self._sessions.items()) if s["uid"] == uid and s["exp"] > now]
        return sorted(out, key=lambda x: (not x["current"], -x["seen"]))

    def end_session(self, uid, sid, keep=None):
        """End one of this person's sessions by its id, or with no id all of them; never the one asking
        (`keep`: that's Log Out). How many ended."""
        mine = _token_key(keep or "")
        with self._lock:
            gone = [k for k, s in self._sessions.items() if s["uid"] == uid and k != mine and (sid is None or k[:16] == sid)]
            for k in gone:
                del self._sessions[k]
            if gone:
                _write(self.sessions_path, self._sessions, forget=True)
        return len(gone)

    def end_device(self, uid, device):
        """End this person's sessions on exactly this device (by its Signed-In Devices name): one that's
        signing in again replaces its older ones (the watch app, reinstalled, can't sign those out). How many."""
        with self._lock:
            gone = [k for k, s in self._sessions.items() if s["uid"] == uid and s.get("dev") == device]
            for k in gone:
                del self._sessions[k]
            if gone:
                _write(self.sessions_path, self._sessions, forget=True)
        return len(gone)

    def user(self, token):
        """The session's user, or None if it isn't a valid session."""
        s = self._sessions.get(_token_key(token)) if token else None
        return s["uid"] if s and s["exp"] > time.time() else None

    def valid(self, token):
        return self.user(token) is not None

    def clear_sessions(self):
        """Log everyone out (a different Plex server was chosen)."""
        with self._lock:
            self._sessions = {}
            _write(self.sessions_path, self._sessions, forget=True)
            self._drop_keys()

    def end_user(self, uid):
        """Log this user out everywhere."""
        with self._lock:
            self._sessions = {k: v for k, v in self._sessions.items() if v["uid"] != uid}
            _write(self.sessions_path, self._sessions, forget=True)
            self._drop_keys(uid)

    def refresh(self, token):
        """Push a valid session's expiry back to SESSION_DAYS from now. Returns True when
        it did (at most about once a day per session), so the cookie can be re-sent."""
        key, now = _token_key(token or ""), time.time()
        with self._lock:
            s = self._sessions.get(key)
            if not s or s["exp"] <= now or s["exp"] > now + (SESSION_DAYS - 1) * 86400:
                return False
            s["exp"] = now + SESSION_DAYS * 86400
            _write(self.sessions_path, self._sessions)
        return True

    # Stream keys: Samsung TVs play <audio> with the TV's own media player, which fetches
    # the song without the page's cookies, so a TV's song addresses carry a key instead
    # (?k=, tv.js). It's signed by this server, names the person, only opens their songs
    # (app.py _guard) and lasts STREAM_KEY_HOURS.
    def _stream_secret(self):
        """The key stream keys are signed with: settings.json "streamKey", DPAPI-protected like
        the other secrets (one from before, kept plain as "streamSecret", is protected and kept,
        so keys already handed out still work). Copied from another PC or Windows account, it
        can't be read: a new one is made (the TVs get new keys as they ask)."""
        if getattr(self, "_stream_plain", None):
            return self._stream_plain
        import dpapi
        s = None
        if self.settings.get("streamKey"):
            try:
                s = dpapi.unprotect(self.settings["streamKey"])
            except (OSError, ValueError):
                s = None
        if not s or self.settings.get("streamSecret"):
            s = s or self.settings.get("streamSecret") or secrets.token_urlsafe(32)
            self.save_setting("streamKey", dpapi.protect(s))
            self.save_setting("streamSecret", None)
        self._stream_plain = s.encode("ascii")
        return self._stream_plain

    def stream_key(self, uid, token=None):
        """`token`: the sign-in asking (2026-11-20). The key names it (as Signed-In Devices does, by the start of
        its hash) and only works while that sign-in lasts: signing the device out, or choosing another Plex
        server (which signs everyone out), ends its keys too. They used to go on working until they ran out."""
        exp = int(time.time()) + STREAM_KEY_HOURS * 3600
        body = base64.urlsafe_b64encode(uid.encode("utf-8")).decode("ascii").rstrip("=") + "." + str(exp)
        if token:
            body += "." + _token_key(token)[:16]
        sig = hmac.new(self._stream_secret(), body.encode("ascii"), hashlib.sha256).hexdigest()[:32]
        return body + "." + sig, exp

    def stream_user(self, key):
        """The person a valid, unexpired stream key names, or None. (One with no sign-in named: made before
        2026-11-20, good until it runs out.)"""
        try:
            parts = (key or "").split(".")
            if len(parts) not in (3, 4):
                return None
            body, sig = ".".join(parts[:-1]), parts[-1]
            good = hmac.new(self._stream_secret(), body.encode("ascii"), hashlib.sha256).hexdigest()[:32]
            if not hmac.compare_digest(sig, good) or int(parts[1]) < time.time():
                return None
            uid = base64.urlsafe_b64decode(parts[0] + "=" * (-len(parts[0]) % 4)).decode("utf-8")
            if len(parts) == 4:
                now = time.time()
                if not any(k[:16] == parts[2] and s["uid"] == uid and s["exp"] > now
                           for k, s in list(self._sessions.items())):
                    return None
            return uid
        except (ValueError, UnicodeError, TypeError):    # (TypeError: compare_digest of non-ASCII, audit 2026-11-17)
            return None

    # The phone and Windows apps send the page's requests, sign-in cookie and all, to the home address
    # (plain http on the home network) while it answers. "Answers" used to be all they asked, so on someone
    # else's Wi-Fi anything at that address got the cookie and could hand the app its own pages. Now
    # (2026-11-20) the home address has to prove it's this server first: the app is given a secret over the
    # web address (https, signed in), sends the home address a number it's just made up, and only this server
    # can send back that number signed with the secret. The secret is that sign-in's own (named, as Signed-In
    # Devices names it, by the start of its hash), made from the stream keys' secret under its own name.
    def home_secret(self, token):
        """(the sign-in's name, its secret) for the app to check the home address with."""
        sid = _token_key(token)[:16]
        return sid, self._home_secret(sid)

    def _home_secret(self, sid):
        return hmac.new(self._stream_secret(), ("home." + sid).encode("ascii"), hashlib.sha256).hexdigest()

    def live_sid(self, sid):
        """Is this the name of a sign-in that's still good (home_secret's)? (audit 2026-11-20: a proof was given
        for any name at all)"""
        now = time.time()
        return any(k[:16] == sid and s["exp"] > now for k, s in list(self._sessions.items()))

    def home_proof(self, sid, nonce):
        """The app's number signed with that sign-in's secret."""
        return hmac.new(self._home_secret(sid).encode("ascii"), nonce.encode("ascii"), hashlib.sha256).hexdigest()

    def cover_key(self, thumb):
        """A signed, time-limited name for one Plex cover, so that one picture can be fetched without
        signing in. Show On Discord needs it: Discord fetches the picture itself, from its own servers,
        so the address has to be one anybody can reach. The key names that one cover and nothing else,
        and it is signed with the same secret as stream keys (under its own name, so neither can stand
        in for the other)."""
        exp = int(time.time()) + COVER_DAYS * 86400
        body = base64.urlsafe_b64encode(thumb.encode("utf-8")).decode("ascii").rstrip("=") + "." + str(exp)
        return body + "." + self._cover_sig(body)

    def cover_thumb(self, key):
        """The Plex cover a valid, unexpired cover key names, or None."""
        try:
            t, exp, sig = (key or "").split(".")
            if not hmac.compare_digest(sig, self._cover_sig(t + "." + exp)) or int(exp) < time.time():
                return None
            return base64.urlsafe_b64decode(t + "=" * (-len(t) % 4)).decode("utf-8")
        except (ValueError, UnicodeError, TypeError):
            return None

    def _cover_sig(self, body):
        return hmac.new(self._stream_secret(), ("cover." + body).encode("ascii"), hashlib.sha256).hexdigest()[:32]

    def logout(self, token):
        if token:
            with self._lock:
                if self._sessions.pop(_token_key(token), None) is not None:
                    _write(self.sessions_path, self._sessions, forget=True)


class Users:
    """People signed in with Plex (other than the owner): name, and their access to this
    Plex server, encrypted with Windows DPAPI (users.json). The owner's Plex access is the
    server's own token from the registry, so it's never stored here."""

    def __init__(self, path):
        self.path = path
        self._lock = threading.Lock()
        self._users = _read(path, {})  # uid -> {"name", "thumb", "token": protected}
        self._plain = {}               # uid -> token, decrypted once

    def save(self, uid, name, thumb, token, username=""):
        import dpapi
        with self._lock:
            self._users[uid] = {"name": name, "thumb": thumb, "token": dpapi.protect(token), "since": int(time.time()),
                                **({"username": username} if username else {})}
            self._plain[uid] = token
            _write(self.path, self._users)

    def name(self, uid):
        u = self._users.get(uid)
        return u["name"] if u else None

    def thumb(self, uid):
        """Their Plex account picture's address (plex.tv), as Plex gave it at sign-in, or None."""
        u = self._users.get(uid)
        return (u or {}).get("thumb") or None

    def username(self, uid):
        """Their Plex username (kept since signing in after 2026-11-07), else their name."""
        u = self._users.get(uid)
        return (u.get("username") or u["name"]) if u else None

    def since(self, uid):
        """When they first signed in (unix seconds), or None."""
        u = self._users.get(uid)
        return u.get("since") if u else None

    def people(self):
        """Everyone signed in with Plex (not the owner): [{"id", "name"}], by name."""
        return sorted(({"id": k, "name": v.get("name") or "Plex user"} for k, v in self._users.items()),
                      key=lambda u: u["name"].lower())

    def token(self, uid):
        import dpapi
        if uid not in self._plain:
            u = self._users.get(uid)
            if not u:
                return None
            try:
                self._plain[uid] = dpapi.unprotect(u["token"])
            except OSError:  # copied from another PC or Windows account: sign in again
                return None
        return self._plain[uid]

    def clear(self):
        with self._lock:
            self._plain, self._users = {}, {}
            _write(self.path, self._users, forget=True)

    def remove(self, uid):
        with self._lock:
            self._plain.pop(uid, None)
            if self._users.pop(uid, None) is not None:
                _write(self.path, self._users, forget=True)


class Homes:
    """Plex Home sign-ins kept on devices (26 Dec 2026, the user's choice: switching instant, as in Plex's own apps):
    homes.json, sha256(the device's home key, its cookie) -> {"acct": the Plex account signed in with, "token": its
    plex.tv token, DPAPI-protected, "uids": the StormAmp people signed in through it on that device, "since",
    "seen", "fresh": until when its first pick needs no StormAmp sign-in (just after Plex's own sign-in)}.
    Unused for SESSION_DAYS: gone."""

    def __init__(self, path):
        self.path = path
        self._lock = threading.Lock()
        self._homes = _read(path, {})

    def add(self, acct, token, fresh_for=900):
        import dpapi
        key, now = secrets.token_urlsafe(32), int(time.time())
        with self._lock:
            self._homes = {k: v for k, v in self._homes.items() if v.get("seen", 0) > now - SESSION_DAYS * 86400}
            self._homes[_token_key(key)] = {"acct": str(acct), "token": dpapi.protect(token), "uids": [],
                                            "since": now, "seen": now, "fresh": now + fresh_for}
            _write(self.path, self._homes)
        return key

    def get(self, key):
        """(entry copy, its plex.tv token) or (None, None)."""
        import dpapi
        h = self._homes.get(_token_key(key or "")) if key else None
        if not h or h.get("seen", 0) <= time.time() - SESSION_DAYS * 86400:
            return None, None
        try:
            return dict(h, uids=list(h.get("uids") or [])), dpapi.unprotect(h["token"])
        except (OSError, KeyError, ValueError):    # (copied from another PC or Windows account)
            return None, None

    def can(self, key, uid):
        """May whoever holds this key, signed in here as `uid` (None: nobody yet), pick from its Home now?"""
        h = self._homes.get(_token_key(key or "")) if key else None
        if not h or h.get("seen", 0) <= time.time() - SESSION_DAYS * 86400:
            return False
        return h.get("fresh", 0) > time.time() or bool(uid and uid in (h.get("uids") or []))

    def used(self, key, uid=None):
        """It switched someone in just now: `uid` signed in through it, and its fresh time over."""
        with self._lock:
            h = self._homes.get(_token_key(key or ""))
            if not h:
                return
            h["seen"], h["fresh"] = int(time.time()), 0
            if uid and uid not in h.setdefault("uids", []):
                h["uids"].append(uid)
            _write(self.path, self._homes)

    def drop(self, key):
        with self._lock:
            if self._homes.pop(_token_key(key or ""), None) is not None:
                _write(self.path, self._homes, forget=True)

    def drop_uid(self, uid):
        """This person can't switch from any device now (signed out everywhere, or removed)."""
        with self._lock:
            gone = [k for k, h in self._homes.items() if uid in (h.get("uids") or [])]
            for k in gone:
                h = self._homes[k]
                h["uids"] = [u for u in h["uids"] if u != uid]
                if not h["uids"]:
                    del self._homes[k]
            if gone:
                _write(self.path, self._homes, forget=True)

    def clear(self):
        with self._lock:
            self._homes = {}
            _write(self.path, self._homes, forget=True)


class Prefs:
    """Each person's own StormAmp settings that follow them to every device (prefs.json):
    uid -> {"pins": [playlist ids, in the order pinned], "favourite": a Plex playlist's id or
    None (the header's ★ and Android Auto play it shuffled, repeating), "accent": the app's
    accent colour, "#rrggbb", or None (StormAmp's own), "viz": the visualisers' settings
    (vizset.js VizCfg: names to numbers, words, true/false, lists of numbers or words, or two levels more of them), or None,
    "tabs": the header's mode tabs in their order (TABS, each once), or None (as TABS),
    "tabsOff": the tabs they've hidden (some of TABS, never all of them), or None (all shown),
    "plGroups": the playlist list's sections in their order (static/app.js PL_GROUPS keys, each
    once), or None (the usual order), "plGroupsOff": the sections they've hidden, or None (all
    shown). The sections aren't a fixed list here: a key StormAmp doesn't know yet is kept as
    given, so a section added later can be arranged before this file knows its name. "plexShut": where
    they've folded away Plex's results, beside Tidal's and YouTube Music's (static/app.js PlexFold: "search",
    "artist"), or None (open everywhere). "shuffle": each
    playlist's Shuffle Settings (static/shuffle.js), by playlist id; changed a playlist at a time.
    "accentApps": the apps that keep a colour of their own rather than "accent" (28 Dec 2026), by kind
    (ACCENT_APPS) -> "#rrggbb", or "own" for StormAmp's amber; a kind not in it takes "accent". Changed a
    kind at a time ({kind: colour, "own", or null to follow "accent" again}), or None for none."""
    PIN = re.compile(r"\d{1,12}|(?:tidal|ytm|spotify):[A-Za-z0-9_-]{1,100}")
    PLEX_ID = re.compile(r"\d{1,12}")
    COLOUR = re.compile(r"#[0-9a-fA-F]{6}")
    # the kinds of app an accent colour can be set apart for (static/app.js Accent.kind, static/tv.js)
    ACCENT_APPS = ("android", "iphone", "windows", "linux", "browser", "tv")
    MAX_PINS = 200
    MAX_SHELF = 500             # (My books: Audiobookshelf item ids)
    SHELF_ID = re.compile(r"[A-Za-z0-9_-]{1,64}")
    MAX_VIZ = 64000             # (characters, as JSON: the settings are about 1500; the lists ticked and saved in the
                                # visualiser menu, 2026-12-02, more)
    MAX_VIZ_LIST = 1000         # (one list's: the shapes, scenes or pictures ticked; 500 since Flow had 386 shapes, 2026-12-12,
                                # 1000 since it went past 500, 2026-12-22)
    TABS = ("play", "lib", "books", "svc")             # (static/app.js TABS: its order is the default)
    OLD_SVC_TABS = ("tidal", "ytm", "spotify")         # (a tab each until 2026-11-15: now Services, "svc")
    OLD_TABS = ("edit",)                               # (the Editor's own tab until 2026-11-18: now Edit Mode,
    #                                                     a switch on the playlists; dropped from saved orders)
    # the playlist list's sections (static/app.js PL_GROUPS): any short key, so sections added
    # later work without a change here
    GROUP = re.compile(r"[a-z][a-z0-9_-]{0,31}")
    MAX_GROUPS = 40
    # each playlist's Shuffle Settings (static/shuffle.js): by playlist id (as pins are), a song's
    # ratingKey or an artist's name to a level. Never a phone song's (lcl_/lcd_: those stay on the phone).
    SHUF_KEY = re.compile(r"(?!lc[ld]_)[A-Za-z0-9:_.-]{1,100}")
    SHUF_LEVELS = ("more", "much", "less", "never")
    SHUF_RECENT = ("library", "playlist")
    SHUF_WITHIN = ("d7", "d30", "d90", "d365", "n10", "n25", "n50", "n100")   # (which songs count as new: shuffle.js)
    MAX_SHUF_LISTS = 500
    MAX_SHUF_ITEMS = 2000       # (songs and artists, in one playlist's settings)
    MAX_ARTIST = 200

    def __init__(self, path):
        self.path = path
        self._lock = threading.Lock()
        self._prefs = _read(path, {})

    def shelf(self, uid):
        """Their My books (Books): the Audiobookshelf books they've picked, the latest first."""
        return list((self._prefs.get(uid) or {}).get("shelf") or [])

    def shelf_set(self, uid, iid, on):
        """Put a book on their My books (first), or take it off; ValueError if it can't be."""
        if not (isinstance(iid, str) and self.SHELF_ID.fullmatch(iid)) or not isinstance(on, bool):
            raise ValueError("Expected a book's id, and on: true or false")
        with self._lock:
            mine = self._prefs.setdefault(uid, {})
            cur = [x for x in mine.get("shelf") or [] if x != iid]
            if on:
                if len(cur) >= self.MAX_SHELF:
                    raise ValueError(f"My books is full ({self.MAX_SHELF}): take some off first")
                cur.insert(0, iid)
            mine["shelf"] = cur
            _write(self.path, self._prefs)
        return list(cur)

    def shelf_set_many(self, uid, ids, on):
        """Several books at once (a whole series): on, the ones not there yet go first, in the
        order given (those there already stay where they are); off, all of them come off."""
        if (not isinstance(ids, list) or not ids or len(ids) > self.MAX_SHELF or not isinstance(on, bool)
                or not all(isinstance(i, str) and self.SHELF_ID.fullmatch(i) for i in ids)):
            raise ValueError("Expected the books' ids, and on: true or false")
        with self._lock:
            mine = self._prefs.setdefault(uid, {})
            cur = list(mine.get("shelf") or [])
            if on:
                new = [i for i in dict.fromkeys(ids) if i not in cur]
                if len(cur) + len(new) > self.MAX_SHELF:
                    raise ValueError(f"My Books would be over {self.MAX_SHELF}: take some off first")
                cur = new + cur
            else:
                gone = set(ids)
                cur = [x for x in cur if x not in gone]
            mine["shelf"] = cur
            _write(self.path, self._prefs)
        return list(cur)

    def year_told(self, uid, y):
        """December's "Your Year Is Ready" (29 Dec 2026): True the first time it's asked for year y, and from then
        on False for that person, whatever device or sign-in asks ("yearTold": the last year told)."""
        with self._lock:
            mine = self._prefs.setdefault(uid, {})
            if mine.get("yearTold") == y:
                return False
            mine["yearTold"] = y
            _write(self.path, self._prefs)
        return True

    def get(self, uid):
        mine = self._prefs.get(uid) or {}
        return {"pins": list(mine.get("pins") or []), "favourite": mine.get("favourite"), "accent": mine.get("accent"),
                "accentApps": dict(mine.get("accentApps") or {}),
                "viz": mine.get("viz"), "tabs": mine.get("tabs"), "tabsOff": mine.get("tabsOff"),
                "plGroups": mine.get("plGroups"), "plGroupsOff": mine.get("plGroupsOff"),
                "plexShut": mine.get("plexShut"),
                "shuffle": dict(mine.get("shuffle") or {})}

    def accent_for(self, uid, kind):
        """The person's accent colour on that kind of app ("#rrggbb", or None for StormAmp's own)."""
        mine = self._prefs.get(uid) or {}
        apps = mine.get("accentApps") or {}
        if kind in apps:
            return None if apps[kind] == "own" else apps[kind]
        return mine.get("accent")

    @classmethod
    def _shuf_clean(cls, s):
        """One playlist's Shuffle Settings as kept (None: nothing set); ValueError if they aren't right."""
        if s is None:
            return None
        if not isinstance(s, dict) or set(s) - {"song", "artist", "artistAll", "songs", "artists", "recent", "recentWithin", "recentFirst"}:
            raise ValueError("Shuffle settings have song, artist, artistAll, songs, artists, recent, recentWithin and recentFirst")
        out = {}
        song, artist, recent = s.get("song"), s.get("artist"), s.get("recent")
        if song is not None:
            if not (isinstance(song, str) and cls.SHUF_KEY.fullmatch(song)):
                raise ValueError("The favourite song must be a song's id (and not a phone song's)")
            out["song"] = song
        if artist is not None:
            if not (isinstance(artist, str) and artist.strip() and len(artist) <= cls.MAX_ARTIST):
                raise ValueError("The favourite artist must be an artist's name")
            out["artist"] = artist.strip()
        if s.get("artistAll") is not None and not isinstance(s.get("artistAll"), bool):
            raise ValueError("All the favourite artist's songs first is true or false")
        if s.get("artistAll") is True and "artist" in out:
            out["artistAll"] = True
        if recent is not None:
            if recent not in cls.SHUF_RECENT:
                raise ValueError("Recently added first is library, playlist or null")
            out["recent"] = recent
        within, rfirst = s.get("recentWithin"), s.get("recentFirst")
        if within is not None and within not in cls.SHUF_WITHIN:
            raise ValueError("Which songs count as new is d7, d30, d90, d365, n10, n25, n50, n100 or null")
        if rfirst is not None and not isinstance(rfirst, bool):
            raise ValueError("Start with the newest is true or false")
        if within and "recent" in out:
            out["recentWithin"] = within
        if rfirst is True and "recent" in out:
            out["recentFirst"] = True
        n = 0
        for name, ok in (("songs", lambda k: cls.SHUF_KEY.fullmatch(k)),
                         ("artists", lambda k: k.strip() and len(k) <= cls.MAX_ARTIST)):
            m = s.get(name)
            if m is None:
                continue
            if not isinstance(m, dict) or not all(isinstance(k, str) and ok(k) and v in cls.SHUF_LEVELS for k, v in m.items()):
                raise ValueError(f"Shuffle {name} must be ids or names to more, much, less or never")
            n += len(m)
            if m:
                out[name] = {(k.strip() if name == "artists" else k): v for k, v in m.items()}
        if n > cls.MAX_SHUF_ITEMS:
            raise ValueError(f"A playlist's shuffle settings can hold {cls.MAX_SHUF_ITEMS} songs and artists")
        return out or None

    @staticmethod
    def _viz_ok(v, depth=0):
        # (two levels in: Thunderstorm's framing by picture (storm.frame) and the lists saved in the visualiser menu by
        # name (flow.saved) are. One level only till 2026-12-02, which turned every save down once storm.frame came)
        # (the lists inside hold far more than the settings themselves: a framing per picture, Christmas version and
        # screen shape is some 450 keys, and the 61st turned every visualiser save down, silently (audit 4 Dec).
        # The whole pref's size is still capped where it's saved)
        if not isinstance(v, dict) or len(v) > (60 if depth == 0 else 600):
            return False
        for k, x in v.items():
            if not isinstance(k, str) or len(k) > 40:
                return False
            if isinstance(x, dict):
                if depth >= 2 or not Prefs._viz_ok(x, depth + 1):
                    return False
            elif isinstance(x, list):
                if len(x) > Prefs.MAX_VIZ_LIST or not all(not isinstance(y, (dict, list)) and Prefs._viz_ok({"x": y}, 2) for y in x):
                    return False
            elif isinstance(x, str):
                if len(x) > 40:
                    return False
            elif not (x is None or isinstance(x, (bool, int, float))):
                return False
        return True

    def update(self, uid, body):
        """Change what's given of the person's pins and favourite; ValueError (nothing changed)
        if something isn't right."""
        if not isinstance(body, dict):
            raise ValueError("Expected an object")
        change = {}
        if "pins" in body:
            pins = body["pins"]
            if not isinstance(pins, list) or len(pins) > self.MAX_PINS or \
                    not all(isinstance(p, str) and self.PIN.fullmatch(p) for p in pins):
                raise ValueError("Pins must be a list of playlist ids")
            change["pins"] = list(dict.fromkeys(pins))
        if "favourite" in body:
            fav = body["favourite"]
            if fav is not None and not (isinstance(fav, str) and self.PLEX_ID.fullmatch(fav)):
                raise ValueError("The favourite must be a Plex playlist's id")
            change["favourite"] = fav
        if "accent" in body:
            c = body["accent"]
            if c is not None and not (isinstance(c, str) and self.COLOUR.fullmatch(c)):
                raise ValueError("The accent colour must be like #e5a00d")
            change["accent"] = c.lower() if c else None
        apps = None
        if "accentApps" in body:                    # ({kind: colour, "own", or null to follow "accent"}, the rest kept)
            ab = body["accentApps"]
            if ab is None:
                apps = {k: None for k in self.ACCENT_APPS}
            elif not isinstance(ab, dict) or not all(k in self.ACCENT_APPS for k in ab) or \
                    not all(v is None or v == "own" or (isinstance(v, str) and self.COLOUR.fullmatch(v)) for v in ab.values()):
                raise ValueError("An app's accent colour must be like #e5a00d, \"own\" or null, by app: " + ", ".join(self.ACCENT_APPS))
            else:
                apps = {k: (v.lower() if v and v != "own" else v) for k, v in ab.items()}
        if "viz" in body:
            v = body["viz"]
            if v is not None and not (self._viz_ok(v) and len(json.dumps(v)) <= self.MAX_VIZ):
                raise ValueError("The visualiser settings aren't right")
            change["viz"] = v
        if "tabs" in body:
            t = body["tabs"]
            if isinstance(t, list):         # (an order from before Services: it takes the first one's place)
                t = [("svc" if x in self.OLD_SVC_TABS else x) for x in t if x not in self.OLD_TABS]
                t = [x for i, x in enumerate(t) if x not in t[:i]]
            if t is not None and not (isinstance(t, list) and len(t) == len(set(map(str, t))) <= len(self.TABS)
                                      and all(isinstance(x, str) and x in self.TABS for x in t)):
                raise ValueError("The tabs must be some of " + ", ".join(self.TABS) + ", each once")
            if t is not None:               # (all of them, in order: any not given keep theirs, after)
                t = list(t) + [x for x in self.TABS if x not in t]
            change["tabs"] = None if t is None or t == list(self.TABS) else t
        if "tabsOff" in body:                # (hidden in the header: Settings › Look › Tabs)
            t = body["tabsOff"]
            if t is not None and not (isinstance(t, list) and len(t) <= 20
                                      and all(isinstance(x, str) and (x in self.TABS or x in self.OLD_SVC_TABS
                                                                      or x in self.OLD_TABS) for x in t)):
                raise ValueError("The hidden tabs must be some of " + ", ".join(self.TABS))
            t = {("svc" if x in self.OLD_SVC_TABS else x) for x in t or [] if x not in self.OLD_TABS}
            if len(t) >= len(self.TABS):
                raise ValueError("Keep at least one tab showing")
            change["tabsOff"] = [x for x in self.TABS if x in t] or None
        for name in ("plGroups", "plGroupsOff", "plexShut"):   # (the playlist list's sections: their order, and the hidden ones; where Plex's results are folded)
            if name not in body:
                continue
            g = body[name]
            if g is not None and not (isinstance(g, list) and len(g) <= self.MAX_GROUPS
                                      and all(isinstance(x, str) and self.GROUP.fullmatch(x) for x in g)):
                raise ValueError("The %s must be a list of section names" % ("folded parts" if name == "plexShut" else "playlist sections"))
            g = list(dict.fromkeys(g)) if g is not None else None
            change[name] = g or None                 # ([] means "as usual": nothing of their own kept)
        shuf = None
        if "shuffle" in body:                        # (playlists' Shuffle Settings: {id: settings, or null to clear}, the rest kept)
            sb = body["shuffle"]
            if not isinstance(sb, dict) or len(sb) > self.MAX_SHUF_LISTS or \
                    not all(isinstance(k, str) and self.PIN.fullmatch(k) for k in sb):
                raise ValueError("Shuffle settings are by playlist id")
            shuf = {k: self._shuf_clean(v) for k, v in sb.items()}
        if change or shuf or apps is not None:
            with self._lock:
                mine = self._prefs.setdefault(uid, {})
                if apps is not None:
                    cur = dict(mine.get("accentApps") or {})
                    for k, v in apps.items():
                        if v is None:
                            cur.pop(k, None)
                        else:
                            cur[k] = v
                    change["accentApps"] = cur or None
                if shuf:
                    cur = dict(mine.get("shuffle") or {})
                    for k, v in shuf.items():
                        if v is None:
                            cur.pop(k, None)
                        else:
                            cur[k] = v
                    if len(cur) > self.MAX_SHUF_LISTS:
                        raise ValueError(f"Shuffle settings can be kept for {self.MAX_SHUF_LISTS} playlists")
                    change["shuffle"] = cur or None
                mine.update(change)
                _write(self.path, self._prefs)
        return self.get(uid)
