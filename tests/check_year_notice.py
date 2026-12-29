r"""December's "Your Year Is Ready" (app.fy_year_notice, POST /api/foryou/yeartold; 29 Dec 2026): December only by the
server's date, once a year per person whatever device or sign-in asks, kept in prefs.json. Faked dates and a stand-in
for the year's numbers: no Plex, nothing written outside a temporary folder.

    python -I tests\check_year_notice.py
"""
import http.client
import json
import os
import sys
from datetime import datetime

HERE = os.path.dirname(os.path.abspath(__file__))
sys.path[:0] = [HERE, os.path.dirname(HERE)]
import _isolate  # noqa: E402,F401  (a temp data folder, no real Plex: tests/_isolate.py; before app)
os.environ["PPE_PORT"] = str(_isolate.free_port())
import app  # noqa: E402
import auth as auth_mod  # noqa: E402

fails = 0


def check(name, cond, extra=""):
    global fails
    fails += 0 if cond else 1
    print(f"{'PASS' if cond else 'FAIL'}  {name} {'' if cond else extra}")


PLAYS = {"plex:111": 50, "plex:222": 30, "plex:333": 0}
app.fy_year_for = lambda uid, y: {"year": y, "plays": PLAYS.get(uid, 0), "minutes": 123,
                                  "topArtists": [{"title": "Deftones"}]}
A, B, NONE = "plex:111", "plex:222", "plex:333"
N = app.fy_year_notice

# not December: never, and nothing counted
for when in (datetime(2027, 2, 10), datetime(2027, 1, 3), datetime(2026, 11, 30, 23, 59)):
    check(f"{when:%d %b}: not shown", N(A, when) == {"show": False})
check("...and not counted as told", (app.prefs._prefs.get(A) or {}).get("yearTold") is None)

# December, first device: shown once
d = N(A, datetime(2026, 12, 29, 10))
check("December, device 1: shown", d.get("show") is True and d["year"] == 2026 and d["plays"] == 50
      and d["topArtist"] == "Deftones", d)
# a second device / a fresh sign-in (same person, the server's the only memory) the same day and later in December
check("December, device 2 the same day: not again", N(A, datetime(2026, 12, 29, 11)) == {"show": False})
check("31 December: not again", N(A, datetime(2026, 12, 31, 23)) == {"show": False})
# someone else is told of theirs; someone with no plays isn't, and isn't counted (plays may come later in the month)
check("another person: shown to them", N(B, datetime(2026, 12, 29)).get("show") is True)
check("no plays: not shown", N(NONE, datetime(2026, 12, 29)) == {"show": False})
check("...and not counted", (app.prefs._prefs.get(NONE) or {}).get("yearTold") is None)
PLAYS[NONE] = 5
check("...so shown once they've some", N(NONE, datetime(2026, 12, 30)).get("show") is True)

# kept in prefs.json: a restart (a fresh read of the file) still knows
again = auth_mod.Prefs(app.prefs.path)
check("kept in prefs.json through a restart", not again.year_told(A, 2026))
# and the prefs everyone saves don't drop it
app.prefs.update(A, {"pins": []})
check("saving other prefs keeps it", N(A, datetime(2026, 12, 30)) == {"show": False})
# next December: told again, once
check("December 2027: shown again", N(A, datetime(2027, 12, 1)).get("show") is True)
check("...once", N(A, datetime(2027, 12, 2)) == {"show": False})

# through the page's own request, from two "devices" (two sign-ins of the same person), with the server's date now
app.datetime = type("D", (datetime,), {"now": classmethod(lambda c, tz=None: datetime(2028, 12, 5, 9))})
import time  # noqa: E402
app.LAN = True                          # (sign-in needed, as on the owner's server)
app._load_library = lambda force=False: None
app.plex = type("FakePlex", (), {"_token": "x", "machine_id": "fake-machine", "url": "http://127.0.0.1:9",
                                 "as_user": lambda self, t: self,
                                 "music_sections": lambda self: [{"key": "1", "title": "Music"}]})()
app.users.save(B, "Test B", None, "b-token")
app._checked[B] = time.time() + 10 ** 6
srv = _isolate.serve(app)


def ask(tok):
    c = http.client.HTTPConnection("127.0.0.1", app.PORT, timeout=10)
    c.request("POST", "/api/foryou/yeartold", body="{}", headers={"Content-Type": "application/json", "X-PPE": "1",
              "Cookie": f"{auth_mod.COOKIE}={tok}"})
    r = c.getresponse()
    return r.status, json.loads(r.read() or b"{}")


t1, t2 = app.auth.new_session(B, "Phone"), app.auth.new_session(B, "New laptop")
s1, s2 = ask(t1), ask(t2)
check("HTTP, device 1 (Dec 2028 by the server's clock): shown", s1[0] == 200 and s1[1].get("show") is True, s1)
check("HTTP, device 2 signed in fresh: not shown", s2 == (200, {"show": False}), s2)
app.datetime = type("D", (datetime,), {"now": classmethod(lambda c, tz=None: datetime(2029, 2, 1, 9))})
app.prefs._prefs[B].pop("yearTold")
check("HTTP, February 2029, never told: not shown", ask(t1) == (200, {"show": False}))

print("ALL PASS" if not fails else f"{fails} FAILED")
sys.exit(1 if fails else 0)
