r"""Parties (party.py, and app.py's /api/party routes), with stand-ins only: no Plex, no network,
no real people, no real sign-ins, nothing written outside a temporary folder. Run from the folder
holding the patched app.py and party.py:  python -I check_party.py C:\\path\\to\\StormAmp

What it checks: who may join (this server's people, or a guest with the link), that a guest's
party sign-in reaches the party's endpoints and nothing else, that adds reach the host's player
as the remote's "add" command, that only your own adds can be taken back, where Tidal songs may
come from, saving a party as a playlist, covers (a Tidal song's too), starting one from a playlist
already there, the long poll, songs waiting for a player that was asleep (and taking one back), Play Next, and the party
following the host's music to another player (Bring Here), and the party's
settings changed while it's on (who can join, add, play next; guests' Tidal), a song only
once in the queue, and the host taking someone out.
"""
import json
import os
import sys
import tempfile
import types
import threading
import time

HERE = os.path.dirname(os.path.abspath(__file__))
sys.path[:0] = [HERE, sys.argv[1] if len(sys.argv) > 1 else ".."]
import _isolate  # noqa: E402,F401  (a temp data folder, no real Plex: tests/_isolate.py; before app)
os.environ["PPE_PORT"] = str(_isolate.free_port())
import app                      # noqa: E402  (the patched copy here)
import party as partymod        # noqa: E402
import remote as remotemod      # noqa: E402
from auth import OWNER          # noqa: E402

fails = 0


def check(name, cond, extra=""):
    global fails
    fails += 0 if cond else 1
    print(f"{'PASS' if cond else 'FAIL'}  {name} {extra}")


# ---------------------------------------------------------------- the stand-ins
ALICE, BOB, CAROL = "plex:1", "plex:2", "plex:3"
NAMES = {OWNER: "Sam", ALICE: "Alice", BOB: "Bob", CAROL: "Carol"}
GRANTS = {ALICE: {"tidal.search"}}          # (Alice may search Tidal; nobody may play it yet)

LIB = {
    "1": {"ratingKey": "1", "title": "One", "artist": "A", "album": "First", "albumKey": "900",
          "duration": 180000, "file": r"L:\Music\A\First\one.flac", "plays": 12, "rating": 10},
    "2": {"ratingKey": "2", "title": "Two", "artist": "B", "album": "Second", "albumKey": "901",
          "duration": 200000, "file": r"L:\Music\B\Second\two.flac", "plays": 3, "rating": None},
    "3": {"ratingKey": "3", "title": "Three", "artist": "C", "album": "Second", "albumKey": "901",
          "duration": 210000, "file": r"L:\Music\C\three.flac", "plays": 0, "rating": None},
}


class FakeLib:
    tracks = list(LIB.values())

    @staticmethod
    def get(key):
        return LIB.get(str(key))

    @staticmethod
    def search(text, limit=50):
        text = text.lower()
        return [t for t in LIB.values() if text in (t["title"] + " " + t["artist"]).lower()][:limit]


class FakeBrowser:
    albums = {"900": {"thumb": "/library/metadata/900/thumb/1"}, "901": {"thumb": None}}


class FakePlexServer:
    @staticmethod
    def thumb(path, size):
        return f"img{size}:{path}".encode(), "image/jpeg"


class FakePlex:
    def __init__(self, who):
        self.who, self.made = who, []

    def create_playlist(self, title, keys):
        self.made.append((title, list(keys)))
        return 4242

    # one of their playlists, to start a party from (app.py /api/party/start with `playlist`)
    def playlists(self):
        return [{"id": "77", "title": "Friday Night", "smart": False, "count": 3}] if self.who == OWNER else []

    def playlist_items(self, pid):
        if str(pid) != "77" or self.who != OWNER:
            raise LookupError("no playlist of theirs has that id")
        return [dict(LIB["1"]), dict(LIB["2"]), dict(LIB["3"])]


PX = {uid: FakePlex(uid) for uid in NAMES}
TMP = tempfile.mkdtemp(prefix="party-test-")

app.plex = FakePlexServer()
app.plex_for = lambda uid, force=False: PX[uid]
app.library = lambda: FakeLib()
app.browser = lambda: FakeBrowser()
app.in_music = lambda key: str(key) in LIB
app.may = lambda uid, what: what in GRANTS.get(uid, set())
app.user_info = lambda uid: {"id": uid, "name": NAMES[uid], "owner": uid == OWNER}
app.tidal_find = lambda text: {"tracks": [{"id": "777", "title": "Tidal Song", "artist": "T",
                                           "album": "Album", "duration": 240000, "albumId": "55"}]}
app.share_fields = lambda pid, uid: {}
app.shared_playlists = lambda uid: []
app.shares = types.SimpleNamespace(mode=lambda pid, uid: None, owner=lambda pid: None)
app.parties = partymod.Parties()
app.remote = remotemod.Remote()
parties, remote = app.parties, app.remote
_queued, app._party_queued = app._party_queued, (lambda *a: set())   # (checked on its own, below)

# the host's player, as it tells the server (remote.py)
QUEUE = {"tracks": [dict(LIB["1"]), dict(LIB["2"])], "index": 0, "from": "Playlist: Friday", "shuffled": False}
remote.state(OWNER, {"id": "web1", "name": "Living Room", "kind": "web", "queue": QUEUE,
                     "state": {"track": {"ratingKey": "1", "title": "One", "artist": "A"}, "playing": True}})
remote.state(OWNER, {"id": "tv1", "name": "The TV", "kind": "tv", "state": {}})
remote.state(ALICE, {"id": "alicepc", "name": "Alice PC", "kind": "web", "state": {}})
SENT = []
_command = remote.command
remote.command = lambda uid, body: SENT.append((uid, dict(body))) or _command(uid, body)


class Call:
    """A request to the party routes, as a person or as a guest (no HTTP)."""
    def __init__(self, uid=None, guest=None, command="GET", body=None):
        h = app.Handler.__new__(app.Handler)
        h.uid, h.guest, h.command = uid, guest, command
        h.px = PX.get(uid)
        h.api_scope = None
        h.client_address = ("127.0.0.1", 0)   # (app.py's _ip: who's asking, for its per-address limits)
        h._body = lambda: json.loads(json.dumps(body if body is not None else {}))
        h.out, h.heads = None, None
        h._send = lambda status, data, *a, **k: (setattr(h, "out", (status, data)),
                                                 setattr(h, "heads", k.get("headers")))
        h._cookie = lambda value, max_age, name=app.PARTY_COOKIE, same_site="Strict": f"{name}={value}; Max-Age={max_age}"
        self.h = h

    def run(self, p, q=None):
        try:
            self.h._party_routes(p, q or {})
            return self.h.out
        except app.ApiError as e:
            return (e.status, str(e))


def get(uid, p, q=None, guest=None):
    return Call(uid, guest).run(p, q)


def post(uid, p, body, guest=None):
    return Call(uid, guest, "POST", body).run(p)


# ---------------------------------------------------------------- party.py on its own
pp = partymod.Parties()
a = pp.start("u1", "Sam", "d1", "Living Room", "", "server")
check("a party gets a code of its own", len(a["code"]) == partymod.CODE_LEN
      and all(c in partymod.CODE_CHARS for c in a["code"]), a["code"])
check("no name given: named after the host", a["title"] == "Sam's Party", a["title"])
b = pp.start("u1", "Sam", "d2", "The TV", "Round Two", "link")
check("one party each: starting another ends the first", pp.of_host("u1")["code"] == b["code"]
      and len(pp._parties) == 1, list(pp._parties))
try:
    pp.join(a["code"])
    check("the ended party can't be joined", False)
except partymod.PartyError as e:
    check("the ended party can't be joined", e.status == 404, str(e))
try:
    pp.start("u1", "Sam", "", "x", "", "server")
    check("a party needs a player", False)
except partymod.PartyError as e:
    check("a party needs a player", e.status == 400, str(e))
try:
    pp.start("u1", "Sam", "d1", "x", "", "everyone")
    check("who can join must be one of the two", False)
except partymod.PartyError as e:
    check("who can join must be one of the two", e.status == 400, str(e))

_, mid2, tok = pp.join(b["code"], "u2", "Bo")
check("a signed-in person joins as themself", mid2 == "u2" and tok is None)
_, gmid, gtok = pp.join(b["code"], None, "  Guest  Pat ")
check("a guest of a link party gets a token", gtok.startswith("spg_") and gmid.startswith("g"), gmid)
check("the guest's name is tidied", pp.snapshot(b["code"], gmid)["me"]["name"] == "Guest Pat")
check("the token says which party and who", pp.guest(gtok) == (b["code"], gmid), pp.guest(gtok))
check("a made-up token is nobody", pp.guest("spg_nope") is None and pp.guest(None) is None)
srv = pp.start("u9", "Jo", "d9", "Kitchen", "Quiet One", "server")
try:
    pp.join(srv["code"])
    check("a guest can't join a this-server party", False)
except partymod.PartyError as e:
    # (404, the same as no party: codes can't be found by trying them, audit 2026-11-20)
    check("a guest can't join a this-server party", e.status == 404, str(e))
try:
    pp.at(srv["code"])
    check("and its link says nothing about it", False)
except partymod.PartyError as e:
    check("and its link says nothing about it", e.status == 403, str(e))
check("a link party's page says what it is", pp.at(b["code"])["title"] == "Round Two", pp.at(b["code"]))
try:
    pp.leave(b["code"], "u1")
    check("the host ends a party rather than leaving it", False)
except partymod.PartyError as e:
    check("the host ends a party rather than leaving it", e.status == 400, str(e))
pp.note_adds(b["code"], "u2", [{"ratingKey": "5", "title": "Five", "artist": "E"}])
pp.note_adds(b["code"], gmid, [{"ratingKey": "6", "title": "Six", "artist": "F"}])
check("your own add is yours to take back", pp.added_by(b["code"], "u2", "5") is True)
check("someone else's isn't", pp.added_by(b["code"], "u2", "6") is False)
check("the host may take out any of them", pp.added_by(b["code"], "u1", "6") is True)
snap = pp.snapshot(b["code"], gmid)
check("the snapshot says who added what, and which are mine",
      {k: snap["adds"]["6"][k] for k in ("name", "mine", "title")} == {"name": "Guest Pat", "mine": True, "title": "Six"}
      and snap["adds"]["5"]["mine"] is False, snap["adds"])
check("the host's own view says which player it's on (the app asks if that's this one)",
      snap.get("deviceId") is None and pp.snapshot(b["code"], "u1").get("deviceId") == b["device"],
      (snap.get("deviceId"), pp.snapshot(b["code"], "u1").get("deviceId"), b["device"]))
check("everyone in the party is listed, the host first", [x["name"] for x in snap["people"]] == ["Sam", "Bo", "Guest Pat"],
      [x["name"] for x in snap["people"]])
pp.leave(b["code"], gmid)
check("leaving takes the guest's token with it", pp.guest(gtok) is None)
check("... and them off the list", len(pp.snapshot(b["code"], "u2")["people"]) == 2)
pp.host_device_changed("u1", "d3")
check("the party follows the host to another player", pp.host_of(b["code"])[1] == "d3")

# the long poll: it comes back on a change on either side, and when the party's over
partymod.WAIT = 2
t0 = time.time()
r = pp.poll(b["code"], "u2", pp.of_host("u1")["ver"], lambda: 7, 7)
check("nothing changed: held, then nothing", time.time() - t0 >= 1.8 and r["party"] is None, r)
out = {}
th = threading.Thread(target=lambda: out.setdefault("r", pp.poll(b["code"], "u2", pp.of_host("u1")["ver"], lambda: 7, 7)))
th.start()
time.sleep(0.2)
pp.note_adds(b["code"], "u2", [{"ratingKey": "7", "title": "Seven", "artist": "G"}])
th.join(2)
check("a song added wakes everyone's poll", out.get("r", {}).get("party") is not None, out)
side = {"v": 7}
t0 = time.time()
r = pp.poll(b["code"], "u2", pp.of_host("u1")["ver"], lambda: side["v"], 6)
check("the player saying what it's playing wakes it too", time.time() - t0 < 1.5 and r["otherVer"] == 7, r)
out = {}
th = threading.Thread(target=lambda: out.setdefault("r", pp.poll(b["code"], "u2", pp.of_host("u1")["ver"], lambda: 7, 7)))
th.start()
time.sleep(0.2)
pp.end(b["code"], "u1")
th.join(2)
check("ending the party tells everyone watching", out.get("r", {}).get("ended") is True, out)
try:
    pp.end(srv["code"], "u2")
    check("only the host ends it", False)
except partymod.PartyError as e:
    check("only the host ends it", e.status == 403, str(e))
partymod.WAIT = 25

# ---------------------------------------------------------------- the server's routes
st, d = post(OWNER, "/api/party/start", {"device": "nope", "who": "server"})
check("a party can't start on a player that isn't open", st == 404, d)
st, d = post(ALICE, "/api/party/start", {"device": "web1", "who": "server"})
check("nor on someone else's player", st == 404, d)
st, d = post(OWNER, "/api/party/start", {"device": "web1", "title": "Friday", "who": "link"})
check("the owner starts a party on their own player", st == 200 and d["title"] == "Friday"
      and d["player"]["name"] == "Living Room", d if st != 200 else d["code"])
CODE = d["code"]
check("the party shows what's playing and the queue", d["player"]["state"]["playing"] is True
      and [t["title"] for t in d["queue"]["tracks"]] == ["One", "Two"], d["queue"])
check("the queue's songs carry nothing private",
      not any(k in d["queue"]["tracks"][0] for k in ("file", "plays", "rating")), d["queue"]["tracks"][0])
check("the host is in it, as the host", d["me"]["host"] is True and d["people"][0]["name"] == "Sam", d["people"])
# (audit 2026-12-11: the host player's state as the page uses it, never the whole object the player reports)
remote.state(OWNER, {"id": "web1", "name": "Living Room", "kind": "web", "queue": QUEUE,
                     "state": {"track": {"ratingKey": "1", "title": "One", "artist": "A", "file": "M:\\Music\\One.flac",
                                         "plays": 9}, "playing": True, "volume": 40, "anythingNew": "not for guests"}})
st, d = get(OWNER, "/api/party/view", {"code": [CODE]})
check("the player's state: only playing and the song, the song as the queue's are",
      set(d["player"]["state"]) == {"playing", "track"} and d["player"]["state"]["track"]["title"] == "One"
      and not any(k in d["player"]["state"]["track"] for k in ("file", "plays")), d["player"]["state"])
remote.state(OWNER, {"id": "web1", "name": "Living Room", "kind": "web", "queue": QUEUE,
                     "state": {"track": {"ratingKey": "1", "title": "One", "artist": "A"}, "playing": True}})

st, d = get(ALICE, "/api/party/list")
check("the party is on the list for other people here", st == 200
      and [x["code"] for x in d["parties"]] == [CODE] and d["parties"][0]["host"] == "Sam", d)
check("and their own players are listed to start one on", [p["id"] for p in d["players"]] == ["alicepc"], d["players"])
st, d = get(CAROL, "/api/party/view", {"code": [CODE]})
check("someone who hasn't joined can't see it", st == 403, d)
st, d = post(ALICE, "/api/party/join", {"code": CODE.lower()})
check("Alice joins (the code's case doesn't matter)", st == 200 and d["me"]["name"] == "Alice"
      and d["me"]["guest"] is False, d if st != 200 else d["me"])
st, d = post(BOB, "/api/party/join", {"code": CODE})
check("Bob joins too", st == 200 and len(d["people"]) == 3, d if st != 200 else d["people"])

# a guest with the link
st, d = get(None, "/api/party/at", {"code": [CODE]})
check("the link page says what the party is, before joining", st == 200 and d["title"] == "Friday"
      and set(d) == {"code", "title", "host", "people", "full"}, d)
c = Call(None, None, "POST", {"code": CODE, "name": "Pat"})
st, d = c.run("/api/party/join")
check("a guest joins with the link and a name", st == 200 and d["me"]["guest"] is True and d["me"]["name"] == "Pat",
      d if st != 200 else d["me"])
cookie = (c.h.heads or {}).get("Set-Cookie", "")
check("their party sign-in comes back as a cookie", cookie.startswith(app.PARTY_COOKIE + "=spg_"), cookie[:30])
GUEST = parties.guest(cookie.split("=", 1)[1].split(";")[0])
check("that cookie stands for this party and this guest", GUEST and GUEST[0] == CODE, GUEST)
st, d = get(None, "/api/party/view", {"code": [CODE]}, guest=GUEST)
check("the guest sees the party", st == 200 and d["me"]["name"] == "Pat", d if st != 200 else d["me"]["name"])
st, d = get(None, "/api/party/view", {"code": ["AAAAAA"]}, guest=GUEST)
check("a guest's cookie reaches only their own party", st == 403, d)

# what a guest's sign-in can reach at all
check("a guest reaches the party's own endpoints only",
      app.PARTY_GUEST == app.PARTY_OPEN | {("GET", "/api/party/view"), ("GET", "/api/party/poll"),
                                           ("GET", "/api/party/search"), ("GET", "/api/party/cover"),
                                           ("GET", "/api/party/face"),
                                           ("POST", "/api/party/add"), ("POST", "/api/party/remove"),
                                           ("POST", "/api/party/leave")}, sorted(app.PARTY_GUEST))
check("nothing a guest reaches streams music or reads the library",
      not any(p.startswith(("/api/stream", "/api/track", "/api/playlists", "/api/browse", "/api/search"))
              for _, p in app.PARTY_GUEST), sorted(p for _, p in app.PARTY_GUEST))
for one in ("/api/party/start", "/api/party/end", "/api/party/save", "/api/party/list", "/api/party/device"):
    check(f"{one} is the host's, never a guest's",
          not any(p == one for _, p in app.PARTY_GUEST))

# ---- searching
st, d = get(BOB, "/api/party/search", {"code": [CODE], "q": ["o"]})
check("one letter isn't a search", st == 400, d)
st, d = get(BOB, "/api/party/search", {"code": [CODE], "q": ["on"]})
check("Bob searches the library", st == 200 and [t["title"] for t in d["tracks"]] == ["One"], d)
check("and gets no Tidal results (he may not search it)", d["tidal"] == [], d)
check("a result carries nothing private", not any(k in d["tracks"][0] for k in ("file", "plays", "rating")), d["tracks"][0])
st, d = get(ALICE, "/api/party/search", {"code": [CODE], "q": ["one"]})
check("Alice, who may search Tidal, gets Tidal results too",
      st == 200 and [t["ratingKey"] for t in d["tidal"]] == ["tidal-777"], d)
st, d = get(None, "/api/party/search", {"code": [CODE], "q": ["one"]}, guest=GUEST)
check("a guest searches the library and never Tidal", st == 200 and d["tidal"] == [], d)
st, d = get(CAROL, "/api/party/search", {"code": [CODE], "q": ["one"]})
check("someone outside the party can't search through it", st == 403, d)

# ---- adding
SENT.clear()
st, d = post(BOB, "/api/party/add", {"code": CODE, "tracks": [{"ratingKey": "3"}]})
check("Bob adds a song: it goes to the host's player", st == 200 and len(SENT) == 1
      and SENT[0][0] == OWNER and SENT[0][1]["to"] == "web1" and SENT[0][1]["cmd"] == "add", SENT)
check("as a whole song taken from the library, not as the page sent it",
      SENT[0][1]["arg"]["tracks"][0]["title"] == "Three" and "file" not in SENT[0][1]["arg"]["tracks"][0], SENT[0][1]["arg"])
check("added to the end, never jumping the queue", SENT[0][1]["arg"]["next"] is False, SENT[0][1]["arg"])
st, d = post(BOB, "/api/party/add", {"code": CODE, "tracks": [{"ratingKey": "1", "title": "Pretend"}]})
check("the title the page sends is ignored", st == 200 and SENT[-1][1]["arg"]["tracks"][0]["title"] == "One")
st, d = post(BOB, "/api/party/add", {"code": CODE, "tracks": [{"ratingKey": "999"}]})
check("a song not in the library: refused", st == 404, d)
st, d = post(BOB, "/api/party/add", {"code": CODE, "tracks": [{"ratingKey": "../../etc"}]})
check("anything that isn't a song: refused", st == 400, d)
st, d = post(BOB, "/api/party/add", {"code": CODE, "tracks": []})
check("no songs: refused", st == 400, d)
st, d = post(BOB, "/api/party/add", {"code": CODE, "tracks": [{"ratingKey": "1"}] * 51})
check("more than 50 at a time: refused", st == 400, d)
st, d = post(None, "/api/party/add", {"code": CODE, "tracks": [{"ratingKey": "2"}]}, guest=GUEST)
check("a guest adds a library song", st == 200, d)
st, d = post(None, "/api/party/add", {"code": CODE, "tracks": [{"ratingKey": "tidal-777"}]}, guest=GUEST)
check("a guest can't add from Tidal (no account here)", st == 403, d)
st, d = post(BOB, "/api/party/add", {"code": CODE, "tracks": [{"ratingKey": "tidal-777"}]})
check("nor can someone the owner hasn't let search Tidal", st == 403, d)
st, d = post(ALICE, "/api/party/add", {"code": CODE, "tracks": [{"ratingKey": "tidal-777"}]})
check("Alice may search Tidal, but the host can't play it: refused with the reason",
      st == 403 and "can't play songs from Tidal" in d, d)
GRANTS[OWNER] = {"tidal.play"}
st, d = post(ALICE, "/api/party/add", {"code": CODE, "tracks": [
    {"ratingKey": "tidal-777", "title": "Tidal Song", "artist": "T", "album": "Album", "duration": 240000}]})
check("with the host able to play Tidal, it goes through", st == 200
      and SENT[-1][1]["arg"]["tracks"][0]["tidal"] == "777", d if st != 200 else SENT[-1][1]["arg"])
st, d = post(ALICE, "/api/party/add", {"code": CODE, "tracks": [
    {"ratingKey": "tidal-777", "title": "x" * 999, "duration": "soon"}]})
check("a Tidal song's details are cut down to size", st == 200
      and len(SENT[-1][1]["arg"]["tracks"][0]["title"]) == 300 and SENT[-1][1]["arg"]["tracks"][0]["duration"] == 0,
      SENT[-1][1]["arg"]["tracks"][0]["duration"])
st, d = post(CAROL, "/api/party/add", {"code": CODE, "tracks": [{"ratingKey": "1"}]})
check("someone outside the party can't add", st == 403, d)

# who added what, as everyone sees it
QUEUE["tracks"] = [dict(LIB["1"]), dict(LIB["2"]), dict(LIB["3"])]
remote.state(OWNER, {"id": "web1", "name": "Living Room", "kind": "web", "queue": QUEUE,
                     "state": {"track": {"ratingKey": "1", "title": "One"}, "playing": True}})
st, d = get(BOB, "/api/party/view", {"code": [CODE]})
three = next(t for t in d["queue"]["tracks"] if t["ratingKey"] == "3")
check("the queue says who added a song", st == 200 and three["by"] == "Bob" and three["mine"] is True, three)
st, d = get(ALICE, "/api/party/view", {"code": [CODE]})
three = next(t for t in d["queue"]["tracks"] if t["ratingKey"] == "3")
check("and that it isn't yours when it isn't", three["by"] == "Bob" and three["mine"] is False, three)

# ---- taking one back
SENT.clear()
st, d = post(ALICE, "/api/party/remove", {"code": CODE, "key": "3"})
check("you can't take out someone else's song", st == 403 and not SENT, d)
st, d = post(BOB, "/api/party/remove", {"code": CODE, "key": "3"})
check("you can take out your own", st == 200 and SENT[-1][1]["cmd"] == "remove"
      and SENT[-1][1]["arg"] == {"ratingKey": "3"}, SENT)
check("the player's remove command exists for it", "remove" in remotemod.COMMANDS)
check("an API key still can't send it", "remove" not in app.API_KEY_COMMANDS, sorted(app.API_KEY_COMMANDS))
st, d = post(BOB, "/api/party/remove", {"code": CODE, "key": "3"})
check("and only once", st == 403, d)

# ---- covers
st, d = get(None, "/api/party/cover", {"code": [CODE], "a": ["900"], "s": ["240"]}, guest=GUEST)
check("a guest gets an album's cover", st == 200 and d.startswith(b"img240:"), d)
st, d = get(None, "/api/party/cover", {"code": [CODE], "a": ["901"]}, guest=GUEST)
check("an album with no cover: 404", st == 404, d)
st, d = get(None, "/api/party/cover", {"code": [CODE], "a": ["/library/metadata/1/thumb/1"]}, guest=GUEST)
check("a cover can only be asked for by album key", st == 404, d)
st, d = get(None, "/api/party/cover", {"code": [CODE], "a": ["900"], "s": ["4000"]}, guest=GUEST)
check("and only at the sizes the app uses", st == 400, d)

# a song from Tidal keeps its cover on Tidal, which the page isn't allowed to load from (the
# Content-Security-Policy), and /api/tidal/img is the owner's - so a party fetches those too.
TIDAL_IMG = "https://resources.tidal.com/images/aa/bb/640x640.jpg"
check("a Tidal cover address is known to be Tidal's",
      getattr(app.image_service(TIDAL_IMG), "key", None) == "tidal")
check("somewhere else's isn't a music service's",
      app.image_service("https://evil.example.com/a.jpg") is None and app.image_service("") is None)
_realimg, got = app.service_image, []            # (nothing is fetched here: no network in a test)
app.service_image = lambda svc, u: (got.append((svc.key, u)), (b"jpeg-bytes", "image/jpeg"))[1]
st, d = get(None, "/api/party/cover", {"code": [CODE], "u": [TIDAL_IMG], "s": ["240"]}, guest=GUEST)
check("a guest gets a Tidal song's cover through the server", st == 200 and d == b"jpeg-bytes"
      and got == [("tidal", TIDAL_IMG)], (st, got))
st, d = get(None, "/api/party/cover", {"code": [CODE], "u": ["https://evil.example.com/a.jpg"]}, guest=GUEST)
check("an address that isn't a music service's is refused", st == 400 and len(got) == 1, (st, d))
st, d = get(None, "/api/party/cover", {"code": [CODE], "u": [TIDAL_IMG], "s": ["4000"]}, guest=GUEST)
check("a service's cover, at the app's sizes only", st == 400 and len(got) == 1, (st, d))
st, d = get(None, "/api/party/cover", {"code": [TIDAL_IMG], "u": [TIDAL_IMG]}, guest=GUEST)
check("and only for a party you're in", st in (403, 404) and len(got) == 1, (st, d))
app.service_image = _realimg

# ---- saving it as a playlist
st, d = post(BOB, "/api/party/save", {"code": CODE})
check("only the host saves the party as a playlist", st == 403, d)
st, d = post(OWNER, "/api/party/save", {"code": CODE, "title": "Friday Night"})
check("the host saves it: the queue's library songs, each once", st == 200 and d["count"] == 3
      and PX[OWNER].made[-1] == ("Friday Night", ["1", "2", "3"]), d if st != 200 else PX[OWNER].made[-1])
QUEUE["tracks"] = [{"ratingKey": "tidal-777", "title": "Tidal Song"}]
remote.state(OWNER, {"id": "web1", "name": "Living Room", "kind": "web", "queue": QUEUE, "state": {}})
st, d = post(OWNER, "/api/party/save", {"code": CODE})
check("a queue of Tidal songs has nothing to put in a Plex playlist", st == 400, d)

# ---- the host moves the music to another player
st, d = post(OWNER, "/api/party/device", {"code": CODE, "device": "tv1"})
check("Play on… moves the party with it", st == 200 and parties.host_of(CODE)[1] == "tv1", parties.host_of(CODE))
SENT.clear()
st, d = post(BOB, "/api/party/add", {"code": CODE, "tracks": [{"ratingKey": "1"}]})
check("and adds go to the player it moved to", st == 200 and SENT[-1][1]["to"] == "tv1", SENT)

# ---- leaving and ending
st, d = post(None, "/api/party/leave", {"code": CODE}, guest=GUEST)
check("a guest leaves, and their sign-in goes with them", st == 200 and parties.guest(cookie.split("=", 1)[1].split(";")[0]) is None)
st, d = post(ALICE, "/api/party/end", {"code": CODE})
check("only the host ends it", st == 403, d)
st, d = post(OWNER, "/api/party/end", {"code": CODE})
check("the host ends it", st == 200, d)
st, d = get(BOB, "/api/party/view", {"code": [CODE]})
check("afterwards there's nothing to see", st == 404, d)
st, d = post(BOB, "/api/party/join", {"code": CODE})
check("and nothing to join", st == 404, d)
st, d = get(OWNER, "/api/party/list")
check("the list is empty again", st == 200 and d["parties"] == [], d)
st, d = get(OWNER, "/api/party/nonsense")
check("an endpoint that isn't there: 404", st == 404, d)

# ---- starting one from a queue or a playlist already there (2026-11-16)
# The page sends its own queue to the player itself (only it has that queue); a playlist is put on
# by the server, from its id, so it works whichever kind of player is hosting.
remote.state(OWNER, {"id": "web1", "name": "Living Room", "kind": "web",
                     "queue": {"tracks": [dict(LIB["1"])], "index": 0, "from": "Old"},
                     "state": {"track": {"ratingKey": "1"}, "playing": True}})
SENT.clear()
st, d = post(OWNER, "/api/party/start", {"device": "web1", "who": "server", "playlist": "77"})
check("a party can be started from a playlist", st == 200, d)
check("it's named after the playlist, with no name typed", st == 200 and d["title"] == "Friday Night", d)
load = [x for x in SENT if x[1].get("cmd") == "load"]
check("the playlist is put on the player first", len(load) == 1 and load[0][1]["to"] == "web1"
      and [t["title"] for t in load[0][1]["arg"]["tracks"]] == ["One", "Two", "Three"], load)
check("from the start of it, playing", bool(load) and load[0][1]["arg"]["index"] == 0
      and load[0][1]["arg"]["play"] is True, load)
check("and it says where it came from", bool(load) and load[0][1]["arg"]["from"] == "Playlist: Friday Night", load)
FROM = d["code"]
st, d = post(OWNER, "/api/party/start", {"device": "web1", "who": "server", "playlist": "77",
                                         "title": "Mine", "shuffle": True})
check("a name typed wins over the playlist's", st == 200 and d["title"] == "Mine", d)
check("starting another ends the first", get(OWNER, "/api/party/view", {"code": [FROM]})[0] == 404)
SECOND = d["code"]
st, d = post(ALICE, "/api/party/start", {"device": "alicepc", "who": "server", "playlist": "77"})
check("a playlist that isn't theirs can't be started from", st == 404, d)
st, d = post(OWNER, "/api/party/start", {"device": "web1", "who": "server", "playlist": "nope"})
check("nor one that isn't a playlist at all", st == 404, d)
check("and the party it would have replaced is still on",
      get(OWNER, "/api/party/view", {"code": [SECOND]})[0] == 200)
post(OWNER, "/api/party/end", {"code": SECOND})

# ---- a host player that was asleep still gets the songs (remote.py SLOW), and the party says
# so meanwhile. This is what went wrong in use: an add was dropped after 30 seconds, quietly.
st, d = post(OWNER, "/api/party/start", {"device": "web1", "who": "server", "title": "Late"})
LATE = d["code"]
post(BOB, "/api/party/join", {"code": LATE})
st, d = post(BOB, "/api/party/add", {"code": LATE, "tracks": [{"ratingKey": "3"}]})
check("a song added while the host's player is away is taken", st == 200, d)
wait = {w["title"]: w for w in d["waiting"]}
check("and the party shows it waiting for that player", list(wait) == ["Three"]
      and wait["Three"]["by"] == "Bob", d["waiting"])
remotemod.WAIT = 0                      # (so a poll with nothing for it comes straight back)
SEEN = remote.people[OWNER]["web1"]["cseq"] - 1          # (everything before this party's add)
cmds = remote.wait(OWNER, "web1", SEEN)["cmds"]
check("the player gets it when it next asks", [c["cmd"] for c in cmds] == ["add"], cmds)
# ...even a few minutes later, which a phone asleep or in the background easily is
for c in remote.people[OWNER]["web1"]["cmds"]:
    c["sent"] -= remotemod.STALE + 60
late = remote.wait(OWNER, "web1", SEEN)["cmds"]
check("an add minutes old is still given to it", [c["cmd"] for c in late] == ["add"], late)
for c in remote.people[OWNER]["web1"]["cmds"]:
    c["sent"] -= remotemod.SLOW
check("but not one from hours ago", remote.wait(OWNER, "web1", SEEN)["cmds"] == [])
remote.command(OWNER, {"to": "web1", "cmd": "play"})
for c in remote.people[OWNER]["web1"]["cmds"]:
    c["sent"] -= remotemod.STALE + 5
check("playing, pausing and skipping still go stale quickly",
      [c["cmd"] for c in remote.wait(OWNER, "web1", SEEN)["cmds"]] == [])
# once the player says it has the song, it isn't waiting any more
remote.state(OWNER, {"id": "web1", "name": "Living Room", "kind": "web",
                     "queue": {"tracks": [dict(LIB["1"]), dict(LIB["3"])], "index": 0, "from": "Late"},
                     "state": {"track": {"ratingKey": "1"}, "playing": True}})
st, d = get(BOB, "/api/party/view", {"code": [LATE]})
check("once the player has it, it stops waiting", st == 200 and d["waiting"] == []
      and [t["title"] for t in d["queue"]["tracks"]] == ["One", "Three"], d["waiting"])

# ---- a player that has gone altogether (closed, asleep for a while): the party holds the songs
remote.people[OWNER].pop("web1", None)                  # (as remote.py drops one that stopped asking)
st, d = post(BOB, "/api/party/add", {"code": LATE, "tracks": [{"ratingKey": "2"}]})
check("a song added while that player is gone is still taken", st == 200, d)
check("and it's waiting, not lost", "Two" in [w["title"] for w in d["waiting"]], d["waiting"])
remote.state(OWNER, {"id": "web1", "name": "Living Room", "kind": "web",
                     "queue": {"tracks": [dict(LIB["1"]), dict(LIB["3"])], "index": 0, "from": "Late"},
                     "state": {"track": {"ratingKey": "1"}, "playing": True}})
SENT.clear()
get(BOB, "/api/party/view", {"code": [LATE]})
check("when that player comes back, it's given to it",
      [c[1]["arg"]["tracks"][0]["title"] for c in SENT if c[1]["cmd"] == "add"] == ["Two"], SENT)
check("and only once", (get(BOB, "/api/party/view", {"code": [LATE]}),
                        len([c for c in SENT if c[1]["cmd"] == "add"]))[1] == 1, SENT)

# ---- Play Next: the host chooses who may when they start it
st, d = post(BOB, "/api/party/add", {"code": LATE, "tracks": [{"ratingKey": "2"}], "next": True})
check("in a host-only party, nobody else can play a song next", st == 403, d)
check("the host may, in their own party",
      post(OWNER, "/api/party/add", {"code": LATE, "tracks": [{"ratingKey": "2"}], "next": True})[0] == 200)
check("and it reaches the player as a next add", SENT[-1][1]["arg"]["next"] is True, SENT[-1])
st, d = get(BOB, "/api/party/view", {"code": [LATE]})
check("the party tells each person whether they may", d["mayNext"] is False and d["next"] == "host", d["mayNext"])
post(OWNER, "/api/party/end", {"code": LATE})
st, d = post(OWNER, "/api/party/start", {"device": "web1", "who": "server", "title": "Open", "next": "all"})
check("a party can be started where anyone may play a song next", st == 200 and d["next"] == "all", d)
OPEN = d["code"]
post(BOB, "/api/party/join", {"code": OPEN})
st, d = post(BOB, "/api/party/add", {"code": OPEN, "tracks": [{"ratingKey": "2"}], "next": True})
check("and then they can", st == 200 and SENT[-1][1]["arg"]["next"] is True, d)
check("which everyone's view says", d["mayNext"] is True, d)
st, d = post(OWNER, "/api/party/start", {"device": "web1", "who": "server", "next": "sometimes"})
check("who may play next is one of the two", st == 400, d)
post(OWNER, "/api/party/end", {"code": parties.of_host(OWNER)["code"]})
remotemod.WAIT = 25

# ---- taking back a song that's still waiting for the player (what Guest couldn't do: a waiting
# song had no ✕). Held for a gone player: it's just dropped. Queued for a live one: a "remove"
# follows the "add", so the player does both, in order.
st, d = post(OWNER, "/api/party/start", {"device": "web1", "who": "server", "title": "Takeback"})
TB = d["code"]
post(BOB, "/api/party/join", {"code": TB})
st, d = post(BOB, "/api/party/add", {"code": TB, "tracks": [{"ratingKey": "2"}]})
check("added: it's waiting, and it's theirs", [(w["ratingKey"], w["mine"]) for w in d["waiting"]] == [("2", True)],
      d["waiting"])
st, d = post(BOB, "/api/party/remove", {"code": TB, "key": "2"})
check("a waiting song can be taken back", st == 200 and d["waiting"] == [], d)
check("and the player is told to take it out, after the add", [x[1]["cmd"] for x in SENT[-2:]] == ["add", "remove"],
      SENT[-2:])
remote.people[OWNER].pop("web1", None)                  # (the player goes away altogether)
st, d = post(BOB, "/api/party/add", {"code": TB, "tracks": [{"ratingKey": "3"}]})
check("added while the player's gone: held", parties._parties[TB]["held"] and d["waiting"], d)
st, d = post(BOB, "/api/party/remove", {"code": TB, "key": "3"})
check("taken back while it's held: dropped, not sent later", st == 200 and parties._parties[TB]["held"] == []
      and d["waiting"] == [], d)
st, d = post(BOB, "/api/party/add", {"code": TB, "tracks": [{"ratingKey": "1"}]})
parties._parties[TB]["held"] = []                       # (as if it had reached the player before it went)
st, d = post(BOB, "/api/party/remove", {"code": TB, "key": "1"})
check("one that reached a player that's now gone: says so, rather than pretending", st == 409, d)
st, d = get(CAROL, "/api/party/view", {"code": [TB]})
post(OWNER, "/api/party/end", {"code": TB})
remote.state(OWNER, {"id": "web1", "name": "Living Room", "kind": "web", "queue": QUEUE,
                     "state": {"track": {"ratingKey": "1"}, "playing": True}})

# ---- Bring Here (or Play on…'s move) by the host: the party goes with the music, so adds and
# take-backs reach the player it's on now. Only to a player of theirs that's open.
st, d = post(OWNER, "/api/party/start", {"device": "web1", "who": "server", "title": "Moving"})
MV = d["code"]
post(BOB, "/api/party/join", {"code": MV})
remote.state(OWNER, {"id": "tv1", "name": "The TV", "kind": "tv", "state": {}})
st, d = post(BOB, "/api/party/device", {"device": "tv1"})
check("someone who isn't hosting can't move a party", st == 404 and parties.host_of(MV)[1] == "web1", (st, d))
st, d = post(OWNER, "/api/party/device", {"device": "nowhere"})
check("nor to a player that isn't there", st == 404 and parties.host_of(MV)[1] == "web1", (st, d))
st, d = post(OWNER, "/api/party/device", {"device": "tv1"})
check("the host's party follows their music to another player", st == 200 and parties.host_of(MV)[1] == "tv1"
      and d.get("deviceId") == "tv1" and d["player"]["name"] == "The TV", (st, d.get("deviceId")))
post(BOB, "/api/party/add", {"code": MV, "tracks": [{"ratingKey": "2"}]})
check("and what's added goes there now", SENT[-1][1]["to"] == "tv1", SENT[-1])
st, d = get(BOB, "/api/party/view", {"code": [MV]})
check("everyone sees it on that player", d["player"]["name"] == "The TV" and d["device"] == "The TV", d["device"])
post(OWNER, "/api/party/end", {"code": MV})

# ---- the host changes the party while it's on (Party Settings): name, who can join, who can add,
# who can play next, and whether guests may search Tidal
GRANTS[OWNER] = {"tidal.play"}
st, d = post(OWNER, "/api/party/start", {"device": "web1", "who": "link", "title": "No Tidal", "guestTidal": True})
check("a host who can't search Tidal can't start a party lending it to guests", st == 403
      and "can't let guests" in d and not parties.of_host(OWNER), d)
st, d = post(OWNER, "/api/party/start", {"device": "web1", "who": "link", "title": "No Tidal"})
st, d = post(OWNER, "/api/party/settings", {"code": d["code"], "guestTidal": True})
check("nor switch it on while it's on", st == 403 and parties.guest_tidal(parties.of_host(OWNER)["code"]) is False, d)
st, d = post(OWNER, "/api/party/settings", {"code": parties.of_host(OWNER)["code"], "guestTidal": False})
check("switching it off is always fine", st == 200 and d["guestTidal"] is False, d)
post(OWNER, "/api/party/end", {"code": parties.of_host(OWNER)["code"]})
GRANTS[OWNER] = {"tidal.play", "tidal.search"}
st, d = post(OWNER, "/api/party/start", {"device": "web1", "who": "link", "title": "Settings"})
SP = d["code"]
check("a party starts with everyone adding, and no Tidal for guests", d["adders"] == "all" and d["mayAdd"] is True
      and d["guestTidal"] is False, (d["adders"], d["guestTidal"]))
post(BOB, "/api/party/join", {"code": SP})
c = Call(None, None, "POST", {"code": SP, "name": "Pat"})
c.run("/api/party/join")
G2 = parties.guest((c.h.heads or {}).get("Set-Cookie", "").split("=", 1)[1].split(";")[0])
st, d = get(None, "/api/party/search", {"code": [SP], "q": ["song"]}, guest=G2)
check("a guest gets no Tidal results to begin with", st == 200 and d["tidal"] == [], d)
st, d = post(None, "/api/party/add", {"code": SP, "tracks": [{"ratingKey": "tidal-777", "title": "Tidal Song"}]}, guest=G2)
check("nor can they add a song from Tidal", st == 403, d)
st, d = post(BOB, "/api/party/settings", {"code": SP, "title": "Mine Now"})
check("only the host changes the party", st == 403 and parties._parties[SP]["title"] == "Settings", d)
st, d = post(None, "/api/party/settings", {"code": SP, "guestTidal": True}, guest=G2)
check("a guest can't reach the settings at all", st == 403 and parties.guest_tidal(SP) is False, d)
st, d = post(OWNER, "/api/party/settings", {"code": SP, "title": "  Late  Show ", "next": "all", "guestTidal": True})
check("the host renames it, opens Play Next and lets guests search Tidal", st == 200 and d["title"] == "Late Show"
      and d["next"] == "all" and d["guestTidal"] is True and d["who"] == "link" and d["adders"] == "all", d)
st, d = get(None, "/api/party/view", {"code": [SP]}, guest=G2)
check("which everyone sees at once", d["title"] == "Late Show" and d["mayNext"] is True and d["mayTidal"] is True, d)
st, d = get(None, "/api/party/search", {"code": [SP], "q": ["song"]}, guest=G2)
check("now a guest's search has Tidal in it", st == 200 and [t["tidal"] for t in d["tidal"]] == ["777"], d)
st, d = post(None, "/api/party/add", {"code": SP, "tracks": [{"ratingKey": "tidal-777", "title": "Tidal Song",
                                                             "artist": "T", "duration": 240000}]}, guest=G2)
check("and they can add one, to the host's player", st == 200 and SENT[-1][1]["arg"]["tracks"][0]["tidal"] == "777", d)
GRANTS[OWNER] = {"tidal.play"}
st, d = get(None, "/api/party/search", {"code": [SP], "q": ["song"]}, guest=G2)
check("the host's Tidal taken away mid-party: the guests' goes with it", st == 200 and d["tidal"] == [], d)
check("adding from it too", post(None, "/api/party/add", {"code": SP, "tracks": [{"ratingKey": "tidal-778"}]}, guest=G2)[0] == 403)
GRANTS[OWNER] = {"tidal.play", "tidal.search"}
st, d = get(BOB, "/api/party/view", {"code": [SP]})
check("someone signed in still goes by their own Tidal permission", d["mayTidal"] is False, d["mayTidal"])
# adding kept to the host, for now
st, d = post(OWNER, "/api/party/settings", {"code": SP, "adders": "host"})
check("the host can keep adding to themself", st == 200 and d["adders"] == "host" and d["mayAdd"] is True, d)
st, d = post(BOB, "/api/party/add", {"code": SP, "tracks": [{"ratingKey": "2"}]})
check("then nobody else can add", st == 403 and "Only the person hosting" in d, d)
st, d = get(BOB, "/api/party/view", {"code": [SP]})
check("which their view says", d["mayAdd"] is False, d["mayAdd"])
check("the host still can", post(OWNER, "/api/party/add", {"code": SP, "tracks": [{"ratingKey": "2"}]})[0] == 200)
st, d = post(OWNER, "/api/party/settings", {"code": SP, "adders": "nobody"})
check("a setting has to be one of its choices", st == 400 and parties._parties[SP]["adders"] == "host", d)
# closing it to guests takes them out
st, d = post(OWNER, "/api/party/settings", {"code": SP, "who": "server", "adders": "all"})
check("closing it to guests takes them out", st == 200 and d["who"] == "server" and d["guestsOut"] == 1
      and all(not x["guest"] for x in d["people"]), (d.get("guestsOut"), d.get("people")))
check("and their party sign-in stops working", parties.guest(G2 and "spg_x") is None
      and get(None, "/api/party/view", {"code": [SP]}, guest=G2)[0] == 403)
post(OWNER, "/api/party/end", {"code": SP})
GRANTS.pop(OWNER, None)

# ---- the guard in front of the party's endpoints lets someone signed in reach every one the app
# itself sends (it has its own list: a new endpoint missing from it is a 404 in the app, not here)
class _SignedIn:
    user = staticmethod(lambda token: OWNER)
    touch = staticmethod(lambda *a, **k: None)
    refresh = staticmethod(lambda token: False)
_auth, _lan = app.auth, app.LAN
app.auth, app.LAN = _SignedIn, True
stuck = []
for method, path in [("POST", "/api/party/start"), ("POST", "/api/party/end"), ("POST", "/api/party/device"),
                     ("POST", "/api/party/save"), ("POST", "/api/party/settings"), ("POST", "/api/party/kick"), ("GET", "/api/party/list"),
                     ("POST", "/api/party/join"), ("POST", "/api/party/add"), ("POST", "/api/party/remove"),
                     ("POST", "/api/party/leave"), ("GET", "/api/party/view"), ("GET", "/api/party/poll"),
                     ("GET", "/api/party/search"), ("GET", "/api/party/cover")]:
    h = app.Handler.__new__(app.Handler)
    h.command, h.headers, h.guest, h.uid = method, {}, None, None
    h._token, h._via_proxy, h._cookie = (lambda name=None: "t"), (lambda: False), (lambda *a, **k: "")
    try:
        h._party_guard(path)
    except app.ApiError as e:
        stuck.append((path, e.status))
app.auth, app.LAN = _auth, _lan
check("someone signed in gets past the guard to every party endpoint the app uses", stuck == [], stuck)

# ---- a song goes in once: not while it's playing, still to come, or on its way to the player
app._party_queued = _queued
remote.state(OWNER, {"id": "web1", "name": "Living Room", "kind": "web", "state": {"track": {"ratingKey": "2"}, "playing": True},
                     "queue": {"tracks": [dict(LIB["1"]), dict(LIB["2"]), dict(LIB["3"])], "index": 1, "from": "Once"}})
st, d = post(OWNER, "/api/party/start", {"device": "web1", "who": "link", "title": "Once", "next": "all"})
ON = d["code"]
post(BOB, "/api/party/join", {"code": ON})
# (the player picking up what was sent: its next poll says how far it has got)
took_all = lambda: remote.people[OWNER]["web1"].__setitem__("acked", remote.people[OWNER]["web1"]["cseq"])  # noqa: E731
took_all()                                   # (what the earlier checks sent it: picked up)
SENT.clear()
st, d = post(BOB, "/api/party/add", {"code": ON, "tracks": [{"ratingKey": "3"}]})
check("a song still to come can't be added again", st == 409 and "“Three” is already in the party's queue" in d
      and not SENT, d)
st, d = post(BOB, "/api/party/add", {"code": ON, "tracks": [{"ratingKey": "2"}], "next": True})
check("nor the one playing (Play Next neither)", st == 409 and not SENT, d)
st, d = post(BOB, "/api/party/add", {"code": ON, "tracks": [{"ratingKey": "1"}, {"ratingKey": "1"}]})
check("one that has played can be, once", st == 200 and d["added"] == 1 and d["skipped"] == ["One"]
      and [t["ratingKey"] for t in SENT[-1][1]["arg"]["tracks"]] == ["1"], d.get("skipped") if st == 200 else d)
st, d = post(OWNER, "/api/party/add", {"code": ON, "tracks": [{"ratingKey": "1"}]})
check("and then not again while it's on its way (the host neither)", st == 409 and len(SENT) == 1, d)
GRANTS[OWNER] = {"tidal.play", "tidal.search"}
st, d = post(OWNER, "/api/party/add", {"code": ON, "tracks": [{"ratingKey": "3"}, {"ratingKey": "tidal-777", "title": "T"}]})
check("some new and some there: the new ones go, the rest are said", st == 200 and d["skipped"] == ["Three"]
      and [t["ratingKey"] for t in SENT[-1][1]["arg"]["tracks"]] == ["tidal-777"], d)
GRANTS.pop(OWNER, None)
for a in parties._parties[ON]["adds"]:
    a["at"] -= 60                            # (long enough ago that the player's queue would show it...)
st, d = post(BOB, "/api/party/add", {"code": ON, "tracks": [{"ratingKey": "1"}]})
check("one the player hasn't picked up yet is still on its way", st == 409, d)
took_all()
st, d = post(BOB, "/api/party/add", {"code": ON, "tracks": [{"ratingKey": "1"}]})
check("picked up, and not in what's to come (played, or taken out): it can go again", st == 200 and d["added"] == 1, d)
st, d = post(BOB, "/api/party/add", {"code": ON, "tracks": [{"ratingKey": "1"}]})
check("but not straight after (the player may not have said its queue yet)", st == 409, d)
took_all()
for a in parties._parties[ON]["adds"]:
    a["at"] -= 60
parties.hold(ON, [{"ratingKey": "1", "title": "One"}])
st, d = post(BOB, "/api/party/add", {"code": ON, "tracks": [{"ratingKey": "1"}]})
check("nor one held for a player that was away", st == 409, d)
parties.take_held(ON)

# ---- the host takes someone out of the party
c = Call(None, None, "POST", {"code": ON, "name": "Kim"})
c.run("/api/party/join")
KTOK = (c.h.heads or {}).get("Set-Cookie", "").split("=", 1)[1].split(";")[0]
GK = parties.guest(KTOK)
st, d = get(BOB, "/api/party/view", {"code": [ON]})
check("only the host's page knows who's who", all("mid" not in x for x in d["people"]), d["people"])
st, d = get(OWNER, "/api/party/view", {"code": [ON]})
check("the host's does", sorted(x["mid"] for x in d["people"]) == sorted([OWNER, BOB, GK[1]]), d["people"])
st, d = post(BOB, "/api/party/kick", {"code": ON, "member": GK[1]})
check("only the host takes people out", st == 403 and parties.guest(KTOK) == GK, d)
st, d = post(OWNER, "/api/party/kick", {"code": ON, "member": OWNER})
check("not themself (they end it instead)", st == 400, d)
st, d = post(OWNER, "/api/party/kick", {"code": ON, "member": BOB})
check("the host takes Bob out", st == 200 and d["out"] == "Bob" and all(x.get("mid") != BOB for x in d["people"]), d)
st, d = get(BOB, "/api/party/view", {"code": [ON]})
check("and his page hears so", st == 403 and "took you out" in d, d)
st, d = post(BOB, "/api/party/join", {"code": ON})
check("he can't come back in", st == 403 and "took you out" in d, d)
st, d = post(BOB, "/api/party/add", {"code": ON, "tracks": [{"ratingKey": "2"}]})
check("nor add to it", st == 403, d)
st, d = post(OWNER, "/api/party/kick", {"code": ON, "member": GK[1]})
check("a guest taken out", st == 200 and d["out"] == "Kim", d)
check("their party sign-in stops working", parties.guest(KTOK) is None
      and get(None, "/api/party/view", {"code": [ON]}, guest=GK)[0] == 403)
st, d = post(OWNER, "/api/party/kick", {"code": ON, "member": GK[1]})
check("someone not in it any more: said so", st == 404, d)
post(OWNER, "/api/party/end", {"code": ON})

# ---- people's pictures: by a key the party gives out, fetched here from plex.tv (stand-ins)
FACE_URLS = {OWNER: "https://plex.tv/users/aaa/avatar?c=1", ALICE: "https://plex.tv/users/bbb/avatar?c=2",
             BOB: "http://evil.example.com/me.png"}
FETCHED = []
app._face_url = lambda uid: FACE_URLS.get(uid)
app._face_fetch = lambda url: FETCHED.append(url) or (b"PIC:" + url.encode(), "image/png")
app._faces.clear()
remote.state(OWNER, {"id": "web1", "name": "Living Room", "kind": "web", "state": {"track": {"ratingKey": "2"}, "playing": True},
                     "queue": {"tracks": [dict(LIB["2"])], "index": 0, "from": "Faces"}})
st, d = post(OWNER, "/api/party/start", {"device": "web1", "who": "link", "title": "Faces"})
FC = d["code"]
post(ALICE, "/api/party/join", {"code": FC})
post(BOB, "/api/party/join", {"code": FC})
c = Call(None, None, "POST", {"code": FC, "name": "Lee"})
c.run("/api/party/join")
GF = parties.guest((c.h.heads or {}).get("Set-Cookie", "").split("=", 1)[1].split(";")[0])
st, d = get(None, "/api/party/view", {"code": [FC]}, guest=GF)
pics = {x["name"]: x.get("pic") for x in d["people"]}
check("people with an account have a picture key, a guest none", st == 200 and pics["Sam"] and pics["Alice"]
      and pics["Bob"] and pics["Lee"] is None, pics)
check("and a key says nothing of who they are", not any(u in str(d["people"]) for u in (OWNER, ALICE, BOB, "plex.tv")),
      d["people"])
st, img = get(None, "/api/party/face", {"code": [FC], "k": [pics["Alice"]]}, guest=GF)
check("a guest gets someone's picture through the server", st == 200 and img == b"PIC:" + FACE_URLS[ALICE].encode(), img)
get(None, "/api/party/face", {"code": [FC], "k": [pics["Alice"]]}, guest=GF)
check("fetched once, then kept", FETCHED.count(FACE_URLS[ALICE]) == 1, FETCHED)
st, img = get(None, "/api/party/face", {"code": [FC], "k": [pics["Bob"]]}, guest=GF)
check("only ever from plex.tv (anywhere else: no picture, and nothing fetched)", st == 404
      and FACE_URLS[BOB] not in FETCHED, img)
st, img = get(None, "/api/party/face", {"code": [FC], "k": ["0123456789abcdef"]}, guest=GF)
check("a made-up key: no picture", st == 404, img)
st, img = get(CAROL, "/api/party/face", {"code": [FC], "k": [pics["Alice"]]})
check("someone not in the party can't ask", st == 403, img)
post(ALICE, "/api/party/add", {"code": FC, "tracks": [{"ratingKey": "3"}]})
remote.state(OWNER, {"id": "web1", "name": "Living Room", "kind": "web", "state": {"track": {"ratingKey": "2"}, "playing": True},
                     "queue": {"tracks": [dict(LIB["2"]), dict(LIB["3"])], "index": 0, "from": "Faces"}})
st, d = get(None, "/api/party/view", {"code": [FC]}, guest=GF)
three = next(t for t in d["queue"]["tracks"] if t["ratingKey"] == "3")
check("who added a song has their picture too", three["by"] == "Alice" and three["byPic"] == pics["Alice"], three)
post(ALICE, "/api/party/leave", {"code": FC})
st, img = get(None, "/api/party/face", {"code": [FC], "k": [pics["Alice"]]}, guest=GF)
check("still there for their song once they've left", st == 200, img)
post(OWNER, "/api/party/end", {"code": FC})
st, d = post(OWNER, "/api/party/start", {"device": "web1", "who": "link", "title": "Faces 2"})
st, d2 = get(OWNER, "/api/party/view", {"code": [d["code"]]})
check("the same person's key is another in another party", d2["people"][0]["pic"] != pics["Sam"], d2["people"])
st, img = get(OWNER, "/api/party/face", {"code": [d["code"]], "k": [pics["Sam"]]})
check("and the old one doesn't work in it", st == 404, img)
post(OWNER, "/api/party/end", {"code": d["code"]})

print(f"\n{'all party checks passed' if not fails else str(fails) + ' FAILED'}")
sys.exit(1 if fails else 0)
