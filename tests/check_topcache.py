r"""topcache.py (Top Tracks' Tidal answers found in the background, kept on disk): fakes only, no Tidal.
    python -I check_topcache.py C:\path\to\StormAmp
"""
import os
import sys
import tempfile

sys.path.insert(0, sys.argv[1] if len(sys.argv) > 1 else "..")
import topcache  # noqa: E402

fails = 0


def check(name, cond, extra=""):
    global fails
    fails += 0 if cond else 1
    print(f"{'PASS' if cond else 'FAIL'}  {name} {extra}")


tmp = tempfile.mkdtemp()
path = os.path.join(tmp, "top-tidal.json")
lib = ["a", "b", "c"]
asked, broken = [], set()


def refresh(k):
    asked.append(k)
    if k in broken:
        raise RuntimeError("Tidal out of reach")
    if k not in lib:
        return None
    return {"aid": "T" + k, "name": k, "top": [{"ratingKey": k + "1"}], "own": ["al" + k]}


import datetime  # noqa: E402

T0 = datetime.datetime(2026, 12, 16, 12).timestamp()     # (a Wednesday, midday)
MON = datetime.datetime(2026, 12, 21, topcache.RUN_HOUR).timestamp()   # (the next Monday's run)
check("next run: the coming Monday at RUN_HOUR", topcache.next_run(T0) == MON)
check("next run from a run's start: a week on", topcache.next_run(MON) == MON + 7 * 86400)

c = topcache.TopCache(path, refresh, lambda: list(lib), gap=0)
check("nothing kept at first", c.get("a") is None and c.running() is None and c._d["ran"] is None)
check("the library not read: nothing due", topcache.TopCache(path, refresh, lambda: None).due() == [])
check("never run: the first run starts at once, all due in the order given", c.due(now=T0) == ["a", "b", "c"]
      and c.running() == T0)
k, first, ok = c.step(now=T0)
check("the run asks the first", (k, first, ok) == ("a", False, True) and c.get("a")["aid"] == "Ta")
c.want("c")
k, first, ok = c.step(now=T0 + 1)
check("an opened artist goes before the run's next", (k, first) == ("c", True) and not c.waiting("c"))
k, _, _ = c.step(now=T0 + 2)
check("then the run goes on", k == "b")
check("all answered: the run ends", c.step(now=T0 + 3)[0] is None and c.running() is None and topcache.next_run(c._d["ran"]) == MON)
check("between runs: nothing due, even days later", c.due(now=MON - 1) == [] and c.running() is None)
lib.append("d")
check("an artist new to the library waits for the run", c.due(now=MON - 1) == [])
c.want("d")
check("unless it's opened", c.step(now=MON - 1)[:2] == ("d", True))
order = ["c", "a", "d", "b"]
c.artists = lambda: list(order)                          # (most played first, as app.py gives them)
check("Monday: the next run, everyone again in the order given", c.due(now=MON) == ["c", "a", "d", "b"]
      and c.running() == MON)
for n in range(4):
    c.step(now=MON + 10 + n)
check("that run done too", c.step(now=MON + 20)[0] is None and c.running() is None)
c.artists = lambda: list(lib)

# kept on disk: a restart keeps the answers and when it last ran
c._save(force=True)
c2 = topcache.TopCache(path, refresh, lambda: list(lib))
check("kept across a restart", c2.get("b") and c2.get("b")["top"] == [{"ratingKey": "b1"}] and c2.due(now=MON + 30) == []
      and topcache.next_run(c2._d["ran"]) == MON + 7 * 86400)

# a failure: kept as failed, asked again after RETRY, run or not
broken.add("a")
c2.forget("a")
c2.want("a")
k, _, ok = c2.step(now=MON + 100)
check("Tidal failing, no answer kept before: marked failed", k == "a" and not ok and c2.get("a").get("err"))
check("failed: not again at once", "a" not in c2.due(now=MON + 160))
check("failed: again after an hour, between runs", c2.due(now=MON + 100 + topcache.RETRY) == ["a"])
broken.clear()
c2.step(now=MON + 100 + topcache.RETRY)
check("then answered", c2.get("a").get("aid") == "Ta" and not c2.get("a").get("err"))

# (audit 18 Dec) a re-ask that fails keeps the good answer from before: the failure and its retry are noted beside it
NEXT = topcache.next_run(c2._d["ran"])                  # (the Monday after: every artist asked again)
good = c2.get("a")
broken.update(lib)
check("the next weekly run starts, everyone due", c2.due(now=NEXT)[:1] == ["a"] and c2.running() == NEXT)
k, _, ok = c2.step(now=NEXT + 1)
e = c2.get("a")
check("a failed re-ask: the earlier answer is kept (not replaced by the error)",
      k == "a" and not ok and not e.get("err") and e.get("aid") == "Ta" and e.get("top") == good["top"] and e["at"] == good["at"], str(e))
check("... with the failure and when it was tried noted beside it", e.get("failed") == "Tidal out of reach" and e.get("tried") == NEXT + 1)
check("... the run goes on to the next artist, not the same one again", c2.due(now=NEXT + 2)[0] != "a" and "a" not in c2.due(now=NEXT + 2))
check("... and it's asked again after an hour", "a" in c2.due(now=NEXT + 1 + topcache.RETRY))
c2._save(force=True)
e5 = topcache.TopCache(path, refresh, lambda: list(lib)).get("a")
check("... kept so across a restart", e5.get("aid") == "Ta" and e5.get("failed") and e5.get("tried") == NEXT + 1)
broken.clear()
c2.one("a", now=NEXT + 1 + topcache.RETRY)
e = c2.get("a")
check("answered again: the new answer, nothing of the failure left", e.get("aid") == "Ta" and "failed" not in e and "tried" not in e
      and e["at"] == NEXT + 1 + topcache.RETRY)
while c2.step(now=NEXT + 2 * topcache.RETRY)[0]:
    pass
check("the run finishes", c2.running() is None)

# a file from before the weekly run (artists, no "ran"): what it has counts as the first run's, and it goes on
import json  # noqa: E402
path4 = os.path.join(tmp, "old.json")
with open(path4, "w") as f:
    json.dump({"artists": {"a": {"aid": "Ta", "at": T0}, "b": {"aid": "Tb", "at": T0 + 5}}}, f)
c4 = topcache.TopCache(path4, refresh, lambda: ["a", "b", "c", "d"])
check("an old file: its first run goes on with the ones it hasn't", c4.running() == T0 and c4.due(now=T0 + 99) == ["c", "d"])

# an artist gone from the library: their answer dropped
lib.remove("b")
c2.due(now=MON + 5000)
check("gone from the library: dropped", c2.get("b") is None)
c2.want("zz")
c2.step(now=MON + 5001)
check("opened then gone: nothing kept, not waiting", c2.get("zz") is None and not c2.waiting("zz"))
check("forget all", (c2.forget(), c2.get("a"))[1] is None)
open(path, "w").write("{broken")
c3 = topcache.TopCache(path, refresh, lambda: lib)       # (jsonstore: the copy before it, else empty)
check("a damaged file: still starts, and answers", isinstance(c3.due(now=T0), list) and c3.step(now=T0)[2])

print(f"\n{'ALL PASS' if not fails else f'{fails} FAILED'}")
sys.exit(1 if fails else 0)
