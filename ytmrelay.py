"""YouTube Music calls made through the StormAmp app on someone's own computer.

Someone who chose "On This Computer" keeps their YouTube session on their own PC: this server
must never hold it. But syncing their playlists needs YouTube Music, and since August 2025
YouTube Music refuses a Google sign-in from an app like this one (HTTP 400; ytmusicapi issue
813). A YouTube session is the only thing it takes - and theirs is on their PC.

So the sync runs here as it always does, and each call it would make to YouTube Music is handed
to the app on their computer instead. The app signs it with their session there, sends it to
YouTube Music, and hands back the answer. The session itself - the cookies - never comes here.

How the two find each other: the app asks "anything for me?" (GET /api/ytm/relay/next) and the
question is held open here for up to RelayWait seconds until there is something, which is how a
PC behind someone's home router can be reached at all. It answers each one (POST
/api/ytm/relay/answer).

What the app will do is decided on the app's side, not here (ytmclient/Relay.cs): only the
YouTube Music calls a sync makes - reading playlists and the library, searching, song details,
making a playlist, adding and removing songs. It refuses anything else, deleting a playlist
included, and anything that isn't music.youtube.com.

What it costs them: their playlists sync only while that app is open. A sync asked for while
it's closed says so.
"""
import itertools
import json
import threading
import time
import urllib.parse

import requests

ONLINE = 45             # seconds since it last asked: after that, the app is taken as closed
RELAY_WAIT = 25         # how long its "anything for me?" is held open (under a proxy's own limits)
ASK_KEEP = 10 * 60      # an upload asked for from elsewhere (a phone), not collected in this long: dropped
ANSWER_WAIT = 90        # how long a call waits for the app's answer
MOST = 15 * 1024 * 1024  # the most of an answer that's taken (a playlist page is a few hundred KB; app.py takes 16 MB)

# The headers ytmusicapi is given for a relayed session. It needs to believe it has a browser
# session to send signed-in calls at all, so it's given the shape of one with nothing in it:
# the cookie and authorization it works out from these are thrown away below, and the app signs
# each call with the real ones. (A __Secure-3PAPISID is what it looks for to call it a session.)
STANDIN_COOKIE = "SAPISID=relayed; __Secure-3PAPISID=relayed"
# what's never passed on to the app: ours are stand-ins, and the app's own go on there
DROP = {"cookie", "authorization", "host", "content-length", "connection", "accept-encoding"}


class Offline(ConnectionError):
    """The app on their computer isn't there to make the call."""
    status = 503


class Refused(PermissionError):
    """The app on their computer wouldn't make the call (it isn't one a sync makes). Not a
    sign-in trouble, so not said as one."""
    status = 502


class Relay:
    """One person's calls waiting for the app on their computer, and its answers."""

    def __init__(self, who=""):
        self.who = who
        self.seen = 0.0             # when the app last asked for work
        self.served = 0             # calls it has answered (since this server started)
        self.refused = 0            # calls it refused (not YouTube Music calls a sync makes)
        self._ids = itertools.count(1)
        self._queue = []            # calls not yet handed to the app
        self._waiting = {}          # id -> {"event", "answer"}: handed out, not yet answered
        self._cond = threading.Condition()
        # uploads asked for from somewhere else (a phone): {"rks": [...] or None (every song
        # waiting), "at"}, collected by the app with its next "anything for me?". Only an app
        # that says it takes them is handed them (StormAmp Player 1.0.8 on), and only then is
        # the page told it can ask.
        self._ask = None
        self.takes_uploads = False

    def online(self):
        return time.time() - self.seen < ONLINE

    # ---- this server's side: a call to make
    def call(self, method, url, headers=None, body=None, wait=ANSWER_WAIT):
        """Have the app make this call: (status, reason, text, content type)."""
        if not self.online():
            raise Offline("The StormAmp app on your computer isn't open, and syncing goes through it. "
                          "Open it (signed in to YouTube Music), then sync again.")
        job = {"id": next(self._ids), "method": method.upper(), "url": url,
               "headers": {k: v for k, v in (headers or {}).items() if k.lower() not in DROP},
               "body": body}
        slot = {"event": threading.Event(), "answer": None}
        with self._cond:
            self._waiting[job["id"]] = slot
            self._queue.append(job)
            self._cond.notify_all()
        try:
            if not slot["event"].wait(wait):
                # taken as closed until it asks again, so the rest of a sync fails at once rather
                # than waiting this long on every call (a playlist is hundreds of them)
                with self._cond:
                    self.seen = 0.0
                raise Offline("The StormAmp app on your computer stopped answering partway through. "
                              "Check it's still open and signed in, then sync again.")
        finally:
            with self._cond:
                self._waiting.pop(job["id"], None)
                if job in self._queue:          # (never handed out: don't hand it out late)
                    self._queue.remove(job)
        a = slot["answer"]
        if a["refused"]:
            raise Refused("The StormAmp app on your computer refused a YouTube Music call that isn't one a sync "
                          f"makes ({method.upper()} {url.split('?')[0]}). That's a fault in StormAmp: tell its owner.")
        return a["status"], a.get("reason") or "", a.get("text") or "", a.get("type") or ""

    # ---- the app's side
    def next(self, wait=RELAY_WAIT, takes=False):
        """The next call for the app, or None if there's none within `wait` seconds. `takes`: the
        app takes upload requests too; it's answered None at once when one is waiting
        (take_upload hands it over)."""
        until = time.time() + wait
        with self._cond:
            if takes:
                self.takes_uploads = True
            while True:
                self.seen = time.time()
                if self._queue:
                    return self._queue.pop(0)
                if takes and self._ask is not None:
                    return None
                left = until - time.time()
                if left <= 0:
                    return None
                self._cond.wait(min(left, 5))   # (and `seen` kept fresh while it waits)

    def answer(self, body):
        """The app's answer to one call."""
        try:
            jid = int(body.get("id"))
            status = int(body.get("status"))
        except (TypeError, ValueError):
            return False
        text = body.get("text")
        if not isinstance(text, str):
            text = ""
        if len(text) > MOST:
            status, text = 502, ""
        if status >= 400 and not text.strip():
            # said as YouTube Music says it (ytmusicapi reads the answer before the status), so it
            # reads as that status and not as a garbled page
            text = json.dumps({"error": {"code": status, "message": f"HTTP {status} with nothing said"}})
        with self._cond:
            self.seen = time.time()
            slot = self._waiting.get(jid)
            if not slot:
                return False                    # (given up on already, or never asked)
            if body.get("refused"):
                self.refused += 1
            else:
                self.served += 1
            slot["answer"] = {"refused": bool(body.get("refused")), "status": status, "reason": str(body.get("reason") or "")[:200],
                              "text": text, "type": str(body.get("type") or "")[:200]}
            slot["event"].set()
        return True

    # ---- uploads asked for from elsewhere
    def ask_upload(self, rks):
        """Have the app upload these songs (ratingKeys), or every song waiting (None). Joined to
        one already waiting to be collected."""
        with self._cond:
            was = self._ask
            if was and (was["rks"] is None or rks is None):
                rks = None
            elif was:
                rks = list(dict.fromkeys(was["rks"] + list(rks)))
            self._ask = {"rks": None if rks is None else list(rks)[:500], "at": time.time()}
            self._cond.notify_all()

    def take_upload(self):
        """The upload request waiting, handed over once (None if there's none, or it's stale)."""
        with self._cond:
            a, self._ask = self._ask, None
        return a if a and time.time() - a["at"] < ASK_KEEP else None

    def state(self):
        return {"online": self.online(), "seen": self.seen or None, "served": self.served, "refused": self.refused,
                "takesUploads": self.takes_uploads and self.online(), "asked": self._ask is not None}


class Session(requests.Session):
    """A requests session for ytmusicapi whose calls go through the app on their computer.
    ytmusicapi insists on a real requests.Session, so it's one - with its sending replaced."""

    def __init__(self, relay):
        super().__init__()
        self.relay = relay

    def request(self, method, url, params=None, data=None, headers=None, cookies=None, files=None,
                auth=None, timeout=None, allow_redirects=True, proxies=None, hooks=None, stream=None,
                verify=None, cert=None, json=None):
        if params:
            url = url + ("&" if "?" in url else "?") + urllib.parse.urlencode(params)
        body = None
        if json is not None:
            body = globals()["json"].dumps(json)
        elif isinstance(data, (str, bytes)):
            body = data.decode("utf-8") if isinstance(data, bytes) else data
        status, reason, text, kind = self.relay.call(method, url, dict(headers or {}), body)
        r = requests.Response()
        r.status_code = status
        r.reason = reason
        r.url = url
        r._content = text.encode("utf-8")
        r.encoding = "utf-8"
        if kind:
            r.headers["Content-Type"] = kind
        return r


_relays = {}
_lock = threading.Lock()


def relay_for(uid):
    """This person's relay (the owner's is under None), made the first time it's wanted."""
    with _lock:
        if uid not in _relays:
            _relays[uid] = Relay(uid or "the owner")
        return _relays[uid]
