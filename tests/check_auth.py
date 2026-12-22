"""Offline checks for sessions and the Host-header guard.

Uses a temporary settings file; your real settings.json is not touched.

    python tests\\check_auth.py
"""
import os
import secrets
import socket
import sys
import tempfile

sys.path.insert(0, os.path.dirname(os.path.dirname(os.path.abspath(__file__))))
sys.path.append(os.path.dirname(os.path.abspath(__file__)))
import _isolate  # noqa: E402,F401  (a temp data folder, no real Plex: tests/_isolate.py; before app)
import app  # noqa: E402
import auth as auth_mod  # noqa: E402
from auth import OWNER, Auth  # noqa: E402

fails = 0


def check(name, cond, extra=""):
    global fails
    fails += 0 if cond else 1
    print(f"{'PASS' if cond else 'FAIL'}  {name} {extra}")


with tempfile.TemporaryDirectory() as d:
    path = os.path.join(d, "settings.json")
    a = Auth(path)
    tok = a.new_session(OWNER)
    check("new session is valid, for its user", a.valid(tok) and a.user(tok) == OWNER)
    check("session survives restart", Auth(path).valid(tok))
    check("token itself not stored", tok not in open(os.path.join(d, "sessions.json"), encoding="utf-8").read())
    check("made-up token rejected", not a.valid(secrets.token_urlsafe(32)) and not a.valid(None) and not a.valid(""))

    # sessions renew with use, at most once a day
    check("fresh session isn't renewed yet", not a.refresh(tok))
    key = auth_mod._token_key(tok)
    a._sessions[key]["exp"] -= 10 * 86400  # as if last used 10 days ago
    check("used session is renewed", a.refresh(tok) and a._sessions[key]["exp"] > auth_mod.time.time() + (auth_mod.SESSION_DAYS - 1) * 86400)
    check("renewal survives restart", Auth(path)._sessions[key]["exp"] == a._sessions[key]["exp"])
    check("unknown token isn't renewed", not a.refresh(secrets.token_urlsafe(32)) and not a.refresh(None))
    a._sessions[key]["exp"] = auth_mod.time.time() - 1
    check("expired session rejected", not a.valid(tok))
    a._sessions[key]["exp"] = auth_mod.time.time() + 86400

    friend = a.new_session("plex:999")
    a.end_user("plex:999")
    check("ending a user logs them out everywhere", not a.valid(friend) and a.valid(tok))
    a.logout(tok)
    check("logout ends that session", not a.valid(tok))

    # sessions.json from before Sign in with Plex: plain expiry times, all the owner's
    import json  # noqa: E402
    old = secrets.token_urlsafe(32)
    with open(os.path.join(d, "sessions.json"), "w", encoding="utf-8") as f:
        json.dump({auth_mod._token_key(old): auth_mod.time.time() + 86400}, f)
    check("older sessions still work, as the owner", Auth(path).user(old) == OWNER)

    # sessions from when they lasted 180 days: they end 30 days after they were last used
    now, D = auth_mod.time.time(), 86400
    recent, stale, seen = (secrets.token_urlsafe(32) for _ in range(3))
    with open(os.path.join(d, "sessions.json"), "w", encoding="utf-8") as f:
        json.dump({auth_mod._token_key(recent): {"exp": now + 170 * D, "uid": OWNER},            # used 10 days ago
                   auth_mod._token_key(stale): {"exp": now + 140 * D, "uid": OWNER},             # used 40 days ago
                   auth_mod._token_key(seen): {"exp": now + 140 * D, "uid": OWNER, "seen": now - D}}, f)
    b = Auth(path)
    check("old session used 10 days ago lasts 20 more", b.valid(recent)
          and abs(b._sessions[auth_mod._token_key(recent)]["exp"] - (now + 20 * D)) < 5)
    check("old session unused for 40 days has ended", not b.valid(stale))
    check("old session seen yesterday lasts 29 more", b.valid(seen)
          and abs(b._sessions[auth_mod._token_key(seen)]["exp"] - (now + 29 * D)) < 5)
    check("renewing it gives 30 days", b.refresh(recent) and b._sessions[auth_mod._token_key(recent)]["exp"] > now + 29.9 * D)
    fresh = b.new_session(OWNER)
    check("new sessions last 30 days", abs(b._sessions[auth_mod._token_key(fresh)]["exp"] - now - 30 * D) < 5)

P = app.PORT
name = socket.gethostname().lower()
app.LAN = True
for h, want in [(f"127.0.0.1:{P}", True), (f"localhost:{P}", True), (f"192.168.1.20:{P}", True),
                (f"[::1]:{P}", True), (f"{name}:{P}", True), (f"{name}.local:{P}", True),
                (f"evil.example.com:{P}", False), (f"192.168.1.20:{P + 1}", False), ("192.168.1.20", False),
                ("", False), (None, False)]:
    check(f"LAN host {h!r} -> {want}", app.host_ok(h) == want)
saved = app.auth.settings.get("public")
# ---- stream keys: the secret's kept DPAPI-protected; one from before (plain) still works
import dpapi  # noqa: E402
a2 = Auth(os.path.join(tempfile.mkdtemp(), "settings.json"))
a2.save_setting("streamSecret", "old-plain-secret-from-before-0123456789abc")
k_old, _ = a2.stream_key("owner")
a3 = Auth(a2.path)
check("old stream key still works", a3.stream_user(k_old) == "owner")
check("plain secret gone", "streamSecret" not in a3.settings and "streamSecret" not in open(a2.path).read())
check("kept protected", dpapi.unprotect(a3.settings["streamKey"]) == "old-plain-secret-from-before-0123456789abc")
check("still works after", Auth(a2.path).stream_user(k_old) == "owner" and Auth(a2.path).stream_user(k_old[:-1] + ("1" if k_old[-1] == "0" else "0")) is None)   # (a last character it doesn't have)
a4 = Auth(os.path.join(tempfile.mkdtemp(), "settings.json"))
k4, _ = a4.stream_key("plex:9")
check("new secret protected", "streamKey" in a4.settings and "streamSecret" not in a4.settings and Auth(a4.path).stream_user(k4) == "plex:9")
a5 = Auth(os.path.join(tempfile.mkdtemp(), "settings.json"))
a5.save_setting("streamKey", "AAAA")       # (from another PC: unreadable here)
check("unreadable secret replaced", a5.stream_user(k4) is None and a5.stream_user(a5.stream_key("owner")[0]) == "owner")

app.auth.settings["public"] = {"host": "music.example.com", "proxy": "192.168.1.20"}
for h, want, via in [("music.example.com", True, True), ("MUSIC.example.com", True, True), ("evil.example.com", False, True),
                     (f"127.0.0.1:{P}", False, True), ("music.example.com", False, False)]:
    check(f"{'proxied' if via else 'direct'} host {h!r} -> {want}", app.host_ok(h, via) == want)
app.auth.settings.pop("public")
if saved:
    app.auth.settings["public"] = saved
app.LAN = False
for h, want in [(f"127.0.0.1:{P}", True), (f"localhost:{P}", True), (f"192.168.1.20:{P}", False), (f"{name}:{P}", False)]:
    check(f"local-only host {h!r} -> {want}", app.host_ok(h) == want)


# ---- audit 2026-12-11, finding 26: access ended, grants go too (a re-share gives nothing back by itself)
class FakePx:
    def __init__(self, keys):
        self.keys = keys

    def music_sections(self):
        return [{"key": k} for k in self.keys]

    def as_user(self, token):
        return FakePx({"1"})            # (theirs: one of the owner's two music libraries - no longer shared)


real_plex = app.plex
app.plex = FakePx({"1", "2"})
app.users.save("plex:44", "Stand-In Person", None, "stand-in-token")
app.set_grants("plex:44", ["tidal.download", "apikeys", "books", "readalong"])
app.auth.save_setting("readalongBy", ["plex:44"])
check("someone let do things", app.may("plex:44", "tidal.download") and app.may("plex:44", "apikeys"))
try:
    app.plex_for("plex:44", force=True)
    check("access ended: refused", False)
except app.ApiError as e:
    check("access ended: refused", e.status == 401, str(e))
check("...their grants gone with it", "plex:44" not in (app.auth.settings.get("grants") or {})
      and "plex:44" not in (app.auth.settings.get("readalongBy") or []), app.auth.settings.get("grants"))
app.users.save("plex:44", "Stand-In Person", None, "stand-in-token")     # (shared with them again, signed in again)
check("...so a re-share gives none back by itself", not app.grants_of("plex:44"), app.grants_of("plex:44"))
app.users.remove("plex:44")

# (review 2026-12-11: signed out for any other reason - they keep what the owner let them do)
from plex import PlexError  # noqa: E402


class Refused(FakePx):
    def music_sections(self):
        raise PlexError("refused", 401)


class RefusingPlex(FakePx):
    def as_user(self, token):
        return Refused(set())


real_ask = app._ask_plex_people


def plex_tv(people=None, error=None):
    """plex.tv's answer, as a stand-in: who the server is shared with, or what went wrong asking."""
    def ask():
        app._plex_people.update(list=list(people or []), error=error, at=1, asking=False)
    app._ask_plex_people = ask


def ended_for(why, setup, plex_now, keeps):
    app.plex = plex_now
    setup()
    app.auth.save_setting("grants", {**(app.auth.settings.get("grants") or {}), "plex:45": ["apikeys", "tidal.download"]})
    try:
        app.plex_for("plex:45", force=True)
    except app.ApiError as e:
        check(f"{why}: signed out", e.status == 401, str(e))
    has = "plex:45" in (app.auth.settings.get("grants") or {})
    check(f"...grants {'kept' if keeps else 'dropped'}", has == keeps, app.auth.settings.get("grants"))
    app.users.remove("plex:45")
    app.auth.save_setting("grants", {k: v for k, v in (app.auth.settings.get("grants") or {}).items() if k != "plex:45"} or None)


def unreadable():
    app.users.save("plex:45", "Stand-In Two", None, "stand-in-token")
    app.users._users["plex:45"]["token"] = "AAAA"       # (from another PC or Windows account)
    app.users._plain.pop("plex:45", None)


me = {"id": "9001", "name": "Stand-In Two", "username": "standintwo", "email": None}
ended_for("no token (none saved, or the people cleared by a change of Plex server)", lambda: None,
          FakePx({"1", "2"}), True)
ended_for("a token this PC can't read", unreadable, FakePx({"1", "2"}), True)
ended_for("token refused, plex.tv couldn't be asked",
          lambda: (app.users.save("plex:45", "Stand-In Two", "standintwo", "t"), plex_tv(error="no answer")),
          RefusingPlex(set()), True)
ended_for("token refused, plex.tv says it's still shared with them",
          lambda: (app.users.save("plex:45", "Stand-In Two", "standintwo", "t"), plex_tv([me])),
          RefusingPlex(set()), True)
ended_for("token refused, plex.tv answered: not shared with them now",
          lambda: (app.users.save("plex:45", "Stand-In Two", "standintwo", "t"), plex_tv([])),
          RefusingPlex(set()), False)
ended_for("Plex answered: their music isn't shared now",
          lambda: app.users.save("plex:45", "Stand-In Two", None, "t"), FakePx({"1", "2"}), False)
app._ask_plex_people = real_ask
app.plex = real_plex

print(f"\n{fails} failures")
sys.exit(1 if fails else 0)     # (audit 2026-12-11: it printed its failures and always exited 0, so run_all saw "ok")
