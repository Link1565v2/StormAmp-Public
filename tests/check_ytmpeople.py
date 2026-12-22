"""Offline: everyone's own YouTube Music sign-ins (ytmpeople.py). Kept per person, read back
after a restart, forgotten, and the page told names and times only - never a secret. The
secrets themselves are protected by musicservices before they get here (as the owner's are in
settings.json), so what's checked here is that the store keeps records apart and tells the
page nothing it shouldn't. A temporary folder: no real sign-in, no real data folder."""
import json
import os
import sys
import tempfile

HERE = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
sys.path.insert(0, HERE)
import ytmpeople  # noqa: E402

bad = []


def is_(what, got, want):
    if got != want:
        bad.append(f"{what}: {got!r} - wanted {want!r}")


d = tempfile.mkdtemp(prefix="stormamp-ytmpeople-")
path = os.path.join(d, "ytm-people.json")
P = ytmpeople.People(path)
PROTECTED = "dpapi:AQAAANCMnd8B"           # (what a protected secret looks like: never plain)

# ---------------------------------------------------------------- nobody yet
is_("nobody signed in", P.uids(), [])
is_("nobody has anything", P.has("plex:2"), False)
is_("their status is empty", P.status("plex:2")["user"], "")
is_("nothing kept for them", P.record("plex:2"), {})

# ---------------------------------------------------------------- their Google sign-in
P.save("plex:2", user="guest@example.com", oauth=PROTECTED)
is_("signed in now", P.has("plex:2"), True)
is_("their record comes back as kept", P.record("plex:2")["oauth"], PROTECTED)
is_("their name is known", P.status("plex:2")["user"], "guest@example.com")
is_("Google: yes, a session: not yet", (P.status("plex:2")["google"], P.status("plex:2")["session"]), (True, False))
is_("it went to disk", json.load(open(path, encoding="utf-8"))["plex:2"]["oauth"], PROTECTED)

# the status is for the page: it may say whether there is a sign-in, never what it is
s = P.status("plex:2")
is_("no secret in the status", [k for k, v in s.items() if isinstance(v, str) and v == PROTECTED], [])
is_("nothing protected-looking anywhere in it", [k for k, v in s.items() if isinstance(v, str) and v.startswith("dpapi:")], [])
is_("it says whether there is one, as a yes or no", [type(s[k]).__name__ for k in ("google", "session")], ["bool", "bool"])

# ---------------------------------------------------------------- their web session (uploads)
P.save("plex:2", session=PROTECTED + "2", sessionAt=1700000000, sessionUser="guest@example.com")
is_("the session is kept", P.record("plex:2")["session"], PROTECTED + "2")
is_("the status says there is one", P.status("plex:2")["session"], True)
is_("and when it was renewed", P.status("plex:2")["sessionAt"], 1700000000)
P.save("plex:2", session=PROTECTED + "3", sessionAt=1700003600)
is_("renewed cookies replace the old", P.record("plex:2")["session"], PROTECTED + "3")

# ---------------------------------------------------------------- read back from disk
again = ytmpeople.People(path)
is_("still signed in after a restart", again.has("plex:2"), True)
is_("the record reads back", again.record("plex:2")["oauth"], PROTECTED)
is_("the session reads back", again.record("plex:2")["session"], PROTECTED + "3")

# ---------------------------------------------------------------- one person at a time
P.save("plex:9", user="sam@example.com", oauth=PROTECTED + "9")
is_("two people", P.uids(), ["plex:2", "plex:9"])
is_("each their own", P.record("plex:9")["oauth"], PROTECTED + "9")
is_("and no leaking across", "session" in P.record("plex:9"), False)
is_("a lock each", P.renewing("plex:2") is not P.renewing("plex:9"), True)
is_("the same lock each time", P.renewing("plex:2") is P.renewing("plex:2"), True)

# ---------------------------------------------------------------- their own playlists and times
P.save("plex:9", playlists=["12", "34"], nightly=True, lastRun="2026-11-14 03:00")
s = P.status("plex:9")
is_("their chosen playlists", s["playlists"], ["12", "34"])
is_("nightly on, and when it last ran", (s["nightly"], s["lastRun"]), (True, "2026-11-14 03:00"))

# ---------------------------------------------------------------- signing out
P.save("plex:9", session=None)
is_("the session can go on its own", "session" in P.record("plex:9"), False)
is_("while Google stays", P.has("plex:9"), True)
P.forget("plex:9")
is_("forgotten", (P.has("plex:9"), P.uids()), (False, ["plex:2"]))
is_("and gone from the file", "plex:9" in json.load(open(path, encoding="utf-8")), False)
is_("the other is untouched", again.record("plex:2")["oauth"], PROTECTED)

print("ytmpeople ok" if not bad else "FAILED:\n" + "\n".join(bad))
sys.exit(1 if bad else 0)
