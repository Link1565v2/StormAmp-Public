"""Offline: YouTube Music calls made through the StormAmp app on someone's own computer
(ytmrelay.py). The server's sync works as it always does, but each call goes to the app on
their PC to be signed and sent - so their session never comes here. A stand-in plays that app
(a thread answering what it's handed), with the real ytmusicapi on this side: no Google, no
YouTube Music, no sign-in.

Needs ytmusicapi, which python -I hides: run it with the ordinary Python."""
import json
import os
import sys
import threading
import time

HERE = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
sys.path.insert(0, HERE)
import ytmrelay  # noqa: E402
import ytmusic  # noqa: E402
from tidal import TidalError  # noqa: E402

bad = []


def is_(what, got, want):
    if got != want:
        bad.append(f"{what}: {got!r} - wanted {want!r}")


if ytmusic.available():
    print("ytmusicapi isn't installed for this Python (python -I hides it): run this with the ordinary one")
    sys.exit(1)

YTM = "https://music.youtube.com"
PAGE = '<html><script>ytcfg.set({"VISITOR_DATA":"VISITOR-1"});</script></html>'
MENU = {"actions": [{"openPopupAction": {"popup": {"multiPageMenuRenderer": {"header": {
    "activeAccountHeaderRenderer": {"accountName": {"runs": [{"text": "Guest"}]},
                                    "channelHandle": {"runs": [{"text": "@guest"}]},
                                    "accountPhoto": {"thumbnails": [{"url": "https://x/p.jpg"}]}}}}}}}]}


class FakePC:
    """Plays the app on their computer: takes each call, answers it as YouTube Music would."""

    def __init__(self, relay, answer=None):
        self.relay, self.seen, self.stop = relay, [], False
        self.answer = answer or self.youtube_music
        self.thread = threading.Thread(target=self.run, daemon=True)
        self.thread.start()
        until = time.time() + 5
        while not relay.online() and time.time() < until:    # (it's "open" once it has asked)
            time.sleep(0.01)

    def run(self):
        while not self.stop:
            job = self.relay.next(wait=0.5)
            if job:
                self.seen.append(job)
                self.relay.answer({"id": job["id"], **self.answer(job)})

    @staticmethod
    def youtube_music(job):
        if job["method"] == "GET" and job["url"].rstrip("/") == YTM:
            return {"status": 200, "text": PAGE, "type": "text/html"}
        if "/youtubei/v1/account/account_menu" in job["url"]:
            return {"status": 200, "text": json.dumps(MENU), "type": "application/json"}
        return {"status": 404, "text": "{}", "type": "application/json"}


# ---------------------------------------------------------------- the app isn't open
r = ytmrelay.Relay("plex:2")
is_("never asked: not open", r.online(), False)
try:
    r.call("GET", YTM)
    bad.append("a call with the app closed should have said so")
except ytmrelay.Offline as e:
    is_("and says what to do", "Open it" in str(e), True)
try:
    ytmusic.YTMusic(relay=r).session_me()
    bad.append("a sync with the app closed should have said so")
except TidalError as e:
    is_("through ytmusic it's a 503, not a sign-in trouble", e.status, 503)
    is_("said plainly", "isn't open" in str(e), True)

# ---------------------------------------------------------------- a whole call, with real ytmusicapi
pc = FakePC(r)
is_("open once it asks", r.online(), True)
api = ytmusic.YTMusic(relay=r)
is_("who it is, from YouTube Music through the app", api.session_me(), {"name": "Guest", "handle": "@guest"})
urls = [j["url"].split("?")[0] for j in pc.seen]
is_("the visitor id first, then the account", urls[:2], [YTM, YTM + "/youtubei/v1/account/account_menu"])
menu = next(j for j in pc.seen if "account_menu" in j["url"])
names = {k.lower() for k in menu["headers"]}
# the point: nothing of a sign-in goes from here to the app - it signs each call itself
is_("no cookie handed over", "cookie" in names, False)
is_("no authorization either", "authorization" in names, False)
is_("nor anything of the stand-in session", any("relayed" in str(v) for v in menu["headers"].values()), False)
is_("but the visitor id it learnt is", menu["headers"].get("X-Goog-Visitor-Id"), "VISITOR-1")
is_("the body is ytmusicapi's", "context" in json.loads(menu["body"]), True)
is_("and the count", r.state()["served"], len(pc.seen))
pc.stop = True
pc.thread.join(2)

# ---------------------------------------------------------------- what the app answers, said properly
r2 = ytmrelay.Relay("plex:3")
pc2 = FakePC(r2, lambda job: ({"status": 200, "text": PAGE, "type": "text/html"} if job["method"] == "GET"
                              else {"status": 403, "text": "", "refused": True}))
try:
    ytmusic.YTMusic(relay=r2).session_me()
    bad.append("a refused call should have failed")
except TidalError as e:
    is_("refused by the app isn't taken for being signed out", e.status, 502)
    is_("and says so", "refused" in str(e), True)
is_("and is counted as refused", r2.state()["refused"] >= 1, True)
pc2.stop = True
pc2.thread.join(2)

# ---------------------------------------------------------------- the plumbing
r3 = ytmrelay.Relay("plex:4")
r3.seen = time.time()                               # (open, but nobody answering)
t0 = time.time()
try:
    r3.call("POST", YTM + "/youtubei/v1/browse", wait=0.3)
    bad.append("an unanswered call should give up")
except ytmrelay.Offline as e:
    is_("an unanswered call gives up", "stopped answering" in str(e), True)
is_("in its own time", time.time() - t0 < 2, True)
# and then it's taken as closed: the rest of a sync says so at once, not after the same wait
is_("not answering: taken as closed", r3.online(), False)
t0 = time.time()
try:
    r3.call("POST", YTM + "/youtubei/v1/search", wait=5)
    bad.append("a call to an app that stopped answering should fail")
except ytmrelay.Offline:
    is_("the next call fails at once", time.time() - t0 < 0.5, True)
r3.seen = time.time()                               # (until it asks again)
is_("and isn't handed out late", r3.next(wait=0), None)
is_("an answer to nothing is ignored", r3.answer({"id": 999, "status": 200, "text": "x"}), False)
is_("nor a garbled one", r3.answer({"id": "x", "status": "y"}), False)

# answers come back to whoever asked, whatever order the app answers in
got = {}


def ask(n):
    got[n] = r3.call("POST", f"{YTM}/youtubei/v1/browse?n={n}", body="{}", wait=5)


callers = [threading.Thread(target=ask, args=(n,)) for n in (1, 2, 3)]
for c in callers:
    c.start()
jobs = []
until = time.time() + 5
while len(jobs) < 3 and time.time() < until:
    j = r3.next(wait=0.2)
    if j:
        jobs.append(j)
for j in reversed(jobs):
    r3.answer({"id": j["id"], "status": 200, "text": j["url"][-1], "type": "text/plain"})
for c in callers:
    c.join(5)
is_("each answer to its own call", {n: got.get(n, (0, "", "", ""))[2] for n in (1, 2, 3)}, {1: "1", 2: "2", 3: "3"})

# too big to take: a 502, not a server holding all of it
threading.Thread(target=lambda: (lambda j: r3.answer({"id": j["id"], "status": 200, "text": "x" * (ytmrelay.MOST + 1)}))(
    r3.next(wait=5)), daemon=True).start()
is_("an answer too big is refused", r3.call("GET", YTM, wait=5)[0], 502)

# closed is closed: it's "open" only while it keeps asking
r3.seen = time.time() - ytmrelay.ONLINE - 1
is_("not asked for a while: closed", r3.online(), False)
is_("someone's relay is theirs", ytmrelay.relay_for("plex:9") is ytmrelay.relay_for("plex:9"), True)
is_("and nobody else's", ytmrelay.relay_for("plex:9") is ytmrelay.relay_for(None), False)

# ---- uploads asked for from a phone, collected by the app with its "anything for me?"
ra = ytmrelay.Relay("asks")
is_("an app that hasn't said it takes them isn't offered them", ra.state()["takesUploads"], False)
ra.next(wait=0.1, takes=True)
is_("one that has, is", ra.state()["takesUploads"], True)
ra.ask_upload(["101"])
ra.ask_upload(["102", "101"])
is_("asked twice before it's collected: one request", ra.state()["asked"], True)
t0 = time.time()
is_("an app waiting for work is answered at once", (ra.next(wait=5, takes=True), time.time() - t0 < 1), (None, True))
is_("and handed both songs, once", ra.take_upload()["rks"], ["101", "102"])
is_("then nothing", ra.take_upload(), None)
ra.ask_upload(["101"])
ra.ask_upload(None)
is_("a song and then every song: every song", ra.take_upload()["rks"], None)
ra.ask_upload(["103"])
t0 = time.time()
is_("an app that doesn't take them isn't hurried for one", (ra.next(wait=0.3), time.time() - t0 >= 0.25), (None, True))
ra._ask["at"] -= ytmrelay.ASK_KEEP + 1
is_("one never collected goes stale", ra.take_upload(), None)
ra.seen = 0
is_("an app that's closed isn't offered them", ra.state()["takesUploads"], False)

print("ytmrelay ok" if not bad else "FAILED:\n" + "\n".join(bad))
sys.exit(1 if bad else 0)
