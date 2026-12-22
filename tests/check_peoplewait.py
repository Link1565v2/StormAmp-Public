"""Offline: Settings › People when the library is shared with someone who has never signed in.

plex.tv's id for a person is not the id they sign in here as, so: nobody is listed twice, and
what the owner allows beforehand is kept under who they are and becomes theirs at their first
sign-in. Temporary settings and users files; plex.tv is never asked (the list is handed in).

    python -I tests\\check_peoplewait.py
"""
import os
import sys
import tempfile

sys.path.insert(0, os.path.dirname(os.path.dirname(os.path.abspath(__file__))))
sys.path.append(os.path.dirname(os.path.abspath(__file__)))
import _isolate  # noqa: E402,F401  (a temp data folder, no real Plex: tests/_isolate.py; before app)
os.environ["PPE_PORT"] = str(_isolate.free_port())
sys.stdout.reconfigure(encoding="utf-8", errors="replace")
import app  # noqa: E402
from auth import Auth, Users  # noqa: E402

bad = []


def is_(what, got, want):
    if got != want:
        bad.append(f"{what}: {got!r} - wanted {want!r}")


# plex.tv's people: Guest has signed in here (as a different id), Sam and Kid never have
SHARED = [
    {"id": "111", "name": "Guest", "username": "guest", "email": "guest@example.com", "thumb": "", "home": False},
    {"id": "222", "name": "Sam Jones", "username": "samj", "email": "sam@example.com", "thumb": "", "home": False},
    {"id": "333", "name": "Kid", "username": "", "email": "", "thumb": "", "home": True},
    {"id": "444", "name": "The Owner", "username": "owner", "email": "owner@example.com", "thumb": "", "home": False},
]

with tempfile.TemporaryDirectory() as d:
    app.auth = Auth(os.path.join(d, "settings.json"))
    app.users = Users(os.path.join(d, "users.json"))
    app._plex_people.update(at=app.time.time(), list=SHARED, error=None, asking=False)
    app.auth.save_setting("ownerUsername", "owner")
    app.auth.save_setting("ownerName", "The Owner")
    # she signed in long ago, and plex.tv calls her something else entirely
    app.users.save("9001", "Guest", None, "tok", "guest")

    rows = app.people_grants()["people"]
    by = {r["name"]: r for r in rows}
    is_("nobody is listed twice", len(rows), 3)
    is_("who's there", sorted(by), ["Guest", "Kid", "Sam Jones"])
    is_("the one who signed in is only the signed-in one", [by["Guest"]["id"], by["Guest"]["signedIn"]], ["9001", True])
    is_("the others are waiting", [by["Sam Jones"]["signedIn"], by["Kid"]["signedIn"]], [False, False])
    is_("the owner isn't offered permissions", "The Owner" in by, False)
    is_("the signed-in ones come first", [r["signedIn"] for r in rows], [True, False, False])

    # ---------------------------------------------------------------- allowing before they arrive
    app.set_grants("222", ["books", "tidal.search"])
    is_("kept under their username, not plex.tv's id",
        app.auth.settings.get("grantsWaiting"), {"samj": ["books", "tidal.search"]})
    is_("shown as theirs in the dialog",
        next(r for r in app.people_grants()["people"] if r["id"] == "222")["grants"], ["books", "tidal.search"])
    is_("but it lets them do nothing yet (they haven't signed in)", app.grants_of("222"), set())

    app.set_grants("333", ["books"])                 # one with no username: their name does
    is_("a managed one is kept under their name", sorted(app.auth.settings["grantsWaiting"]), ["kid", "samj"])

    try:
        app.set_grants("not-a-person", ["books"])
        bad.append("someone Plex has never heard of: should have raised")
    except app.ApiError as e:
        is_("someone Plex has never heard of is refused", e.status, 404)

    # ---------------------------------------------------------------- their first sign-in
    app.users.save("7002", "Sam Jones", None, "tok2", "samj")
    app.take_waiting_grants("7002", {"name": "Sam Jones", "username": "samj", "email": "sam@example.com"})
    is_("what was waiting is theirs now", sorted(app.grants_of("7002")), ["books", "tidal.search"])
    is_("and isn't left waiting", sorted(app.auth.settings.get("grantsWaiting") or {}), ["kid"])
    is_("the dialog now has them as signed in",
        [r["signedIn"] for r in app.people_grants()["people"] if r["id"] == "7002"], [True])
    is_("and still nobody twice", len(app.people_grants()["people"]), 3)

    # someone else signing in doesn't take what isn't theirs
    app.users.save("7003", "Stranger", None, "tok3", "stranger")
    app.take_waiting_grants("7003", {"name": "Stranger", "username": "stranger", "email": "s@example.com"})
    is_("a stranger takes nothing", app.grants_of("7003"), set())
    is_("and the kid's is still waiting", sorted(app.auth.settings.get("grantsWaiting") or {}), ["kid"])

    # ---------------------------------------------------------------- taking it back again
    app.set_grants("333", [])
    is_("cleared, nothing is left waiting", app.auth.settings.get("grantsWaiting"), None)

print("peoplewait ok" if not bad else "FAILED:\n" + "\n".join(bad))
sys.exit(1 if bad else 0)
