"""Offline: the Low items of the 27 Nov 2026 audit fixed in the server (L5-L13, and the server parts of L24, L29).
A temp data folder (tests/_isolate.py), a stand-in for Plex, nothing real read or written.

  L5   party guests: how many from one address, how many guests in all, songs a go, adds and searches limited
  L6   non-owners don't see the server's folders (backups, snapshots) or ffmpeg's words; Import still takes theirs
  L7   /api/session: the Plex server's id only for someone signed in, Plex's own error words only for the owner
  L8   a big body isn't read when no one is signed in
  L10  settings, sessions, follows, books, Server Updates' prefs: saved with fsync and a .prev, damaged ones recovered
  L11  a release's files only from https (but a feed of this server's own), notes as text and signed, beta as signed
  L12  only the address changed: the saved key isn't sent there unless the owner says; plain http outside warned
  L13  Audiobookshelf's and the Libation helper's addresses not in non-owners' errors
  L24  turned-away POSTs (401, 404) logged a few a minute, not without end
  L29  visualiser sound: a few ffmpegs at once at most

    python tests\\run_all.py lowfixes
"""
import base64
import glob
import http.client
import io
import json
import os
import shutil
import sys
import tempfile
import threading
import time

HERE = os.path.dirname(os.path.abspath(__file__))
sys.path[:0] = [HERE, os.path.dirname(HERE)]
import _isolate  # noqa: E402  (before app: a temp data folder, no real Plex)
os.environ["PPE_PORT"] = str(_isolate.free_port())
os.environ["STORMAMP_UPDATE_FIRST_WAIT"] = "100000"      # (Server Updates' background loop never runs here)
sys.stdout.reconfigure(encoding="utf-8", errors="replace")
import app  # noqa: E402
import audible  # noqa: E402
import audiobooks  # noqa: E402
import auth as auth_mod  # noqa: E402
import dpapi  # noqa: E402
import follows  # noqa: E402
import jsonstore  # noqa: E402
import party as party_mod  # noqa: E402
import updates  # noqa: E402
from auth import OWNER  # noqa: E402

fails = 0


def check(name, cond, extra=""):
    global fails
    fails += 0 if cond else 1
    print(f"{'PASS' if cond else 'FAIL'}  {name} {extra if not cond else ''}")


tmp = tempfile.mkdtemp(prefix="stormamp-lowfixes-")


def spoil(path):
    with open(path, "w", encoding="utf-8") as f:
        f.write('{"cut short')


# ---------------------------------------------------------------- L10: the state files
sp = os.path.join(tmp, "settings.json")
a = auth_mod.Auth(sp)
a.save_setting("one", 1)
a.save_setting("two", 2)
check("L10 settings: written as before (indent 1)", open(sp, encoding="utf-8").read() == json.dumps({"one": 1, "two": 2}, indent=1))
check("L10 ...with the copy before kept (.prev)", json.load(open(sp + ".prev")) == {"one": 1})
spoil(sp)
b = auth_mod.Auth(sp)
check("L10 a damaged settings.json: the copy before is used", b.settings == {"one": 1}, b.settings)
check("L10 ...and the damaged one kept aside", bool(glob.glob(sp + ".damaged-*")))
# (review 2026-11-27: the copy before goes back as the file, or the start after that would begin empty)
check("L10 ...and the start after that still has it (the copy before was put back as the file)",
      auth_mod.Auth(sp).settings == {"one": 1} and os.path.exists(sp))
os.remove(sp + ".prev")
spoil(sp)
try:
    auth_mod.Auth(sp)
    stopped = False
except SystemExit as e:
    stopped = "damaged" in str(e)
check("L10 damaged with no copy before: stops, saying so (never started over it)", stopped)
os.remove(sp)
c = auth_mod.Auth(sp)
check("L10 moved away on purpose (no file): started without it, not brought back from .prev", c.settings == {})

tok = c.new_session("plex:5")
c.new_session("plex:6")
c.end_user("plex:5")
check("L10 a session ended: the copy before goes too (a damaged file can't bring it back)",
      not os.path.exists(c.sessions_path + ".prev") and c.user(tok) is None)
key = c.new_api_key("plex:6", "test", "read")
c.new_api_key("plex:6", "again", "read")
kid = [k for k in c.api_keys_of("plex:6") if k["name"] == "test"][0]["id"]
c.revoke_api_key("plex:6", kid)
check("L10 ...an API key revoked, the same", not os.path.exists(c.keys_path + ".prev") and c.api_key(key) is None)

fp = os.path.join(tmp, "follows.json")
follows._write(fp, {"people": {"u": {"artists": {"1": {"name": "A"}}}}, "known": {}})
follows._write(fp, {"people": {}, "known": {}})
spoil(fp)
check("L10 follows.json damaged: the copy before", follows._read(fp).get("people", {}).get("u") is not None)
bp = os.path.join(tmp, "books.json")
audiobooks._write(bp, {"u": {"user": "pat"}})
audiobooks._write(bp, {"u": {"user": "pat"}, "v": {"user": "sam"}})
spoil(bp)
check("L10 books.json damaged: the copy before", audiobooks._read(bp) == {"u": {"user": "pat"}})

# Server Updates' prefs.json
ud, uh = os.path.join(tmp, "upd-data"), os.path.join(tmp, "upd-app")
os.makedirs(uh)
mk = lambda: updates.Updates(ud, uh, "1.0.0", lambda: [], lambda: 0.0, lambda: True)   # noqa: E731
u = mk()
pp =os.path.join(ud, "updates", "prefs.json")
u.prefs["mode"] = "tell"
u._save()
u.prefs["mode"] = "off"
u._save()
check("L10 prefs.json kept with its copy before", json.load(open(pp + ".prev"))["mode"] == "tell")
spoil(pp)
check("L10 prefs.json damaged: the copy before, not the defaults", mk().prefs["mode"] == "tell")
os.remove(pp + ".prev")
spoil(pp)
lost = mk()
check("L10 ...none either: said in Settings (not quietly the defaults)", "damaged" in lost.error, lost.error)
check("L10 ...and the damaged one kept beside it", bool(glob.glob(pp + ".damaged-*")))

# ---------------------------------------------------------------- L11: what the release list says
u = mk()
real_feed = u.feed
u.feed = updates.FEED            # (the project's own releases)
check("L11 a release's file: https taken", u._url_ok("https://github.com/x/y.exe"))
check("L11 ...plain http, file: and ftp: not", not any(u._url_ok(x) for x in ("http://github.com/x.exe", "file:///C:/x.exe",
                                                                          "ftp://x/y.exe", "", None)))
u.feed = "http://127.0.0.1:1/releases"   # (a feed of this server's own: a test's, dev-release.ps1's file: one)
check("L11 a feed of this server's own may use its own kind of address", u._url_ok("http://127.0.0.1:1/d/x.exe")
      and not u._url_ok("file:///C:/x.exe"))
check("L11 notes as plain text", updates._plain("a\x00b\x1b[31m\nc\td") == "ab[31m\nc\td" and updates._plain(5) == "")

KEY = None
try:
    from cryptography.hazmat.primitives.asymmetric.ed25519 import Ed25519PrivateKey
    from cryptography.hazmat.primitives import serialization
    KEY = Ed25519PrivateKey.generate()
    updates.PUBLIC_KEY = base64.b64encode(KEY.public_key().public_bytes(serialization.Encoding.Raw,
                                                                         serialization.PublicFormat.Raw)).decode()
except ImportError:
    print("(no cryptography: the signed-list checks are left out)")
if KEY:
    def offer(m, prerelease=False, url="https://example.test/d/x.exe", body="unsigned words"):
        man = json.dumps({"version": "2.0.0", "installer": "x.exe", "size": 10, "sha256": "a" * 64, **m}).encode()
        files = {"https://example.test/m": man, "https://example.test/s": base64.b64encode(KEY.sign(man))}
        u2 = mk()
        u2.feed, u2.available = updates.FEED, None     # (not the one the last of these left in state.json)
        u2._get = lambda link, limit, accept=None: files[link]
        u2.download = lambda: None
        rel = {"tag_name": "v2.0.0", "prerelease": prerelease, "body": body, "assets": [
            {"name": "x.exe", "size": 10, "browser_download_url": url},
            {"name": updates.MANIFEST, "browser_download_url": "https://example.test/m"},
            {"name": updates.SIGNATURE, "browser_download_url": "https://example.test/s"}]}
        try:
            return u2._offer((2, 0, 0), rel), u2.available
        except updates.UpdateError as e:
            return str(e), None
    took, av = offer({"notes": "New\x07 things"})
    check("L11 a signed release offered, its notes the signed list's, as text", took is True and av["notes"] == "New things", av)
    took, av = offer({"notes": ""}, body="<script>words from the unsigned list</script>")
    check("L11 ...the release list's own text never used for the notes", took is True and av["notes"] == "", av)
    took, av = offer({}, url="http://example.test/d/x.exe")
    check("L11 an installer at a plain http address: not taken", isinstance(took, str) and "https" in took, took)
    took, av = offer({"beta": True})
    check("L11 signed as a beta: not offered on Stable, whatever the release list says", took is False and av is None, (took, av))
    took, av = offer({"beta": False}, prerelease=True)
    check("L11 ...signed as not one: its beta mark is the signed list's", took is True and av["beta"] is False, av)
    u3 = mk()
    u3.feed = updates.FEED
    u3.available = {"version": "2.0.0", "size": 1, "sha256": "a" * 64, "url": "file:///C:/Windows/notepad.exe"}
    try:
        u3.download()
        refused = False
    except updates.UpdateError as e:
        refused = "https" in str(e)
    check("L11 one kept from before at a non-https address isn't fetched", refused)

# ---------------------------------------------------------------- L5: party guests (party.py)
ps = party_mod.Parties()
pt = ps.start(OWNER, "Owner", "tv-1", "TV", "Friday", "link")
got = []
for i in range(party_mod.GUESTS_PER_IP + 1):
    try:
        ps.join(pt["code"], None, f"G{i}", ip="198.51.100.7")
        got.append("in")
    except party_mod.PartyError as e:
        got.append(e.status)
check(f"L5 {party_mod.GUESTS_PER_IP} guests from one address, then no more", got == ["in"] * party_mod.GUESTS_PER_IP + [429], got)
ps.join(pt["code"], None, "Other", ip="198.51.100.8")
check("L5 ...another address still can", True)
for i in range(party_mod.MAX_GUEST_MEMBERS):
    try:
        ps.join(pt["code"], None, f"H{i}", ip=f"203.0.113.{i}")
    except party_mod.PartyError:
        break
guests = sum(1 for m in ps._parties[pt["code"]]["members"].values() if m["guest"])
check(f"L5 at most {party_mod.MAX_GUEST_MEMBERS} guests: places kept for people with an account",
      guests == party_mod.MAX_GUEST_MEMBERS, guests)
_, mid, _ = ps.join(pt["code"], "plex:9", "Sam")
check("L5 ...who can still join", mid == "plex:9")
view = ps.snapshot(pt["code"], OWNER)
check("L5 a guest's address is never shown", "198.51.100" not in json.dumps(view))


# ---------------------------------------------------------------- the server
class FakePlex:
    _token = "x"
    machine_id = "fake-machine-id"
    url = "http://127.0.0.1:9"

    def as_user(self, token):
        return self

    def music_sections(self):
        return [{"key": "1", "title": "Music"}]

    def playlists(self):
        return []

    away = None         # (set False: Plex was never reached, as plex.py marks one it couldn't connect to, `unsure`)

    def __getattr__(self, name):
        def no(*a, **k):
            e = app.PlexError(f"GET /library/{name} -> [WinError 10061] at 10.0.0.42:32400")
            if FakePlex.away is not None:
                e.unsure = FakePlex.away
            raise e
        return no


app.plexauth._call = lambda *a, **k: (_ for _ in ()).throw(RuntimeError("no plex.tv here"))
app.LAN = True
app.plex = FakePlex()
app._load_library = lambda force=False: None
FRIEND = "plex:77"
app.users.save(FRIEND, "Test Friend", None, "friend-token")
app._checked[FRIEND] = time.time() + 10 ** 6
srv = _isolate.serve(app)
PORT = app.PORT
friend, owner = app.auth.new_session(FRIEND), app.auth.new_session(OWNER)


def call(method, path, cookie=None, body=None, raw=None, party=None):
    h = {"Content-Type": "application/json", "X-PPE": "1"}
    ck = ([f"{auth_mod.COOKIE}={cookie}"] if cookie else []) + ([f"{app.PARTY_COOKIE}={party}"] if party else [])
    if ck:
        h["Cookie"] = "; ".join(ck)
    data = raw if raw is not None else (json.dumps(body if body is not None else {}).encode() if method == "POST" else None)
    c = http.client.HTTPConnection("127.0.0.1", PORT, timeout=30)
    try:
        c.request(method, path, body=data, headers=h)
        r = c.getresponse()
        out = r.read()
    finally:
        c.close()
    try:
        got = json.loads(out)
    except ValueError:
        got = {}
    return r.status, got if isinstance(got, (dict, list)) else {}


# L7: /api/session
st, d = call("GET", "/api/session")
check("L7 not signed in: no Plex server id", st == 200 and d["plex"]["id"] is None, d.get("plex"))
st, d = call("GET", "/api/session", cookie=friend)
check("L7 ...signed in: it's there", d["plex"]["id"] == "fake-machine-id", d.get("plex"))
app.auth.save_setting("plexServer", {"name": "Test Plex", "url": "http://127.0.0.1:9", "machineId": "fake-machine-id"})
kept_plex, app.plex = app.plex, None
app._plex_state["error"] = "[WinError 10061] at 10.0.0.42:32400"
st, d = call("GET", "/api/session")
check("L7 Plex not reachable, not signed in: told plainly, not Plex's words",
      d["plex"]["error"] and "10.0.0.42" not in d["plex"]["error"], d.get("plex"))
st, d = call("GET", "/api/session", cookie=friend)
check("L7 ...nor someone else signed in", "10.0.0.42" not in str(d["plex"]["error"]), d.get("plex"))
st, d = call("GET", "/api/session", cookie=owner)
check("L7 ...the owner gets them", "10.0.0.42" in str(d["plex"]["error"]), d.get("plex"))
app.plex = kept_plex
app._plex_state["error"] = None
app.auth.save_setting("plexServer", None)

# L6 / L7: Plex's own words in an error
st, d = call("GET", "/api/playlists/123", cookie=friend)
check("L6 a Plex error for someone else: no request or address in it", st == 502 and "10.0.0.42" not in str(d.get("error"))
      and "/library/" not in str(d.get("error")), (st, d))
st, d = call("GET", "/api/playlists/123", cookie=owner)
check("L6 ...the owner sees it", st == 502 and "10.0.0.42" in str(d.get("error")), (st, d))
# (second review, 27 Nov) Plex never reached at all - off, not started - is "not just now", 503: what a device's
# offline changes wait out, however long. One that may have been carried out (unsure) stays a 502.
FakePlex.away = False
st, d = call("GET", "/api/playlists/123", cookie=friend)
check("Plex never reached, for someone else: 503, and still none of Plex's words", st == 503 and "10.0.0.42" not in str(d.get("error")), (st, d))
st, d = call("GET", "/api/playlists/123", cookie=owner)
check("...the owner: 503, with them", st == 503 and "10.0.0.42" in str(d.get("error")), (st, d))
FakePlex.away = True
st, d = call("GET", "/api/playlists/123", cookie=owner)
check("...reached but the answer lost (it may have been done): 502 as before", st == 502, (st, d))
FakePlex.away = None

# L6: snapshots' paths
mine = app.snapshot_dir(FRIEND)
os.makedirs(mine, exist_ok=True)
with open(os.path.join(mine, "Road Trip 2026-11-27 10-00-00.csv"), "w", encoding="utf-8") as f:
    f.write("Title,Artist\nA,B\n")
st, d = call("GET", "/api/backups", cookie=friend)
paths = [s["path"] for g in (d if isinstance(d, list) else []) for p in g["playlists"] for s in p["snapshots"]]
check("L6 /api/backups: a non-owner's snapshot without the server's folders", paths and all(not os.path.isabs(p) and app.DATA not in p
                                                                                           for p in paths), paths)
check("L6 ...the owner's in full", all(os.path.isabs(s["path"]) for g in app.backup_sources(OWNER)
                                       for p in g["playlists"] for s in p["snapshots"]))
st, d = call("POST", "/api/import", cookie=friend, body={"path": paths[0] if paths else "x"})
check("L6 Import takes the path as they were shown it (past the file check: the library isn't loaded here)",
      st == 503 and "Library" in str(d.get("error")), (st, d))
st, d = call("POST", "/api/import", cookie=friend, body={"path": "..\\..\\settings.json"})
check("L6 ...and nothing outside their folder", st == 403, (st, d))
check("L6 a snapshot from a shared playlist (its owner's folder): just its name",
      app.shown_path(os.path.join(app.snapshots_root(), "x.csv"), FRIEND) == "x.csv")

# L8: big bodies before sign-in
st, d = call("POST", "/api/profiles/switch", raw=json.dumps({"slot": "a" * (app.OPEN_BODY + 10)}).encode())
check("L8 no one signed in: a big body isn't taken", st == 413, (st, d))
st, d = call("POST", "/api/party/join", raw=json.dumps({"code": "a" * (app.OPEN_BODY + 10)}).encode())
check("L8 ...a party join's either", st == 413, (st, d))
st, d = call("POST", "/api/diag", cookie=friend, raw=json.dumps({"lines": ["x" * 200] * 400}).encode())
check("L8 someone signed in still can send more", st != 413, (st, d))

# L24: turned-away POSTs in the log
buf, kept_err = io.StringIO(), sys.stderr
for s in app._notfound_log.values():
    s.update(at=0.0, n=0, skipped=0)
sys.stderr = buf
try:
    for _ in range(12):
        call("POST", "/api/tv/diag", body={"event": "x"})
    for _ in range(12):
        call("POST", "/api/tv/diag", cookie=friend, body={"event": "x"})
finally:
    sys.stderr = kept_err
lines = [x for x in buf.getvalue().splitlines() if "/api/tv/diag" in x]
check(f"L24 /api/tv/diag 24 times (12 not signed in, 12 signed in): {app.NOTFOUND_LINES} of each kind logged a minute",
      len(lines) == 2 * app.NOTFOUND_LINES, len(lines))

# L5: guests through the server
app.remote.state(OWNER, {"id": "tv-1", "name": "Lounge TV", "kind": "tv", "state": {"playing": True}})
lp = app.parties.start(OWNER, "Owner", "tv-1", "Lounge TV", "Friday", "link")
_, gmid, gtok = app.parties.join(lp["code"], None, "Pat", ip="198.51.100.9")
st, d = call("POST", "/api/party/add", party=gtok, body={"code": lp["code"], "tracks": [{"ratingKey": str(i)} for i in range(1, 8)]})
check(f"L5 a guest adds {party_mod.GUEST_ADD_MAX} songs a go at most", st == 400 and str(party_mod.GUEST_ADD_MAX) in str(d.get("error")), (st, d))
app._party_guest_adds[f"{lp['code']}|{gmid}"] = [time.time()] * app.PARTY_GUEST_ADDS[0]
st, d = call("POST", "/api/party/add", party=gtok, body={"code": lp["code"], "tracks": [{"ratingKey": "1"}]})
check("L5 ...and so many in ten minutes", st == 429, (st, d))
app._party_guest_finds[f"{lp['code']}|{gmid}"] = [time.time()] * app.PARTY_GUEST_FINDS[0]
st, d = call("GET", f"/api/party/search?code={lp['code']}&q=abc", party=gtok)
check("L5 a guest's searches limited", st == 429, (st, d))
app._party_guest_finds.clear()
st, d = call("GET", f"/api/party/search?code={lp['code']}&q=abc", party=gtok)
check("L5 ...a guest can still search", st != 429 and st != 403, (st, d))
app._party_guest_joins.clear()
got = []
for _ in range(app.PARTY_GUEST_JOINS[0] + 1):
    app._party_asks.clear()        # (the wrong-code limit, 20 a minute, comes first otherwise: not what's checked here)
    got.append(call("POST", "/api/party/join", body={"code": "ZZZZZZ", "name": "x"})[0])
check("L5 guest joins from one address limited", got[-1] == 429 and 429 not in got[:-1], got)

# L12: only the address changed
saved = {"url": "http://10.0.0.5:8484", "key": dpapi.protect("k" * 64)}
app.auth.save_setting("tidarr", saved)
sent = []
kw = dict(url_re=app.HOST_URL, bad_url="bad", need_key="need", key_re=r"[k0-9a-f]{64}", bad_key="badkey",
          check=lambda url, key: sent.append((url, key)), errors=RuntimeError)
try:
    app.keyed_setup("tidarr", {"url": "http://198.51.100.50:8484"}, **kw)
    refused = False
except app.ApiError as e:
    refused = e.status == 400
check("L12 a new address with no key: the saved key isn't sent there", refused and not sent, sent)
app.keyed_setup("tidarr", {"url": "http://198.51.100.50:8484", "keepKey": True}, **kw)
check("L12 ...unless the owner says so (keepKey)", sent == [("http://198.51.100.50:8484", "k" * 64)], sent)
sent.clear()
app.keyed_setup("tidarr", {"url": "http://198.51.100.50:8484"}, **kw)
check("L12 the same address: checked with the saved key as before", len(sent) == 1, sent)
check("L12 plain http outside the home network is warned about", bool(app.plain_http_warning("http://music.example.com:8484")))
check("L12 ...at home it isn't", not any(app.plain_http_warning(u) for u in (
    "http://10.0.0.5:8484", "http://192.168.1.20", "http://127.0.0.1:1", "http://nas:9310", "http://box.local",
    "http://100.101.102.103", "https://music.example.com")))
app.auth.save_setting("tidarr", None)

# L13: Audiobookshelf's and the helper's addresses
try:
    audiobooks.Books(os.path.join(tmp, "b2.json"), lambda: "http://127.0.0.1:1")._http("http://127.0.0.1:1", "GET", "/x", timeout=2)
    e13 = None
except audiobooks.BooksError as e:
    e13 = e
check("L13 Audiobookshelf not reached: the owner's words name it, everyone else's don't",
      e13 and "127.0.0.1:1" in str(e13) and e13.plain and "127.0.0.1" not in e13.plain, (str(e13), getattr(e13, "plain", None)))
try:
    audible.Helper("http://127.0.0.1:1", "k").call("GET", "/health", timeout=2)
    e13 = None
except audible.AudibleError as e:
    e13 = e
check("L13 the Libation helper not reached: the same", e13 and "127.0.0.1:1" in str(e13) and "127.0.0.1" not in e13.plain,
      (str(e13), getattr(e13, "plain", None)))
aud = audible.Audible(os.path.join(tmp, "audible.json"), lambda: {"url": "http://127.0.0.1:1", "key": "k"})
check("L13 Books › Audible: the helper's address only in the owner's view",
      "127.0.0.1" in str(aud.view(OWNER, True)["error"]) and "127.0.0.1" not in str(aud.view(FRIEND, False)["error"]))

# L29 (and L6): visualiser sound
ff = os.path.join(tmp, "song.flac")
open(ff, "wb").close()


class MediaPlex:
    def media(self, rk):
        return "flac", "flac", ff, "/part"


kept = (app.plex, app.mvmove.tool, app.map_path, app.subprocess.run, app.VIZ_FFMPEG_WAIT)
app.plex, app.mvmove.tool, app.map_path = MediaPlex(), (lambda n: "ffmpeg.exe"), (lambda p: p)
try:
    class R:
        returncode, stdout, stderr = 1, b"", f"{ff}: Invalid data found when processing input".encode()
    app.subprocess.run = lambda *a, **k: R()
    try:
        app.Handler._viz_sound(None, "1", 0, 5, 22050, False)
        e29 = None
    except app.ApiError as e:
        e29 = e
    check("L6 ffmpeg's words (the song's file on the server) only for the owner", e29 and ff in str(e29) and e29.plain
          and ff not in e29.plain, (str(e29), getattr(e29, "plain", None)))
    app.VIZ_FFMPEG_WAIT = 0.2
    took = [app._viz_ffmpeg.acquire(timeout=1) for _ in range(app.VIZ_FFMPEG)]
    try:
        app.Handler._viz_sound(None, "1", 0, 5, 22050, False)
        busy = None
    except app.ApiError as e:
        busy = e.status
    for t in took:
        if t:
            app._viz_ffmpeg.release()
    check(f"L29 {app.VIZ_FFMPEG} visualiser ffmpegs going: the next is told to ask again (503)", busy == 503, busy)
finally:
    app.plex, app.mvmove.tool, app.map_path, app.subprocess.run, app.VIZ_FFMPEG_WAIT = kept

# ---------------------------------------------------------------- the small unread body, read before answering
# (review 2026-11-27: one that says it's sending 60,000 bytes and sends none is still answered, in a few seconds)
import socket  # noqa: E402
k = socket.create_connection(("127.0.0.1", PORT), timeout=20)
t0 = time.time()
try:
    k.sendall(b"\r\n".join([b"POST /api/apply HTTP/1.0", b"Host: 127.0.0.1", b"Content-Type: application/json",
                            b"Content-Length: 60000", b"", b""]))
    try:
        first = k.recv(64)
    except OSError:
        first = b""
finally:
    k.close()
check("a POST that never sends the body it claims is still answered, within 10 s", first.startswith(b"HTTP/") and time.time() - t0 < 10,
      (first[:20], round(time.time() - t0, 1)))
st = call("POST", "/api/apply", body={})[0]
check("...and an ordinary one turned away gets its answer", st in (401, 403), st)

srv.shutdown()
shutil.rmtree(tmp, ignore_errors=True)
print(f"\n{'all good' if not fails else f'{fails} failed'}")
sys.exit(1 if fails else 0)
