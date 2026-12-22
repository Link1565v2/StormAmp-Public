r"""Everyone's year video, made on 1 December and told at 9 (app.yv_auto_*), with stand-ins: no ffmpeg run, no Plex,
nothing written outside a temporary folder.

    python -I tests\check_yearvideo_auto.py
"""
import json
import os
import sys
import time
from datetime import datetime

HERE = os.path.dirname(os.path.abspath(__file__))
sys.path[:0] = [HERE, os.path.dirname(HERE)]
import _isolate  # noqa: E402,F401  (a temp data folder, no real Plex: tests/_isolate.py; before app)
os.environ["PPE_PORT"] = str(_isolate.free_port())
import app  # noqa: E402

fails = 0


def check(name, cond, extra=""):
    global fails
    fails += 0 if cond else 1
    print(f"{'PASS' if cond else 'FAIL'}  {name} {'' if cond else extra}")


def wait_for(cond, secs=15):
    end = time.time() + secs
    while time.time() < end and not cond():
        time.sleep(0.05)
    return cond()


Y = datetime.now().year
T = datetime(Y, 6, 1).timestamp()
ROWS = ([(T + i, "1", "1", 1000) for i in range(15)] + [(T + i, "1", "77", 1000) for i in range(10)]   # (the owner's two accounts)
        + [(T + i, "1", "9", 1000) for i in range(30)] + [(T + i, "1", "5", 1000) for i in range(19)]    # (5: too few)
        + [(datetime(Y - 1, 6, 1).timestamp() + i, "1", "4", 1000) for i in range(50)])                   # (4: last year only)
app.fy_plays.refresh = lambda *a, **k: ROWS
app.auth.settings["ownerPlexId"] = "77"
app.fy_ready = lambda wait=15: True
plays = {app.OWNER: 25, "plex:9": 30}
app.fy_year_for = lambda uid, y: {"year": int(y), "soFar": True, "plays": plays[uid], "years": [y], "topSongs": []}
made = []


def fake_make(d, out, *a, **k):
    if d.get("plays") == 666:
        raise RuntimeError("ffmpeg fell over")
    os.makedirs(os.path.dirname(out), exist_ok=True)
    open(out, "wb").write(b"fake mp4")
    made.append(d["plays"])
    return 30.0


app.yearvideo.make = fake_make


class FakeBrowser:
    albums = {}


app.browser = lambda: FakeBrowser()
S = {"at": 0, "syncs": [], "uploads": None, "downloads": [], "readalong": None, "audible": None, "backup": None, "tidalpay": None}


def told(uid, at):
    return [j for j in app.notify_jobs(uid, {**S, "at": at}) if j["kind"] == "yearvideo"]


# ---- who
check("who: everyone with 20+ plays this year, the owner's accounts as one",
      app.yv_auto_people(Y) == {"plex:9": 30, app.OWNER: 25}, f"{app.yv_auto_people(Y)}")

# ---- when
D = app.yv_auto_due
check("due on 1 December, and up to the 3rd", D(datetime(Y, 12, 1, 0, 5), {}) and D(datetime(Y, 12, 3, 23), {"year": Y - 1, "endedAt": 1}))
check("not before 1 December, nor after the 3rd", not D(datetime(Y, 11, 30, 23), {}) and not D(datetime(Y, 12, 4), {}))
check("not twice a year", not D(datetime(Y, 12, 1, 1), {"year": Y, "endedAt": 1}))
check("carried on after a restart part way", D(datetime(Y, 12, 1, 1), {"year": Y, "made": {}}))
app.auth.settings["yearVideosAuto"] = False
check("switched off: never", not D(datetime(Y, 12, 1, 1), {}))
app.auth.settings.pop("yearVideosAuto")

# ---- the run, told at 9
tell = time.time() + 3600
check("started", app.yv_auto_start(Y, tell))
check("...not twice at once", not app.yv_auto_start(Y, tell))
check("made for each, one at a time", wait_for(lambda: not app._yva["running"]) and sorted(made) == [25, 30], f"{made}")
st = app._yva_state()
check("kept: who, when to tell, finished", st["year"] == Y and sorted(st["made"]) == sorted([app.OWNER, "plex:9"])
      and st["tellAt"] == tell and st["endedAt"] > 0 and not st["failed"], f"{st}")
now = time.time()
check("nothing said while made, before 9 (no 'Making your video' at midnight)", told("plex:9", now) == [] and told(app.OWNER, now) == [],
      f"{told('plex:9', now)}")
j = told("plex:9", tell + 5)
check("at 9: told it's ready, once (one id)", len(j) == 1 and j[0]["state"] == "done" and j[0]["id"] == f"yv:{Y}:auto"
      and j[0]["title"] == f"Your {Y} in music is ready", f"{j}")
check("someone with too few plays: nothing", told("plex:5", tell + 5) == [] and told("plex:4", tell + 5) == [])
check("still told hours later (a phone off at 9)", len(told("plex:9", tell + 11 * 3600)) == 1)
check("...but not the next day", told("plex:9", tell + 13 * 3600) == [])
k = app._yv_kept("plex:9", Y)
check("theirs is the one kept, shown in Share as a Video", k is not None)

# ---- after a restart part way: carries on, without making the done ones again
made.clear()
st = {"year": Y, "startedAt": 1, "tellAt": 0, "todo": [app.OWNER, "plex:9"], "made": {app.OWNER: 5}, "failed": {}}
app._yva_save(st)
plays["plex:9"] = 31
app.yv_auto_start(Y, 123)
wait_for(lambda: not app._yva["running"])
st = app._yva_state()
check("carried on: only the one not made yet", made == [31] and st["tellAt"] == 0 and st["made"][app.OWNER] == 5, f"{made} {st}")
check("made after 9: told as it's ready", len(told("plex:9", time.time())) == 1)

# ---- Make Everyone's Now: theirs already up to date isn't made again, but they're told
made.clear()
plays[app.OWNER] = 666                  # (the owner's fails)
app.yv_auto_start(Y, 0, fresh=True)
wait_for(lambda: not app._yva["running"])
st = app._yva_state()
check("a fresh run: one up to date isn't made again, still counted", made == [] and "plex:9" in st["made"], f"{made} {st}")
check("one that fails: kept as failed, not told", app.OWNER in st["failed"] and told(app.OWNER, time.time()) == [], f"{st}")


# ---- the owner's route
def call(method, uid, body=None):
    h = app.Handler.__new__(app.Handler)
    h.uid, h.command = uid, method
    h._body = lambda: body or {}
    h._send = lambda status, data, *a, **k: setattr(h, "out", (status, data))
    try:
        h._api_foryou_auto("/api/foryou/auto", {}, True)
    except app.ApiError as e:
        return e.status, str(e)
    return h.out


r = [x for x in app.API_ROUTES if x[1] == "/api/foryou/auto"]
check("route: the owner's only", len(r) == 2 and all(len(x) > 3 and x[3] is True for x in r), f"{r}")
st_, out = call("GET", app.OWNER)
check("route GET: how it went, by numbers only", out["on"] is True and out["made"] == 1 and out["failed"] == 1
      and out["people"] == 2 and "plex:9" not in json.dumps(out), f"{out}")
saved = {}
app.auth.save_setting = lambda k, v: (saved.__setitem__(k, v), app.auth.settings.__setitem__(k, v))
st_, out = call("POST", app.OWNER, {"on": False})
check("route: switched off, saved", out["on"] is False and saved == {"yearVideosAuto": False}, f"{out}")
plays[app.OWNER] = 25
st_, out = call("POST", app.OWNER, {"now": True})
check("route: Make Everyone's Now starts it", out["running"] is True or app._yva_state()["made"].get(app.OWNER), f"{out}")
wait_for(lambda: not app._yva["running"])


# ---- audit 2026-12-11, finding 11: a restart in the run, failures tried again, Make Everyone's Now told apart
# (fy_year_for's stand-in now asks the library first, as the real one does: library() raising "still loading" until
# it's read - the failure the stand-in above hid)
real_lib = app._lib["lib"]
stand_in = app.fy_year_for
app.fy_year_for = lambda uid, y: (app.library(), stand_in(uid, y))[1]
app.auth.settings.pop("yearVideosAuto", None)
D1 = datetime(Y, 12, 1, 0, 5)
made.clear()
app._lib["lib"] = None                  # (just restarted: the plays read from their file, the library not yet)
app._yva_save({"year": Y, "startedAt": 1, "tellAt": 0, "todo": [app.OWNER, "plex:9"], "made": {app.OWNER: 5}, "failed": {}})
check("restarted part way, library not read: the watch waits", app.yv_auto_tick(D1) is False and not app._yva["running"])
app.yv_auto_start(Y, 0)                 # (even started straight away, as the watch did before)
wait_for(lambda: not app._yva["running"])
st = app._yva_state()
check("...nobody failed for it, nothing ended: carried on later", st["failed"] == {} and "endedAt" not in st
      and app.yv_auto_due(D1, st), f"{st}")
app._lib["lib"] = app.Library([])
check("...once the library's read: carried on", app.yv_auto_tick(D1) is True)
wait_for(lambda: not app._yva["running"])
st = app._yva_state()
check("...and theirs made", "plex:9" in st["made"] and st["failed"] == {} and st.get("autoDone") == Y, f"{st}")

# failures tried again on later looks, to the 3rd, YV_AUTO_TRIES each at most
made.clear()
plays["plex:9"] = 666                   # (theirs fails)
app._yva_save({"year": Y, "startedAt": 1, "tellAt": 0, "todo": [app.OWNER, "plex:9"], "made": {}, "failed": {}})
check("a run with one failing", app.yv_auto_tick(D1) is True)
wait_for(lambda: not app._yva["running"])
st = app._yva_state()
check("...failed once, kept", "plex:9" in st["failed"] and st["tries"]["plex:9"] == 1 and app.OWNER in st["made"], f"{st}")
D2 = datetime(Y, 12, 2, 10)
st["endedAt"] = D2.timestamp() - 60
app._yva_save(st)
check("...not tried again straight after", not app.yv_auto_due(D2, st) and app.yv_auto_tick(D2) is False)
st["endedAt"] = D2.timestamp() - app.YV_AUTO_AGAIN - 1
app._yva_save(st)
check("...on a later look, on the 2nd: tried again", app.yv_auto_due(D2, st) and app.yv_auto_tick(D2) is True)
wait_for(lambda: not app._yva["running"])
st = app._yva_state()
check("...failed a second time: counted; the one made not tried again", st["tries"]["plex:9"] == 2
      and st["tries"][app.OWNER] == 1 and "plex:9" in st["failed"], f"{st}")
st["endedAt"] = D2.timestamp() - app.YV_AUTO_AGAIN - 1
plays["plex:9"] = 32                    # (whatever it was has passed)
app._yva_save(st)
check("...the third try", app.yv_auto_tick(D2) is True)
wait_for(lambda: not app._yva["running"])
st = app._yva_state()
check("...made, and out of the failed list", "plex:9" in st["made"] and st["failed"] == {} and 32 in made, f"{st}")
st = {**st, "failed": {"plex:9": "x"}, "tries": {"plex:9": app.YV_AUTO_TRIES}, "endedAt": 1}
check("...never more than YV_AUTO_TRIES times", not app.yv_auto_due(D2, st))
st = {**st, "tries": {"plex:9": 1}}
check("...nor after the 3rd", not app.yv_auto_due(datetime(Y, 12, 4, 1), st) and app.yv_auto_due(datetime(Y, 12, 3, 23), st))

# Make Everyone's Now before December doesn't stand for the 1 December run; after it, the run isn't made twice
plays["plex:9"] = 30
app._yva_save({})
check("Make Everyone's Now (in August, say)", app.yv_auto_start(Y, 0, fresh=True))
wait_for(lambda: not app._yva["running"])
st = app._yva_state()
check("...kept as a manual run", st.get("manual") is True and "endedAt" in st and "autoDone" not in st, f"{st}")
check("...the 1 December run still due", app.yv_auto_due(D1, st))
check("...and it runs", app.yv_auto_tick(D1) is True)
wait_for(lambda: not app._yva["running"])
st = app._yva_state()
check("...as the 1 December one, told at 9", not st.get("manual") and st.get("autoDone") == Y
      and st["tellAt"] == datetime(Y, 12, 1, 9).timestamp(), f"{st}")
check("Make Everyone's Now after it", app.yv_auto_start(Y, 0, fresh=True))
wait_for(lambda: not app._yva["running"])
st = app._yva_state()
check("...doesn't make the 1 December run due again", st.get("manual") and st.get("autoDone") == Y
      and not app.yv_auto_due(datetime(Y, 12, 2), st), f"{st}")
app.fy_year_for = stand_in
app._lib["lib"] = real_lib

print(f"\n{'ALL PASSED' if not fails else f'{fails} FAILED'}")
sys.exit(1 if fails else 0)
