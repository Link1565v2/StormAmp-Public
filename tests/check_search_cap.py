"""Library search can't be made to run for tens of seconds by a long query (audit 2026-12-11, item 18).

    python tests\\check_search_cap.py           (about a minute: builds a made-up 40,000-song library)

The reviewer's numbers before the fix: 60 made-up words took 37 s on this library, 20 words 13 s, holding every other
request back. Now the query is capped (textsearch.MAX_WORDS words, MAX_CHARS characters) and a search stops as soon as
no song can have the words still needed. Each long query here must answer within LIMIT seconds, and ordinary searches
(a song's own words, with a typo, with one word that isn't anywhere) must still find the song.
"""
import os
import random
import string
import sys
import time

sys.path.insert(0, os.path.dirname(os.path.dirname(os.path.abspath(__file__))))
import browse  # noqa: E402
import textsearch  # noqa: E402

LIMIT = 4.0
fails = []


def ok(cond, what):
    print(("ok   " if cond else "FAIL ") + what, flush=True)
    if not cond:
        fails.append(what)


def main():
    rnd = random.Random(1)

    def word():
        return "".join(rnd.choice(string.ascii_lowercase) for _ in range(rnd.randint(3, 10)))

    vocab = [word() for _ in range(20000)]
    artists = [{"key": f"a{i}", "title": " ".join(rnd.choice(vocab) for _ in range(2)), "sort": "x"} for i in range(1500)]
    albums, tracks = [], []
    for i in range(4000):
        a = rnd.choice(artists)
        albums.append({"key": f"al{i}", "title": " ".join(rnd.choice(vocab) for _ in range(2)), "artist": a["title"],
                       "artistKey": a["key"]})
        for j in range(10):
            tracks.append({"ratingKey": f"{i}-{j}", "title": " ".join(rnd.choice(vocab) for _ in range(3)),
                           "artist": a["title"], "album": albums[-1]["title"], "albumArtist": a["title"],
                           "albumKey": f"al{i}", "artistKey": a["key"], "track": j + 1})
    t = time.time()
    B = browse.Browser(artists, albums, tracks)
    print(f"made-up library: {len(tracks)} songs, built in {time.time() - t:.1f} s", flush=True)

    def timed(q):
        t = time.time()
        r = B.search(q)
        return time.time() - t, r

    junk = lambda n: " ".join("".join(rnd.choice(string.ascii_lowercase) for _ in range(9)) for _ in range(n))
    real = lambda n: " ".join(rnd.choice([w for w in vocab if len(w) >= 8]) for _ in range(n))
    for what, q in (("60 made-up words (the reviewer's 37 s)", junk(60)),
                    ("20 made-up words", junk(20)),
                    ("one 2,000-letter word", "q" * 2000),
                    ("a 100,000-character paste", junk(10000)),
                    ("30 of the library's own long words, in no song together", real(30)),
                    ("12 of the library's own long words", real(12))):
        secs, r = timed(q)
        ok(secs < LIMIT, f"{what}: {secs:.1f} s (under {LIMIT:.0f} s), totals {r['totals']}")

    # ordinary searches still find the song
    s = tracks[12345]
    words = s["title"].split() + s["artist"].split()
    secs, r = timed(" ".join(words))
    ok(any(x["ratingKey"] == s["ratingKey"] for x in r["tracks"]), f"a song's title and artist find it ({secs:.1f} s)")
    typo = words[0][:-1] + ("a" if words[0][-1] != "a" else "b") if len(words[0]) >= 4 else words[0]
    secs, r = timed(" ".join([typo] + words[1:]))
    ok(any(x["ratingKey"] == s["ratingKey"] for x in r["tracks"]), f"...with a typo ({secs:.1f} s)")
    secs, r = timed(" ".join(words + ["zzzzqqq"]))
    ok(any(x["ratingKey"] == s["ratingKey"] for x in r["tracks"]), f"...with one word that's in no song ({secs:.1f} s)")

    # the cap itself: words past MAX_WORDS (and characters past MAX_CHARS) aren't searched for
    ix = textsearch.Index([["Numb"], ["Faint"]])
    many = "numb " + " ".join(f"w{i}" for i in range(textsearch.MAX_WORDS + 5))
    ok(ix.find(many, drop=1) == [] and ix.find("numb " * 50) != [], "repeated words count once; the cap is on different words")
    ok(textsearch.MAX_WORDS >= 8 and textsearch.MAX_CHARS >= 100, "the cap still leaves room for a long title and its artist")
    long_title = "Theme from Mahogany Do You Know Where You're Going To Diana Ross"
    ix = textsearch.Index([["Theme from Mahogany (Do You Know Where You're Going To)", "Diana Ross"], ["Numb", "Linkin Park"]],
                          second=(1,))
    ok([d for _, d in ix.find(long_title)] == [0], "a long title and its artist still find the song")

    # the early stop gives the same answer as before: compared with the search run word by word, no stop
    rnd2 = random.Random(7)
    small = [[" ".join(rnd2.choice(vocab[:300]) for _ in range(3)), " ".join(rnd2.choice(vocab[:300]) for _ in range(2))]
             for _ in range(800)]
    ix = textsearch.Index(small, second=(1,))
    same = True
    for _ in range(300):
        q = " ".join(rnd2.choice(vocab[:300]) for _ in range(rnd2.randint(1, 4)))
        for drop in (0, 1):
            for k in (0, 1):
                got = sorted(ix.find(q, k, drop, with_missing=True))
                want = sorted(_slow_find(ix, q, k, drop))
                if got != want:
                    same = False
                    print("   differs:", q, k, drop, got[:3], want[:3])
                    break
    ok(same, "stopping early never changes what's found (300 random queries, with and without a word left out)")

    print("\nALL OK" if not fails else f"\n{len(fails)} FAILED")
    return 1 if fails else 0


def _slow_find(ix, query, k, drop):
    """Index._find's answer worked out the long way (every word's matches, then the same rules), for comparing."""
    q = textsearch.key(query)
    toks = list(dict.fromkeys(q.split()))
    per = []
    for tok in toks:
        best = {}
        for w, c in ix._matches(tok, k).items():
            for d, mask in ix.words[w].items():
                b = best.get(d)
                if b is None or c < b[0]:
                    best[d] = [c, mask]
                elif c == b[0]:
                    b[1] |= mask
        per.append(best)
    if drop:
        counts, firm = {}, set()
        for tok, b in zip(toks, per):
            for d, (c, _m) in b.items():
                counts[d] = counts.get(d, 0) + 1
                if len(tok) >= 3 and not c[1]:
                    firm.add(d)
        counts = {d: n for d, n in counts.items() if d in firm}
        most = max(counts.values(), default=0)
        if most < max(1, len(toks) - drop):
            return []
        docs = {d for d, n in counts.items() if n == most}
    else:
        docs = set(per[0]) if per else set()
        for b in per:
            docs &= b.keys()
    out = []
    for d in docs:
        cost = inside = own = sec = strong = 0
        missing = []
        for tok, b in zip(toks, per):
            hit = b.get(d)
            if hit is None:
                missing.append(tok)
                continue
            (c, i), mask = hit
            cost += c
            inside += i
            own += bool(mask & ix.primary)
            sec += bool(mask & ix.second)
            strong += bool(mask & (ix.primary | ix.second))
        names = ix.names[d]
        starts = 0 if any(n.startswith(q) for n in names) else 1
        rank = (len(missing), cost, inside, -strong, q not in names, -sec, starts, -own, len(ix.own[d]))
        out.append((rank, d, tuple(missing)))
    return out


if __name__ == "__main__":
    sys.exit(main())
