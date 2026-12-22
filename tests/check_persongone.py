r"""app.person_gone: is this server no longer shared with someone at all? tidalwait.py lets a waiting song go only
when it says yes, so it must say yes only on solid ground. With a stand-in for plex.tv's list of who the server is
shared with: nothing real is asked, a temp data folder (tests/_isolate.py).

The second review (30 Nov) found: plex.tv answering with an EMPTY list and no error made everyone "gone"; and plex.tv
was asked every ten minutes for as long as a signed-out owner had a song waiting.

    python tests\run_all.py persongone
"""
import os
import sys
import time

HERE = os.path.dirname(os.path.abspath(__file__))
sys.path[:0] = [HERE, os.path.dirname(HERE)]
import _isolate  # noqa: E402,F401  (a temp data folder, no real Plex: tests/_isolate.py; before app)
os.environ["PPE_PORT"] = str(_isolate.free_port())
import app  # noqa: E402
import plexauth  # noqa: E402

fails = 0


def check(name, cond, extra=""):
    global fails
    fails += 0 if cond else 1
    print(f"{'PASS' if cond else 'FAIL'}  {name} {'' if cond else extra}")


calls = []
state = {"list": [{"id": "5", "name": "Sam", "username": "sam1", "email": ""}], "err": None}


def shared_people(cid, token, mid):
    calls.append(time.time())
    if state["err"]:
        raise plexauth.PlexAuthError(state["err"])
    return list(state["list"])


plexauth.shared_people = shared_people
app.plex = type("P", (), {"owner_token": lambda self: "stand-in"})()
app.plex_client_id = lambda: "cid"
app.current_server_id = lambda: "mid"


def stale():
    app._plex_people["at"] = time.time() - app.PLEX_PEOPLE_FOR - 100


check("someone not in plex.tv's list, by id or name: gone", app.person_gone("7", ["bob"]) is True and len(calls) == 1, len(calls))
check("someone in it by name: not gone", app.person_gone("8", ["sam"]) is False)
check("someone in it by id, whatever they're called now: not gone", app.person_gone("5", ["an old name"]) is False)
check("nobody's names known: not gone (can't tell)", app.person_gone("7", []) is False and app.person_gone("7", None) is False)
check("the owner: never", app.person_gone(app.OWNER, ["bob"]) is False)
check("...all from the one list just read: plex.tv asked once", len(calls) == 1, len(calls))

# plex.tv in trouble: can't tell
stale()
state["err"] = "plex.tv isn't answering"
check("plex.tv not answering: not gone (can't tell)", app.person_gone("9", ["bob"]) is False)
state["err"] = None

# an EMPTY list with no error: can't tell, never "everyone has gone"
stale()
state["list"] = []
app._gone_asked.clear()
check("plex.tv answers with nobody at all, and no error: nobody is gone (it used to make everyone gone)",
      app.person_gone("5", ["sam"]) is False and app.person_gone("7", ["bob"]) is False)
state["list"] = [{"id": "5", "name": "Sam", "username": "sam1", "email": ""}]

# asked on one person's account at most once in GONE_ASK_EVERY, however often it's wanted (every HOLD, by tidalwait)
app._gone_asked.clear()
stale()
n = len(calls)
check("the list gone stale: asked again, once", app.person_gone("7", ["bob"]) is True and len(calls) == n + 1, len(calls) - n)
for k in range(30):
    stale()
    app.person_gone("7", ["bob"])
check("...and not again for that person, however often it's wanted, till GONE_ASK_EVERY is up (and it says 'can't tell' meanwhile)",
      len(calls) == n + 1 and app.person_gone("7", ["bob"]) is False, len(calls) - n)
app._gone_asked["7"] -= app.GONE_ASK_EVERY + 1
stale()
check("...then once more", app.person_gone("7", ["bob"]) is True and len(calls) == n + 2, len(calls) - n)
stale()
check("another person is asked about on their own account", app.person_gone("6", ["kim"]) is True and len(calls) == n + 3, len(calls) - n)

print("persongone ok" if not fails else f"FAILED: {fails}")
sys.exit(1 if fails else 0)
