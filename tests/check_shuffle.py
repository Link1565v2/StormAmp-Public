r"""A playlist's Shuffle Settings (20 Nov 2026): one rule, the same on every player.

Stand-ins only: no Plex, no network, no browser. The rule is written three times - static/shuffle.js (the
web screens and the TV), shuffle_rule.py (the server: Home Assistant and remotes starting a playlist) and
android .../ShuffleRule.kt (Android Auto and the watch) - and these cases go through each with the same
seeded numbers (mulberry32, in all three), wanting the same order to the last song:

- JavaScript (node, check_shuffle.js) and Python here, every case. With no node it fails, unless
  STORMAMP_ALLOW_NO_NODE=1 (then it says so and leaves the JavaScript side out).
- Kotlin: the cases and the answers are written into android/app/src/androidTest/.../ShuffleRuleCases.kt,
  which ShuffleRuleTest runs on a phone or the emulator (gradlew connectedDebugAndroidTest). This checks
  that file is up to date; `python tests\check_shuffle.py --write` writes it again after a change here.

Then what the settings are meant to do, over many seeded shuffles:
- no settings: exactly the order the old player.js gave with the same numbers (and player.js still has it);
- the Favourite Song always first, and before the Favourite Artist; the artist's songs share first place;
- per pass: More Often twice, Much More Often four times, Never not at all, a song's own level over its
  artist's; weighted songs come up sooner on average, Less Often later; never the same song twice in a row;
- Recently Added First: the newest (by library date, or by place in the playlist) come up sooner;
- the server keeps them per person and playlist, refuses phone songs and bad levels, and Reset (null)
  clears just that playlist's.

And ★ Play Favourite with the favourite already playing (bump, 22 Nov 2026), through all three as above:
- no Favourite Song or Artist (no settings, or only levels or Recently Added First): no change, wherever the
  queue is, so ★ is exactly as before (carrying on, "already playing");
- the Favourite Song bumped to now playing and the rest pushed down, the song that was playing next; one of
  the Favourite Artist's straight after it (or to now playing); the rest in the order they were; nothing
  moved that's in its place already; the moves (as Android's moveMediaItem) make the same order.
"""
import json
import os
import shutil
import subprocess
import sys
import tempfile

HERE = os.path.dirname(os.path.abspath(__file__))
ROOT = os.path.dirname(HERE)
sys.path.insert(0, ROOT)
import shuffle_rule as R  # noqa: E402
from auth import Prefs  # noqa: E402

KT = os.path.join(ROOT, "android", "app", "src", "androidTest", "java", "io", "github", "stormamp", "ShuffleRuleCases.kt")
# (the same cases for ShuffleRuleJvmTest, a plain JVM test this check runs: audit 2026-11-27, M22)
CASES_JSON = os.path.join(ROOT, "android", "app", "src", "test", "resources", "shuffle-cases.json")
# player.js's shuffle before Shuffle Settings (still what turning shuffle on part way through a queue does)
OLD = ("const shuffled = (a) => { a = a.slice(); for (let i = a.length - 1; i > 0; i--) { const j = Math.floor(Math.random() * (i + 1)); [a[i], a[j]] = [a[j], a[i]]; } return a; };\n"
       "function shuffleAround(tracks, i) { return [tracks[i], ...shuffled(tracks.filter((_, k) => k !== i))]; }")

fails = []


def check(ok, what):
    print(("PASS  " if ok else "FAIL  ") + what)
    if not ok:
        fails.append(what)


def tracks(n, artists=("Alpha", "Beta", "Gamma"), added=True):
    return [{"ratingKey": str(1000 + i), "title": f"Song {i}", "artist": artists[i % len(artists)],
             **({"addedAt": 1700000000 + ((i * 37) % n) * 86400} if added else {})} for i in range(n)]


NOW = 1700000000 + 20 * 86400   # ("now" for the cases: tracks() were added 0 to n - 1 days after 1700000000)


def cases():
    t12, t30 = tracks(12), tracks(30, ("Alpha", "Beta", "gamma ", "Delta", "Eps"))
    t30[5].pop("addedAt"); t30[6]["artist"] = None
    sets = [
        None, {},
        {"song": "1005"},
        {"song": "9999"},                                           # (not in it any more)
        {"artist": "beta"},
        {"song": "1004", "artist": "Gamma"},
        {"song": "9999", "artist": "Gamma"},
        {"songs": {"1001": "much", "1002": "never", "1003": "less"}, "artists": {"Gamma": "more"}},
        {"artists": {"Alpha": "much", "Beta": "never"}, "songs": {"1003": "more"}},
        {"recent": "library"},
        {"recent": "playlist", "artists": {"alpha": "less"}},
        {"recent": "library", "song": "1007", "songs": {"1007": "much", "1008": "more"}},
        {"artists": {"Alpha": "never", "Beta": "never", "Gamma": "never", "Delta": "never", "Eps": "never"}},
        {"artist": "Alpha", "artists": {"alpha": "never"}},
        {"artist": "beta", "artistAll": True},
        {"song": "1004", "artist": "Gamma", "artistAll": True, "songs": {"1001": "much"}, "recent": "library"},
        {"artist": "Alpha", "artistAll": True, "artists": {"alpha": "never"}},
        {"artistAll": True},
        {"recent": "library", "recentWithin": "d7"},
        {"recent": "library", "recentWithin": "d30", "recentFirst": True},
        {"recent": "library", "recentWithin": "d365", "recentFirst": True, "song": "1003"},
        {"recent": "playlist", "recentWithin": "n10", "recentFirst": True, "artist": "Beta"},
        {"recent": "playlist", "recentWithin": "d7"},
        {"recent": "library", "recentWithin": "n25", "songs": {"1011": "never"}, "recentFirst": True},
        {"recentFirst": True, "recentWithin": "n10"},
        {"songs": {"1000": "bogus"}},
    ]
    out = []
    for ts in (t12, t30, tracks(1), []):
        for s in sets:
            for seed in (1, 7, 42, 2026, 99999):
                out.append({"tracks": ts, "s": s, "seed": seed, "start": -1, "now": NOW})
            out.append({"tracks": ts, "s": s, "seed": 5, "start": min(3, len(ts) - 1) if ts else -1, "now": NOW})
    # names with odd characters at their ends, which each language's own trim took off differently (audit 2026-12-11,
    # 34): a byte-order mark (Python and Kotlin kept it), a unit separator (JavaScript kept it), a no-break space,
    # and the same in the settings' names
    odd = tracks(12, ("\ufeffBeta", "Alpha", "Gamma\u00a0", "\x1fDelta", "\u3000Eps\u2028"))
    for s in ({"artists": {"Beta": "never", "delta": "much"}}, {"artists": {"gamma": "more", "eps": "never"}},
              {"artist": "beta", "artistAll": True}, {"artist": "Delta"}, {"artist": "\ufeffAlpha", "artists": {"\x1fbeta\ufeff": "more"}}):
        for seed in (1, 7, 42):
            out.append({"tracks": odd, "s": s, "seed": seed, "start": -1, "now": NOW})
    return out


def bump_cases():
    t12, t30 = tracks(12), tracks(30, ("Alpha", "Beta", "gamma ", "Delta", "Eps"))
    t30[6]["artist"] = None
    weighted = {"songs": {"1001": "much", "1002": "never"}, "artists": {"Gamma": "more"}}
    shuffled = [t30[i] for i in R.order(t30, weighted, R.seeded(3), -1, NOW)]   # (a queue as ★ would have made it)
    sets = [
        None, {}, weighted, {"recent": "library", "recentFirst": True}, {"artistAll": True},
        {"song": "1005"}, {"song": "1000"}, {"song": "9999"}, {"song": "1001"},
        {"artist": "beta"}, {"artist": "Gamma", "artistAll": True}, {"artist": "Nobody"},
        {"artist": "Beta", "artists": {"beta": "never"}}, {"artist": "Beta", "songs": {"1001": "never", "1004": "never"}},
        {"song": "1004", "artist": "Gamma"}, {"song": "1005", "artist": "Gamma"}, {"song": "9999", "artist": "Alpha"},
        {"song": "1006", "artist": "gamma", "songs": {"1001": "much"}},
    ]
    out = []
    for q in (t12, t30, shuffled, tracks(1), tracks(2)):
        for at in sorted({0, 1, 4, 5, len(q) - 1}):
            if at < len(q):
                for st in sets:
                    out.append({"queue": q, "at": at, "s": st})
    return out


def node(job):
    exe = shutil.which("node")
    if not exe:
        return None
    r = subprocess.run([exe, os.path.join(HERE, "check_shuffle.js")], input=json.dumps(job), capture_output=True,
                       text=True, encoding="utf-8", timeout=120)
    if r.returncode:
        print(r.stdout, r.stderr)
        raise SystemExit("FAIL  check_shuffle.js didn't run")
    return json.loads(r.stdout)


def cases_json(cs, answers, bs=(), bumped=()):
    # {"lists": [[ratingKey, artist, addedAt], ...] each, "cases": [{t: list, s, seed, start, want}]}: each
    # playlist once, and in pieces (a Kotlin string constant can't be over 64 KB)
    lists, cases_out = [], []
    for c, a in zip(cs, answers):
        slim = [[x.get("ratingKey"), x.get("artist"), x.get("addedAt")] for x in c["tracks"]]
        if slim not in lists:
            lists.append(slim)
        cases_out.append({"t": lists.index(slim), "s": c["s"], "seed": c["seed"], "start": c["start"], "now": c["now"], "want": a})
    bumps_out = []
    for b, a in zip(bs, bumped):
        slim = [[x.get("ratingKey"), x.get("artist"), x.get("addedAt")] for x in b["queue"]]
        if slim not in lists:
            lists.append(slim)
        bumps_out.append({"t": lists.index(slim), "at": b["at"], "s": b["s"], "want": a})
    return json.dumps({"lists": lists, "cases": cases_out, "bumps": bumps_out}, separators=(",", ":"))


def kotlin_file(cs, answers, bs=(), bumped=()):
    data = cases_json(cs, answers, bs, bumped)
    chunks = [data[i:i + 1500] for i in range(0, len(data), 1500)]
    esc = lambda c: c.replace("\\", "\\\\").replace('"', '\\"').replace("$", "\\$")  # noqa: E731
    body = ",\n".join(f'        "{esc(c)}"' for c in chunks)
    return ("package io.github.stormamp\n\n"
            "// Written by tests/check_shuffle.py (python tests\\check_shuffle.py --write): the shared Shuffle Settings cases\n"
            "// and the order shuffle.js and shuffle_rule.py give for each. ShuffleRuleTest wants the same from ShuffleRule.kt.\n"
            "object ShuffleRuleCases {\n    val JSON: String get() = listOf(\n" + body + ",\n    ).joinToString(\"\")\n}\n")


def jvm_test():
    """ShuffleRule.kt itself, on this PC's JVM (ShuffleRuleJvmTest): no phone needed. Fails with no Android Studio
    Java here, unless STORMAMP_ALLOW_NO_JAVA=1 (as check_queuefill.py)."""
    java = os.environ.get("JAVA_HOME") or ""
    if not java or not os.path.exists(os.path.join(java, "bin", "java.exe" if os.name == "nt" else "java")):
        java = next((d for d in [r"C:\Program Files\Android\Android Studio\jbr"] if os.path.exists(os.path.join(d, "bin", "java.exe"))), "")
    android = os.path.join(ROOT, "android")
    gradlew = os.path.join(android, "gradlew.bat" if os.name == "nt" else "gradlew")
    if not java or not os.path.exists(gradlew):
        if os.environ.get("STORMAMP_ALLOW_NO_JAVA") == "1":
            print("SKIP  no Android Studio Java here: ShuffleRule.kt not run (STORMAMP_ALLOW_NO_JAVA=1)")
            return
        check(False, "no Android Studio Java here: ShuffleRule.kt can't be run (set STORMAMP_ALLOW_NO_JAVA=1 to skip it)")
        return
    res = os.path.join(android, "app", "build", "test-results", "testDebugUnitTest", "TEST-io.github.stormamp.ShuffleRuleJvmTest.xml")
    if os.path.exists(res):
        os.remove(res)                     # (so an old result can't pass for a new run)
    try:
        # (:app: only: the watch app's module has JVM tests of its own now, and none of them is this one)
        g = subprocess.run([gradlew, "--offline", "-q", ":app:testDebugUnitTest", "--tests", "io.github.stormamp.ShuffleRuleJvmTest"], cwd=android,
                           env=dict(os.environ, JAVA_HOME=java), capture_output=True, text=True, encoding="utf-8", errors="replace",
                           timeout=300, shell=os.name == "nt")
    except subprocess.TimeoutExpired:
        check(False, "ShuffleRuleJvmTest took more than 5 minutes")
        return
    xml = open(res, encoding="utf-8").read() if os.path.exists(res) else ""
    ok = not g.returncode and 'tests="2"' in xml and 'failures="0"' in xml and 'errors="0"' in xml
    if not ok:
        print(((g.stdout or "") + (g.stderr or ""))[-3000:])
    check(ok, "ShuffleRule.kt (Android Auto, the watch) gives the same order and Play Favourite moves as shuffle.js and shuffle_rule.py,"
              " run on this PC (ShuffleRuleJvmTest, 2 tests)")


def main():
    cs = cases()
    py = [R.order(c["tracks"], c["s"], R.seeded(c["seed"]), c["start"], c["now"]) for c in cs]
    many_tracks = tracks(20, ("Alpha", "Beta", "Gamma", "Delta"))
    many_s = {"songs": {"1001": "much", "1002": "never", "1003": "less"}, "artists": {"Gamma": "more"}, "recent": "playlist"}
    bs = bump_cases()
    py_b = [R.bump(b["queue"], b["at"], b["s"]) for b in bs]
    js = node({"cases": cs, "old": OLD, "many": {"tracks": many_tracks, "s": many_s, "n": 300}, "bumps": bs})
    if js is None:
        if os.environ.get("STORMAMP_ALLOW_NO_NODE") == "1":
            print("SKIP  no node on this machine: the JavaScript side isn't compared (STORMAMP_ALLOW_NO_NODE=1)")
        else:
            check(False, "no node on this machine: shuffle.js can't be compared (install Node.js, or set "
                  "STORMAMP_ALLOW_NO_NODE=1 to skip it)")
    else:
        bad = [k for k in range(len(cs)) if js["orders"][k] != py[k]]
        check(not bad, f"shuffle.js and shuffle_rule.py give the same order in all {len(cs)} cases"
              + (f" (not case {bad[0]}: {cs[bad[0]]['s']}, seed {cs[bad[0]]['seed']})" if bad else ""))
        py_many = [R.order(many_tracks, many_s, R.seeded(seed), -1) for seed in range(1, 301)]
        check(js["many"] == py_many, "and in 300 more shuffles of a weighted playlist")
        bad = [k for k in range(len(bs)) if js["bumps"][k] != py_b[k]]
        check(not bad, f"...and bump the queue the same way in all {len(bs)} cases of the favourite already playing"
              + (f" (not case {bad[0]}: {bs[bad[0]]['s']}, at {bs[bad[0]]['at']})" if bad else ""))
        olds = [(k, o) for k, o in enumerate(js["old"]) if o is not None]
        check(olds and all(py[k] == o for k, o in olds),
              f"with no settings, the order is exactly the old player.js's with the same numbers ({len(olds)} cases)")
    with open(os.path.join(ROOT, "static", "player.js"), encoding="utf-8") as f:
        pj = f.read()
    check(all(line in pj for line in OLD.split("\n")), "player.js still shuffles a queue part way through as before")

    want = kotlin_file(cs, py, bs, py_b)
    if "--write" in sys.argv:
        with open(KT, "w", encoding="utf-8", newline="\n") as f:
            f.write(want)
        print(f"wrote {KT}")
    try:
        with open(KT, encoding="utf-8") as f:
            have = f.read()
    except OSError:
        have = ""
    check(have == want, "ShuffleRuleCases.kt (the Kotlin test's cases) is up to date"
          + ("" if have == want else ": run python tests\\check_shuffle.py --write"))
    want_json = cases_json(cs, py, bs, py_b) + "\n"
    if "--write" in sys.argv:
        os.makedirs(os.path.dirname(CASES_JSON), exist_ok=True)
        with open(CASES_JSON, "w", encoding="utf-8", newline="\n") as f:
            f.write(want_json)
        print(f"wrote {CASES_JSON}")
    try:
        with open(CASES_JSON, encoding="utf-8") as f:
            have_json = f.read()
    except OSError:
        have_json = ""
    check(have_json == want_json, "shuffle-cases.json (the JVM test's cases) is up to date"
          + ("" if have_json == want_json else ": run python tests\\check_shuffle.py --write"))
    jvm_test()

    # ---- what the settings are meant to do (Python's: the same as the others, above)
    N = 3000
    t = tracks(20, ("Alpha", "Beta", "Gamma", "Delta"))

    def run(s, n=N):
        return [R.order(t, s, R.seeded(seed), -1) for seed in range(1, n + 1)]

    o = run({"song": "1005"})
    check(all(x[0] == 5 and x.count(5) == 1 and sorted(x) == list(range(20)) for x in o),
          "the Favourite Song is always first, and every song still plays once")
    o = run({"song": "1005", "artist": "Beta"})
    check(all(x[0] == 5 for x in o), "the Favourite Song goes before the Favourite Artist")
    o = run({"artist": "Beta"})
    firsts = [x[0] for x in o]
    beta = [i for i in range(20) if t[i]["artist"] == "Beta"]
    shares = [firsts.count(i) / N for i in beta]
    check(all(f in beta for f in firsts) and all(0.15 < s < 0.35 for s in shares),
          f"a Favourite Artist's song is always first, theirs about equally ({', '.join(f'{s:.2f}' for s in shares)})")
    o = run({"song": "9999", "artist": "Beta"})
    check(all(x[0] in beta for x in o), "a Favourite Song no longer in the playlist: the Favourite Artist goes first")
    o = run({"song": "9999"})
    check(all(sorted(x) == list(range(20)) for x in o), "...and with nothing else set, it's just shuffled")
    o = run({"artist": "Beta", "artistAll": True})
    check(all(sorted(x[:len(beta)]) == beta and sorted(x) == list(range(20)) for x in o),
          "All Their Songs First: every one of the Favourite Artist's songs, then everyone else's")
    # (with one of theirs More Often, its two plays may meet at the end of theirs: then one of the rest goes between)
    o = run({"artist": "Beta", "artistAll": True, "songs": {"1001": "more"}})
    check(all(set(beta) <= set(x[:len(beta) + 2]) and sorted(x) == sorted(list(range(20)) + [1]) for x in o),
          "...their More Often songs among them")
    # Which Songs and Start With the Newest (t: 20 songs, song i added (i * 37) % 20 days after 1700000000)
    day = lambda i: (i * 37) % 20  # noqa: E731
    newest = sorted(range(20), key=lambda i: (-day(i), -i))
    o = [R.order(t, {"recent": "library", "recentFirst": True}, R.seeded(seed), -1, NOW) for seed in range(1, 51)]
    check(all(x[0] == newest[0] for x in o), "Start With the Newest: the newest song in the library is always first")
    o = [R.order(t, {"recent": "library", "recentFirst": True, "song": "1003"}, R.seeded(seed), -1, NOW) for seed in range(1, 51)]
    check(all(x[0] == 3 for x in o), "...but the Favourite Song still goes before it")
    o = [R.order(t, {"recent": "playlist", "recentFirst": True, "songs": {"1019": "never"}}, R.seeded(seed), -1, NOW) for seed in range(1, 51)]
    check(all(x[0] == 18 for x in o), "...the last added to the playlist, if that's the one, and not one Never in Shuffle")
    week = [i for i in range(20) if day(i) >= 13]          # (added in the 7 days before NOW: days 13 to 19)
    o = [R.order(t, {"recent": "library", "recentWithin": "d7"}, R.seeded(seed), -1, NOW) for seed in range(1, N + 1)]
    pos = lambda i: sum(x.index(i) for x in o) / len(o) / 19  # noqa: E731
    new_mean = sum(pos(i) for i in week) / len(week)
    old_mean = sum(pos(i) for i in range(20) if i not in week) / (20 - len(week))
    check(new_mean < 0.4 < 0.5 < old_mean, f"Added in the Last Week: those {len(week)} come up at {new_mean:.2f} on average, the rest at {old_mean:.2f}")
    o = [R.order(t, {"recent": "library", "recentWithin": "d7"}, R.seeded(seed), -1, NOW + 400 * 86400) for seed in range(1, 51)]
    plain = [R.order(t, {"artists": {"Nobody": "more"}}, R.seeded(seed), -1, NOW) for seed in range(1, 51)]
    check(o == plain, "...and with nothing added that week, no song is moved up (the order as with no Recently Added First)")
    o = [R.order(t, {"recent": "playlist", "recentWithin": "n10"}, R.seeded(seed), -1, NOW) for seed in range(1, N + 1)]
    last10 = list(range(10, 20))
    new_mean = sum(pos(i) for i in last10) / 10
    old_mean = sum(pos(i) for i in range(10)) / 10
    check(new_mean < 0.4 < 0.5 < old_mean, f"The Newest 10 (of the playlist): they come up at {new_mean:.2f} on average, the rest at {old_mean:.2f}")
    o = run({"song": "1000", "artist": "Beta", "artistAll": True})
    check(all(x[0] == 0 and sorted(x[1:1 + len(beta)]) == beta for x in o),
          "...after the Favourite Song, when it isn't theirs")

    s = {"songs": {"1001": "much", "1002": "never", "1003": "less", "1006": "less"}, "artists": {"Gamma": "more"}}
    o = run(s)
    gamma = [i for i in range(20) if t[i]["artist"] == "Gamma"]   # 2, 6, 10, 14, 18: 6 is Less Often by its own
    want_count = {i: 1 for i in range(20)}
    want_count.update({1: 4, 2: 0, 3: 1, 6: 1, **{g: 2 for g in gamma if g not in (2, 6)}})
    check(all(all(x.count(i) == c for i, c in want_count.items()) for x in o),
          "each pass: Much More Often 4 times, More Often (an artist's) twice, Never not at all, a song's own level first")
    check(all(all(x[k] != x[k - 1] for k in range(1, len(x))) for x in o), "never the same song twice in a row")
    plain = [i for i in range(20) if want_count[i] == 1 and i not in (3, 6)]

    def mean_first(i):
        return sum(x.index(i) / len(x) for x in o) / len(o)
    m_much, m_more = mean_first(1), sum(mean_first(g) for g in (10, 14, 18)) / 3
    m_plain, m_less = sum(mean_first(i) for i in plain) / len(plain), (mean_first(3) + mean_first(6)) / 2
    check(m_much < m_more < m_plain < m_less,
          f"how soon each first comes up (0 the start, 1 the end): Much More {m_much:.2f}, More {m_more:.2f}, "
          f"the rest {m_plain:.2f}, Less {m_less:.2f}")
    per = sum(len(x) for x in o) / len(o)
    share_much = sum(x.count(1) for x in o) / sum(len(x) for x in o)
    share_plain = sum(x.count(plain[0]) for x in o) / sum(len(x) for x in o)
    check(abs(share_much / share_plain - 4) < 1e-9 and per == sum(want_count.values()),
          f"over a pass of {per:.0f} plays, a Much More Often song plays 4 times as often as the rest")

    for recent, newest, oldest in (("library", None, None), ("playlist", 19, 0)):
        o = run({"recent": recent})
        if recent == "library":
            by = sorted(range(20), key=lambda i: (-t[i]["addedAt"], -i))
            newest, oldest = by[0], by[-1]
        mn = sum(x.index(newest) for x in o) / N / 19
        mo = sum(x.index(oldest) for x in o) / N / 19
        check(mn < 0.25 < 0.4 < mo, f"Recently Added First ({recent}): the newest song comes up at {mn:.2f} on average, the oldest at {mo:.2f}")

    o = run({"artists": {a: "never" for a in ("Alpha", "Beta", "Gamma", "Delta")}}, 200)
    check(all(sorted(x) == list(range(20)) for x in o), "every song Never in Shuffle: the levels don't count (everything plays)")
    check(R.order([], {"song": "1"}, R.seeded(1)) == [] and R.order(t[:1], {"songs": {"1000": "never"}}, R.seeded(1)) == [0],
          "an empty playlist and a one-song one")

    # ---- ★ with the favourite already playing (bump)
    keys = lambda q, o: [q[i]["ratingKey"] for i in o]  # noqa: E731

    def replay(n, moves):                        # (the moves done one by one, as the phone does them)
        o = list(range(n))
        for f_, to in moves:
            o.insert(to, o.pop(f_))
        return o
    none_s = [b for b in bs if not (b["s"] or {}).get("song") and not (b["s"] or {}).get("artist")]
    check(none_s and all(R.bump(b["queue"], b["at"], b["s"]) is None for b in none_s),
          f"no Favourite Song or Artist (none set, or only levels or Recently Added First): the queue isn't changed, "
          f"so Play Favourite carries on as before ({len(none_s)} cases)")
    got = [(b, r) for b, r in zip(bs, py_b) if r]
    check(got and all(sorted(r["order"]) == list(range(len(b["queue"]))) and replay(len(b["queue"]), r["moves"]) == r["order"]
                      for b, r in got),
          f"a bump only moves songs (none added or lost), and its moves make the same order ({len(got)} cases)")
    q = tracks(12)                                  # (Alpha 0 3 6 9, Beta 1 4 7 10, Gamma 2 5 8 11)
    r = R.bump(q, 2, {"song": "1007"})
    check(r and r["at"] == 2 and keys(q, r["order"]) == ["1000", "1001", "1007", "1002", "1003", "1004", "1005", "1006",
                                                         "1008", "1009", "1010", "1011"],
          "the Favourite Song plays now, the song that was playing next, the rest as they were")
    r = R.bump(q, 9, {"song": "1003"})
    check(r and keys(q, r["order"])[r["at"]:r["at"] + 2] == ["1003", "1009"] and r["at"] == 8,
          "...one already played comes round again (repeat): it's moved up to now playing too")
    check(R.bump(q, 7, {"song": "1007"}) is None, "the Favourite Song already playing (and no Favourite Artist): no change")
    r = R.bump(q, 2, {"artist": "Beta"})
    check(r and keys(q, r["order"])[r["at"]:r["at"] + 2] == ["1004", "1002"],
          "a Favourite Artist (no Favourite Song): the next of theirs plays now, the song that was playing next")
    r = R.bump(q, 0, {"song": "1005", "artist": "beta "})
    check(r and keys(q, r["order"])[r["at"]:r["at"] + 3] == ["1005", "1001", "1000"],
          "both: the Favourite Song now, one of the Favourite Artist's next, then the song that was playing")
    check(R.bump(q, 5, {"song": "1005", "artist": "Alpha"}) is None,
          "the Favourite Song playing and one of the Favourite Artist's next already: no change")
    check(R.bump(q, 4, {"artist": "Beta"}) is None, "one of the Favourite Artist's playing already: no change")
    r = R.bump(q, 2, {"artist": "Beta", "songs": {"1004": "never", "1007": "never"}})
    check(r and keys(q, r["order"])[r["at"]] == "1010", "...one of theirs Never in Shuffle is passed over for another")
    check(R.bump(q, 2, {"song": "9999", "artist": "Nobody"}) is None, "a Favourite Song or Artist not in the queue: no change")

    # ---- kept per person on the server
    d = tempfile.mkdtemp()
    try:
        p = Prefs(os.path.join(d, "prefs.json"))
        p.update("u1", {"shuffle": {"123": {"song": "1005", "artist": " Beta ", "songs": {"1001": "much"},
                                             "artists": {"Gamma": "more"}, "recent": "library", "artistAll": True},
                                     "tidal:abc": {"recent": "playlist"}}})
        g = Prefs(os.path.join(d, "prefs.json")).get("u1")["shuffle"]
        check(g.get("123") == {"song": "1005", "artist": "Beta", "songs": {"1001": "much"}, "artists": {"Gamma": "more"},
                               "recent": "library", "artistAll": True} and g.get("tidal:abc") == {"recent": "playlist"},
              "the server keeps a person's Shuffle Settings by playlist (read back from the file)")
        check(p.get("u2")["shuffle"] == {}, "each person's own: someone else has none")
        p.update("u1", {"shuffle": {"123": None}})
        g = p.get("u1")["shuffle"]
        check("123" not in g and g.get("tidal:abc") == {"recent": "playlist"}, "Reset (null) clears that playlist's, and only that one's")
        p.update("u1", {"shuffle": {"tidal:abc": {"songs": {}, "artists": {}}}})
        check(p.get("u1")["shuffle"] == {}, "settings with nothing in them are cleared too")
        refused = 0
        for bad in ({"123": {"song": "lcl_42"}}, {"123": {"songs": {"lcd_7": "more"}}}, {"123": {"songs": {"1": "lots"}}},
                    {"123": {"recent": "yesterday"}}, {"123": {"colour": "red"}}, {"ph-1": {"song": "1"}}, {"123": "more"},
                    {"123": {"artist": ""}}, {"123": {"songs": {str(i): "more" for i in range(2001)}}},
                    {"123": {"artist": "Beta", "artistAll": "yes"}}, {"123": {"recent": "library", "recentWithin": "d2"}},
                    {"123": {"recent": "library", "recentFirst": 1}}):
            try:
                p.update("u1", {"shuffle": bad})
            except ValueError:
                refused += 1
        check(refused == 12 and p.get("u1")["shuffle"] == {},
              f"refused, changing nothing: phone songs, unknown levels and fields, phone playlists, too many ({refused} of 12)")
        p.update("u1", {"shuffle": {"55": {"recent": "library", "recentWithin": "d30", "recentFirst": True},
                                    "56": {"recentWithin": "n10", "recentFirst": True}}})
        g = p.get("u1")["shuffle"]
        check(g.get("55") == {"recent": "library", "recentWithin": "d30", "recentFirst": True} and "56" not in g,
              "Which Songs and Start With the Newest are kept with Recently Added First (and not without it)")
    finally:
        shutil.rmtree(d, ignore_errors=True)

    if fails:
        print(f"\nFAIL  {len(fails)} of the Shuffle Settings checks")
        sys.exit(1)
    print("\nPASS  Shuffle Settings: one rule on every player")


main()
