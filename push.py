"""Push notifications for the Android app, through Firebase Cloud Messaging (2026-11-11).

The app can't be told anything while it's closed except through Google's push service, so:
the app registers its push address (an FCM token) here, with which kinds of job it wants to
hear of; when one of a person's jobs changes (app.py notify_watch), each of their phones is
sent a blank nudge, {"t": "jobs"}, and asks StormAmp itself for the list (/api/notify). So no
song, book or playlist name ever goes through Google.

Set up (the owner, once; android/README.md says how): two files from the Firebase console in
private/: google-services.json (the app's side: project and app ids, not secret; handed to
the app by /api/push/config, so the app itself is built with nothing of yours in it) and
firebase-service-account.json (the server's key). The key is taken in the first time it's
seen: kept in settings.json protected with Windows DPAPI like the other keys, and the plain
file removed.

push.json: uid -> {device id -> {"token", "kinds", "at"}}.
"""
import jsonstore
import base64
import json
import os
import re
import threading
import time
import urllib.error
import urllib.parse
import urllib.request

KINDS = ("tidarr", "upload", "sync", "backup", "audible", "readalong", "tidalpay", "yearvideo", "aihelper")
SCOPE = "https://www.googleapis.com/auth/firebase.messaging"
SEND_URL = "https://fcm.googleapis.com/v1/projects/{}/messages:send"
DEVICE = re.compile(r"[A-Za-z0-9_.-]{1,80}")
MAX_DEVICES = 12


class PushError(Exception):
    pass


def _b64(b):
    return base64.urlsafe_b64encode(b).rstrip(b"=").decode("ascii")


class Push:
    def __init__(self, path, private_dir, get_key, save_key, package="io.github.stormamp", post=None):
        """get_key() -> the service account's JSON text or None; save_key(text) keeps it (protected)."""
        self.path, self.private, self.package = path, private_dir, package
        self.get_key, self.save_key = get_key, save_key
        self._lock = threading.Lock()
        self._access = (None, 0)
        self._post = post or self._http          # (a stand-in, in the checks)
        self._dev = jsonstore.load(path, {})

    # ---------------------------------------------------------------- set-up
    def _account(self):
        """The service account (dict), taking in private/firebase-service-account.json if it's there."""
        plain = os.path.join(self.private, "firebase-service-account.json")
        if os.path.isfile(plain):
            try:
                with open(plain, encoding="utf-8") as f:
                    text = f.read()
                a = json.loads(text)
                if not (a.get("private_key") and a.get("client_email") and a.get("project_id")):
                    raise ValueError("not a service account key")
                self.save_key(text)
                os.remove(plain)
                print("Push: the Firebase key was taken in (kept protected in settings.json) and its file removed", flush=True)
            except (OSError, ValueError) as e:
                print(f"Push: private/firebase-service-account.json couldn't be used: {e}", flush=True)
        text = self.get_key()
        try:
            return json.loads(text) if text else None
        except ValueError:
            return None

    def app_config(self):
        """What the app starts Firebase with (from private/google-services.json), or None."""
        try:
            with open(os.path.join(self.private, "google-services.json"), encoding="utf-8") as f:
                g = json.load(f)
            info = g["project_info"]
            for c in g.get("client") or []:
                ci = c.get("client_info") or {}
                if (ci.get("android_client_info") or {}).get("package_name") == self.package:
                    return {"projectId": info["project_id"], "senderId": str(info["project_number"]),
                            "appId": ci["mobilesdk_app_id"], "apiKey": c["api_key"][0]["current_key"]}
        except (OSError, ValueError, KeyError, IndexError, TypeError):
            pass
        return None

    def configured(self):
        return bool(self.app_config() and self._account())

    # ---------------------------------------------------------------- set-up from the page (2026-12-23)
    # Settings › Services › Push Notifications: the owner picks the two files there instead of copying them
    # into private/. Nothing secret is ever sent back: only which project each is from.
    def setup_state(self):
        """{"app": project id or None, "appProblem", "key": project id or None, "phones": how many}."""
        app, problem = None, ""
        path = os.path.join(self.private, "google-services.json")
        if os.path.isfile(path):
            cfg = self.app_config()
            if cfg:
                app = cfg["projectId"]
            else:
                problem = f"google-services.json is there but has no Android app called {self.package}"
        a = self._account()
        with self._lock:
            phones = sum(len(d) for d in self._dev.values())
        return {"app": app, "appProblem": problem, "key": (a or {}).get("project_id"), "phones": phones,
                "package": self.package}

    def set_app(self, text):
        """google-services.json's text: checked, then kept in private/ (ValueError if it won't do)."""
        try:
            g = json.loads(text)
            info = g["project_info"]
            pid, num = info["project_id"], str(info["project_number"])
            clients = g.get("client") or []
        except (ValueError, KeyError, TypeError):
            raise ValueError("That isn't a google-services.json file") from None
        mine = [c for c in clients if ((c.get("client_info") or {}).get("android_client_info") or {}).get("package_name") == self.package]
        if not mine:
            raise ValueError(f"That file has no Android app called {self.package}: add one with that package name in the Firebase console, then download the file again")
        try:
            mine[0]["client_info"]["mobilesdk_app_id"] and mine[0]["api_key"][0]["current_key"]
        except (KeyError, IndexError, TypeError):
            raise ValueError("That file's Android app is missing its app ID or API key: download it again") from None
        if not (re.fullmatch(r"[a-z0-9-]{4,40}", pid) and num.isdigit()):
            raise ValueError("That file's project ID doesn't look right")
        os.makedirs(self.private, exist_ok=True)
        path = os.path.join(self.private, "google-services.json")
        tmp = path + ".new"
        with open(tmp, "w", encoding="utf-8") as f:
            f.write(text)
        os.replace(tmp, path)
        return pid

    def set_key(self, text):
        """The service account key's text: checked, then kept protected (ValueError if it won't do)."""
        try:
            a = json.loads(text)
            ok = a.get("type") == "service_account" and a.get("private_key") and a.get("client_email") and a.get("project_id")
        except (ValueError, AttributeError):
            ok = False
        if not ok:
            raise ValueError("That isn't a Firebase service account key (Project settings › Service accounts › Generate new private key)")
        try:
            from cryptography.hazmat.primitives import serialization
            serialization.load_pem_private_key(a["private_key"].encode(), None)
        except Exception:
            raise ValueError("That key file's private key can't be read: generate a new one") from None
        self.save_key(text)
        self._access = (None, 0)
        return a["project_id"]

    def check(self):
        """Asks Google for a pass with the key: True, or PushError saying why not."""
        self._access = (None, 0)
        self._token()
        return True

    def forgot_key(self):
        """After the key's been taken away (app.py): no pass kept from it."""
        self._access = (None, 0)

    def remove_app(self):
        try:
            os.remove(os.path.join(self.private, "google-services.json"))
        except FileNotFoundError:
            pass

    # ---------------------------------------------------------------- the phones
    def _save(self):
        jsonstore.save(self.path, self._dev, indent=1)

    def register(self, uid, device, token, kinds):
        """This phone, for this person, wanting these kinds (ValueError if it isn't right). A phone
        is one person's at a time: it comes off anyone else's."""
        if not (isinstance(device, str) and DEVICE.fullmatch(device)):
            raise ValueError("Which device?")
        if not (isinstance(token, str) and 20 <= len(token) <= 4096 and token.isascii() and not any(c.isspace() for c in token)):
            raise ValueError("Not a push address")
        if not (isinstance(kinds, list) and all(k in KINDS for k in kinds)):
            raise ValueError("Kinds must be some of " + ", ".join(KINDS))
        with self._lock:
            for u, devs in list(self._dev.items()):
                for d, x in list(devs.items()):
                    if (d == device or x.get("token") == token) and not (u == uid and d == device):
                        del devs[d]
                if not devs:
                    del self._dev[u]
            mine = self._dev.setdefault(uid, {})
            mine[device] = {"token": token, "kinds": sorted(set(kinds)), "at": int(time.time())}
            while len(mine) > MAX_DEVICES:
                del mine[min(mine, key=lambda d: mine[d]["at"])]
            self._save()

    def forget(self, uid, device=None, token=None):
        """This phone off this person's (signed out, or its address no good any more)."""
        with self._lock:
            devs = self._dev.get(uid) or {}
            gone = [d for d, x in devs.items() if d == device or (token and x.get("token") == token)]
            for d in gone:
                del devs[d]
            if uid in self._dev and not devs:
                del self._dev[uid]
            if gone:
                self._save()
        return len(gone)

    def people(self):
        """Everyone with a phone registered: uid -> the kinds any of their phones wants."""
        with self._lock:
            return {u: set().union(*(set(x["kinds"]) for x in devs.values())) for u, devs in self._dev.items() if devs}

    def devices(self, uid):
        with self._lock:
            return {d: dict(x) for d, x in (self._dev.get(uid) or {}).items()}

    # ---------------------------------------------------------------- sending
    def _token(self):
        tok, exp = self._access
        if tok and time.time() < exp - 120:
            return tok
        a = self._account()
        if not a:
            raise PushError("Push isn't set up")
        from cryptography.hazmat.primitives import hashes, serialization
        from cryptography.hazmat.primitives.asymmetric import padding
        now = int(time.time())
        uri = a.get("token_uri") or "https://oauth2.googleapis.com/token"
        head = _b64(json.dumps({"alg": "RS256", "typ": "JWT"}).encode())
        body = _b64(json.dumps({"iss": a["client_email"], "scope": SCOPE, "aud": uri, "iat": now, "exp": now + 3600}).encode())
        key = serialization.load_pem_private_key(a["private_key"].encode(), None)
        sig = _b64(key.sign(f"{head}.{body}".encode(), padding.PKCS1v15(), hashes.SHA256()))
        data = urllib.parse.urlencode({"grant_type": "urn:ietf:params:oauth:grant-type:jwt-bearer",
                                       "assertion": f"{head}.{body}.{sig}"}).encode()
        try:
            with urllib.request.urlopen(urllib.request.Request(uri, data=data), timeout=15) as r:
                d = json.load(r)
        except (OSError, ValueError) as e:
            raise PushError(f"Google didn't give a pass: {e}") from None
        self._access = (d["access_token"], time.time() + int(d.get("expires_in") or 3600))
        return d["access_token"]

    def _http(self, project, token, urgent):
        """One nudge to one phone. True: sent; False: that address is no good any more; PushError: not now."""
        msg = {"message": {"token": token, "data": {"t": "jobs"}, "android": {"priority": "high" if urgent else "normal"}}}
        req = urllib.request.Request(SEND_URL.format(project), data=json.dumps(msg).encode(),
                                     headers={"Authorization": "Bearer " + self._token(), "Content-Type": "application/json"})
        try:
            with urllib.request.urlopen(req, timeout=15):
                return True
        except urllib.error.HTTPError as e:
            text = e.read().decode("utf-8", "replace")
            if e.code == 404 or "UNREGISTERED" in text or (e.code == 400 and "INVALID_ARGUMENT" in text and "token" in text.lower()):
                return False
            if e.code == 401:
                self._access = (None, 0)
            raise PushError(f"Google refused the nudge ({e.code}): {text[:200]}") from None
        except OSError as e:
            raise PushError(f"Couldn't reach Google: {e}") from None

    def nudge(self, uid, kinds, urgent=False):
        """Tell this person's phones that want any of `kinds` to ask again. How many were told."""
        cfg = self.app_config()
        if not cfg:
            return 0
        sent = 0
        for d, x in self.devices(uid).items():
            if not set(x["kinds"]) & set(kinds):
                continue
            try:
                if self._post(cfg["projectId"], x["token"], urgent):
                    sent += 1
                else:
                    self.forget(uid, token=x["token"])
                    print(f"Push: a phone's address is no longer good; dropped ({uid}, {d})", flush=True)
            except PushError as e:
                print(f"Push: {e}", flush=True)
        return sent
