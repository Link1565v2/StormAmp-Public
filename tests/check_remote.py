"""Offline: remote control's relay (remote.py), "Play on…". Each person sees only their own
players; commands reach the player (held requests), unknown and stale ones don't; players
that went drop off; the web app's one poll; a server restart."""
import os, sys, threading, time
sys.path.insert(0, os.path.join(os.path.dirname(os.path.abspath(__file__)), ".."))
import remote as R
R.WAIT = 2; R.GONE = 3
r = R.Remote()
r.state("u1", {"id": "tv1", "name": "TV", "kind": "tv", "state": {"playing": True}})
r.state("u2", {"id": "pc2", "name": "Sam PC", "kind": "web", "state": {}})
d = r.devices("u1", -1); assert [x["id"] for x in d["devices"]] == ["tv1"], d   # only my own
v = d["v"]
assert r.wait("u1", "tv1", -1)["cmds"] == []
out = {}
def waiter(): out["w"] = r.wait("u1", "tv1", 0)
t = threading.Thread(target=waiter); t.start(); time.sleep(0.2)
r.command("u1", {"to": "tv1", "cmd": "pause"}); t.join(1)
assert out["w"]["cmds"][0]["cmd"] == "pause" and out["w"]["after"] == 1, out
try: r.command("u2", {"to": "tv1", "cmd": "pause"}); raise SystemExit("other person reached my TV")
except LookupError: pass
r.state("u1", {"id": "tv9", "name": "T9", "kind": "web", "state": {}})
r.command("u1", {"to": "tv9", "cmd": "set", "arg": {"crossfade": 5}})   # its own settings, from the controller's Settings
assert r.wait("u1", "tv9", 0)["cmds"][0]["arg"] == {"crossfade": 5}; r.people["u1"].pop("tv9")
import app as _app; assert "set" not in _app.API_KEY_COMMANDS   # (not with an API key)
try: r.command("u1", {"to": "tv1", "cmd": "rm -rf"}); raise SystemExit("bad cmd accepted")
except ValueError: pass
t0 = time.time(); d2 = r.devices("u1", r.devices("u1", -1)["v"]); assert time.time() - t0 >= 1.9   # held
# stale
r.command("u1", {"to": "tv1", "cmd": "next"}); r.people["u1"]["tv1"]["cmds"][-1]["sent"] -= 60
assert r.wait("u1", "tv1", 1)["cmds"] == []
# gone
time.sleep(3.2); assert r.devices("u1", -5)["devices"] == []
print("remote ok")
# poll: commands and the list in one
r2 = R.Remote(); R.WAIT = 2
p0 = r2.poll("u", "pc", -1, -1); assert p0["cmds"] == [] and [x["id"] for x in p0["devices"]] == ["pc"], p0
assert r2.poll("u", "pc", p0["after"], p0["v"])["hello"] is True    # not told yet: at once
r2.state("u", {"id": "pc", "name": "PC", "kind": "web", "state": {}}); p0["v"] = r2.ver["u"]
t0 = time.time(); p1 = r2.poll("u", "pc", p0["after"], p0["v"]); assert time.time() - t0 > 1.9 and "devices" not in p1, p1
res = {}
th = threading.Thread(target=lambda: res.setdefault("p", r2.poll("u", "pc", p0["after"], p0["v"]))); th.start(); time.sleep(.2)
r2.command("u", {"to": "pc", "cmd": "next"}); th.join(1); assert res["p"]["cmds"][0]["cmd"] == "next", res
th = threading.Thread(target=lambda: res.__setitem__("q", r2.poll("u", None, 0, p0["v"]))); th.start(); time.sleep(.2)
r2.state("u", {"id": "tv", "name": "TV", "kind": "tv", "state": {}}); th.join(1); assert len(res["q"]["devices"]) == 2, res
print("poll ok")
# after a server restart the player's number is ahead: commands still reach it
r3 = R.Remote()
assert r3.wait("u", "tv", 57)["hello"] is True        # forgotten: says so at once
r3.state("u", {"id": "tv", "name": "TV", "kind": "tv", "state": {}})
res = {}
th = threading.Thread(target=lambda: res.__setitem__("w", r3.wait("u", "tv", 57))); th.start(); time.sleep(.2)
r3.command("u", {"to": "tv", "cmd": "play"}); th.join(1); assert res["w"]["cmds"][0]["cmd"] == "play", res
print("restart ok")
# bye: off the list at once; live: answering (asking for its commands) or not
r4 = R.Remote(); R.LIVE = 0.5
r4.state("u", {"id": "tv", "name": "TV", "kind": "tv", "state": {}})
r4.state("u", {"id": "pc", "name": "PC", "kind": "web", "state": {}})
th = threading.Thread(target=lambda: r4.wait("u", "pc", 0)); th.start(); time.sleep(.8)
live = {x["id"]: x["live"] for x in r4.devices("u", -1)["devices"]}
assert live == {"tv": False, "pc": True}, live            # the TV's stopped asking; the PC's waiting
v = r4.ver["u"]; r4.bye("u", {"id": "tv"})
assert r4.ver["u"] != v and [x["id"] for x in r4.devices("u", -1)["devices"]] == ["pc"]
r4.bye("u", {"id": "nobody"})                               # (already gone: fine)
th.join(3)
print("bye ok")
# a Chromecast: the page controlling it says what it's playing, for Activity only ("listed": false),
# never in "Play on…" where it would be a player that can't be asked for anything
r5 = R.Remote(); R.GONE = 30
r5.state("u", {"id": "pc", "name": "PC", "kind": "web", "state": {"track": {"ratingKey": "1"}, "playing": True}})
r5.state("u", {"id": "cast-b2-speaker", "name": "B2 Speaker", "kind": "cast", "listed": False,
               "state": {"track": {"ratingKey": "2", "title": "Numb"}, "playing": True}})
assert [x["id"] for x in r5.devices("u", -1)["devices"]] == ["pc"], r5.devices("u", -1)
on = {x["device"]: x["state"]["track"]["ratingKey"] for x in r5.playing()}
assert on == {"PC": "1", "B2 Speaker": "2"}, on
assert [x["kind"] for x in r5.playing() if x["device"] == "B2 Speaker"] == ["cast"]
# it stops casting: the page says so, and Activity drops it
r5.state("u", {"id": "cast-b2-speaker", "name": "B2 Speaker", "kind": "cast", "listed": False, "state": {"track": None}})
assert [x["device"] for x in r5.playing()] == ["PC"], r5.playing()
print("cast ok")
