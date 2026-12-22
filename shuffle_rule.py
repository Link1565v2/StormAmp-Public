"""A playlist's Shuffle Settings: the order it plays in when it's started shuffled (20 Nov 2026).

The same rule as static/shuffle.js (the web screens and the TV) and the Android app's ShuffleRule.kt,
line for line: see shuffle.js for what the settings are and how the order is made. The server uses
this one when Home Assistant or another device starts a playlist shuffled (app.py _remote_play).
tests/check_shuffle.py runs the same cases through all three and wants the same answers.
"""
import math
import random
import time

COUNT = {"more": 2, "much": 4, "less": 1, "never": 0}
LEVELS = ("more", "much", "less", "never")
WITHIN = {"d7": ("days", 7), "d30": ("days", 30), "d90": ("days", 90), "d365": ("days", 365),
          "n10": ("count", 10), "n25": ("count", 25), "n50": ("count", 50), "n100": ("count", 100)}


# What's trimmed off a name's ends: the same set in shuffle.js and ShuffleRule.kt (each language's own trim differed:
# a tag starting with a byte-order mark matched an artist's level here and not there: audit 2026-12-11, 34)
TRIM = ("\t\n\x0b\x0c\r \x1c\x1d\x1e\x1f\x85\xa0\u1680\u2000\u2001\u2002\u2003\u2004\u2005\u2006\u2007"
        "\u2008\u2009\u200a\u2028\u2029\u202f\u205f\u3000\ufeff")


def norm(s):
    return str("" if s is None else s).strip(TRIM).lower()


def _key(t):
    rk = t.get("ratingKey") if isinstance(t, dict) else None
    return "" if rk is None else str(rk)


def empty(s):
    """No settings that change anything (then a playlist shuffles exactly as it did before them)."""
    return not s or not (s.get("song") or s.get("artist") or s.get("recent") or s.get("songs") or s.get("artists"))


def level(t, s):
    """A track's level: its own, else its artist's, else ''."""
    songs, k = s.get("songs") or {}, _key(t)
    if k in songs and songs[k] in COUNT:
        return songs[k]
    arts = {norm(n): v for n, v in (s.get("artists") or {}).items() if v in COUNT}
    return arts.get(norm(t.get("artist")), "")


def _fisher_yates(a, rand):
    a = list(a)
    for i in range(len(a) - 1, 0, -1):
        j = math.floor(rand() * (i + 1))
        a[i], a[j] = a[j], a[i]
    return a


def order(tracks, s, rand=None, start=-1, now=None):
    """The playing order, as indexes into tracks (a song played More Often comes up more than once).
    now: seconds since 1970, for "added in the last so many days" (the tests give one)."""
    n = len(tracks)
    rand = rand or random.random
    now = time.time() if now is None else now
    start = -1 if start is None else start
    if not n:
        return []
    if empty(s):                                   # (as before: player.js shuffleAround)
        at = start if 0 <= start < n else math.floor(rand() * n)
        return [at] + _fisher_yates([i for i in range(n) if i != at], rand)
    lv = [level(t, s) for t in tracks]
    c = [COUNT[x] if x else 1 for x in lv]
    if not sum(c):                                 # (every song Never: the levels don't count)
        lv, c = [""] * n, [1] * n
    f, fresh = [1.0] * n, []
    if s.get("recent") in ("library", "playlist"):   # (Recently Added First: as shuffle.js)
        def added(i):
            try:
                return float(tracks[i].get("addedAt") or 0)
            except (TypeError, ValueError):
                return 0.0
        if s["recent"] == "library":
            by = sorted(range(n), key=lambda i: (-added(i), -i))
        else:
            by = list(range(n - 1, -1, -1))
        w = WITHIN.get(s.get("recentWithin")) if isinstance(s.get("recentWithin"), str) else None
        fresh = by
        if w and w[0] == "days" and s["recent"] == "library":
            fresh = [i for i in by if added(i) >= now - w[1] * 86400]
        elif w and w[0] == "count":
            fresh = by[:w[1]]
        if len(fresh) == n:
            if n > 1:
                for k, i in enumerate(by):
                    f[i] = 0.25 + 0.75 * (k / (n - 1))
        else:
            for k, i in enumerate(fresh):
                f[i] = 0.25 + 0.75 * (k / len(fresh))
    first = start if 0 <= start < n else -1
    if first < 0 and s.get("song"):
        first = next((i for i, t in enumerate(tracks) if _key(t) == str(s["song"])), -1)
    if first < 0 and s.get("recentFirst") is True:
        first = next((i for i in fresh if c[i] > 0), -1)
    if first < 0 and s.get("artist"):
        fa = norm(s["artist"])
        theirs = [i for i, t in enumerate(tracks) if norm(t.get("artist")) == fa]
        mine = [i for i in theirs if c[i] > 0] or theirs
        if mine:
            first = mine[math.floor(rand() * len(mine))]
    fa = norm(s.get("artist")) if s.get("artist") and s.get("artistAll") is True else None
    after = [1 if fa is not None and norm(t.get("artist")) != fa else 0 for t in tracks]   # (All Their Songs First)
    items, seq = [], 0
    for i in range(n):
        for j in range(c[i]):
            if i == first and j == 0:
                continue
            u = rand()
            place = math.sqrt(u) if lv[i] == "less" else (j + u) / c[i]
            items.append((place * f[i] + after[i], seq, i))
            seq += 1
    items.sort()
    out = ([first] if first >= 0 else []) + [i for _, _, i in items]
    for k in range(1, len(out)):                   # (never the same song twice in a row: as shuffle.js)
        if out[k] != out[k - 1]:
            continue
        x = out[k]
        j = next((j for j in range(k + 1, len(out)) if out[j] != x), None)
        if j is not None:
            out[k], out[j] = out[j], x
            continue
        out.pop(k)
        p = next((p for p in range(1, len(out) + 1) if out[p - 1] != x and (p == len(out) or out[p] != x)), k)
        out.insert(p, x)
    return out


def bump(queue, at, s):
    """The favourite already playing when its ★ is pressed (22 Nov 2026): the Favourite Song bumped to now
    playing, then one of the Favourite Artist's straight after it (or to now playing). As shuffle.js bump(),
    line for line: None for no change, else {"order", "at", "moves": [[from, to], ...]}."""
    n, cur, moves = len(queue), at, []
    if not s or not n or not (0 <= at < n) or not (s.get("song") or s.get("artist")):
        return None
    out = list(range(n))

    def find(frm, skip, ok):
        for k in range(n):
            p = (frm + k) % n
            if p != skip and ok(queue[out[p]]):
                return p
        return -1

    def move(p, to):
        out.insert(to, out.pop(p))
        moves.append([p, to])

    def is_song(t):
        return _key(t) == str(s.get("song"))
    if s.get("song") and not is_song(queue[out[cur]]):
        p = find(cur + 1, cur, is_song)
        if p >= 0:
            to = cur - 1 if p < cur else cur
            move(p, to)
            cur = to
    if s.get("artist"):
        fa = norm(s["artist"])
        here = bool(s.get("song")) and is_song(queue[out[cur]])
        slot = cur + 1 if here else cur

        def theirs(t):
            return norm(t.get("artist") if isinstance(t, dict) else None) == fa
        if not (slot < n and theirs(queue[out[slot]])):
            skip = cur if here else -1
            q = find(slot % n, skip, lambda t: theirs(t) and level(t, s) != "never")
            if q < 0:
                q = find(slot % n, skip, theirs)
            if q >= 0:
                dest = slot - 1 if q < slot else slot
                if not here:
                    cur = dest
                elif q < cur:
                    cur -= 1
                move(q, dest)
    return {"order": out, "at": cur, "moves": moves} if moves else None


def seeded(seed):
    """mulberry32, as shuffle.js has it: the same numbers in JavaScript, Kotlin and Python (for the tests)."""
    st = [seed & 0xFFFFFFFF]
    M = 0xFFFFFFFF

    def rand():
        st[0] = (st[0] + 0x6D2B79F5) & M
        t = st[0]
        t = ((t ^ (t >> 15)) * (t | 1)) & M
        t = (t ^ ((t + (((t ^ (t >> 7)) * (t | 61)) & M)) & M)) & M
        return ((t ^ (t >> 14)) & M) / 4294967296
    return rand
