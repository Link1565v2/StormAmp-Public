"""Search by words, the way people type: each word may be in any of a thing's names (a song's
title, artist or album), in any order, and a word may have a small typo ("linkim parl numb"
finds Linkin Park's Numb). Used by the Library page (browse.py) and the Editor (matcher.py).

Each word of the query matches a word of a name when it's part of that word ("numb" in
"numb", "park" in "parkway"), or, for words of 4 letters or more, when it's that word (or the
start of it, for a word still being typed) with one letter wrong, missing, extra or swapped;
two for words of 8 or more. Names' words run together count too ("acdc" for AC/DC), from
their start only (so "kesha" isn't found in "Rattlesnake Shake").
Typo matches are only looked for when nothing matches without one.

Spelling aside: punctuation and apostrophes don't count ("dont" finds "Don't"), and letters
and symbols standing in for letters read as those letters, as well as as they are: "pink"
finds P!nk, "lolo" LØLØ, "kesha" Ke$ha, "asap" A$AP Rocky.

A query is searched for its first MAX_WORDS different words and MAX_CHARS characters only: each word that's in no
name costs a typo search of its own (about 0.6 s on a 40,000-song library), so a pasted paragraph took tens of seconds
and held every other request back (audit 2026-12-11, item 18). A search also stops as soon as no thing can have the
words still needed.
"""
import re

from matcher import norm

MAX_WORDS = 10              # the most different words of a query searched for (a long title and its artist fit)
MAX_CHARS = 150             # and characters

_LETTERS = str.maketrans({"ø": "o", "Ø": "O", "æ": "ae", "Æ": "Ae", "œ": "oe", "Œ": "Oe", "ß": "ss", "ẞ": "SS",
                          "đ": "d", "Đ": "D", "ł": "l", "Ł": "L", "þ": "th", "Þ": "Th", "ð": "d", "Ð": "D",
                          "ı": "i", "ĸ": "k", "ŋ": "ng", "ʼ": "", "´": "", "`": "", "′": "",
                          # (audit 18 Dec: as static/textfold.js reads them - it lower-cases and takes accents off
                          # before its table, so the capital Ŋ and the accented æ and ø are letters there; here they
                          # were dropped, and the Library's search didn't find what the lists' filters did)
                          "Ŋ": "Ng", "ǣ": "ae", "Ǣ": "Ae", "ǽ": "ae", "Ǽ": "Ae", "ǿ": "o", "Ǿ": "O"})
_L = r"[^\W\d_]"                                       # a letter
_SYMBOLS = [(re.compile(rf"(?<={_L})!(?={_L})"), "i"),               # P!nk
            (re.compile(rf"\$(?={_L})|(?<={_L})\$"), "s"),          # Ke$ha, $wingin', Utter$
            (re.compile(rf"@(?={_L})"), "a")]


def fold(s):
    """s with letters and symbols standing in for letters as those letters (P!nk: Pink)."""
    s = (s or "").translate(_LETTERS)
    for pat, letter in _SYMBOLS:
        s = pat.sub(letter, s)
    return s


def key(s):
    """A name or query as searched: normalised (matcher.norm), with fold's letters."""
    return norm(fold(s))


def _one(a, b):
    """True if a and b (different) are one letter wrong, missing, extra or swapped apart."""
    la, lb = len(a), len(b)
    if la == lb:
        i = 0
        while a[i] == b[i]:
            i += 1
        return a[i + 1:] == b[i + 1:] or (i + 1 < la and a[i] == b[i + 1] and a[i + 1] == b[i] and a[i + 2:] == b[i + 2:])
    if abs(la - lb) != 1:
        return False
    s, l = (a, b) if la < lb else (b, a)
    i = 0
    while i < len(s) and s[i] == l[i]:
        i += 1
    return s[i:] == l[i + 1:]


def _dist(a, b, k):
    """Optimal string alignment distance between a and b if it's at most k, else None."""
    la, lb = len(a), len(b)
    if abs(la - lb) > k:
        return None
    if a == b:
        return 0
    if k == 1 or _one(a, b):
        return 1 if _one(a, b) else None
    prev2, prev = None, list(range(lb + 1))
    for i in range(1, la + 1):
        cur = [i] + [0] * lb
        lo = i
        ai = a[i - 1]
        for j in range(1, lb + 1):
            c = prev[j - 1] + (ai != b[j - 1])
            if prev[j] + 1 < c:
                c = prev[j] + 1
            if cur[j - 1] + 1 < c:
                c = cur[j - 1] + 1
            if prev2 is not None and j > 1 and ai == b[j - 2] and a[i - 2] == b[j - 1] and prev2[j - 2] + 1 < c:
                c = prev2[j - 2] + 1
            cur[j] = c
            if c < lo:
                lo = c
        if lo > k:
            return None
        prev2, prev = prev, cur
    return prev[lb] if prev[lb] <= k else None


def allowed(tok):
    """Typos allowed in a query word."""
    return 0 if len(tok) < 4 else 1 if len(tok) < 8 else 2


def typos(tok, w, k):
    """How many typos (at most k) make tok w, or the start of w (a word still being typed)."""
    best = _dist(tok, w, k)
    if best == 1 or not k:
        return best
    for n in range(max(1, len(tok) - k), min(len(w) - 1, len(tok) + k) + 1):   # the start of w
        c = _dist(tok, w[:n], k)
        if c is not None and (best is None or c < best):
            best = c
            if c == 1:
                break
    return best


class Index:
    """Things to search, each a list of names (as they are: each is found by its normalised
    words, matcher.norm, and by key()'s, so by "P!nk" and "pink" both). The
    first `primary` names are the thing's own name (a song's title), which ranks it higher;
    the names in `second` (a song's artist) rank it next."""

    def __init__(self, docs, primary=1, second=()):
        self.primary = (1 << primary) - 1
        self.second = sum(1 << i for i in second)
        self.own = [key(d[0]) if d else "" for d in docs]
        self.names = [[key(n) for n in d[:primary]] for d in docs]
        self.words = {}                                 # word -> {doc: which names it's in}
        self.glued = set()                              # names' words run together: found only from their start
        real = set()
        for i, names in enumerate(docs):
            for fi, name in enumerate(names):
                if not name:
                    continue
                ws = set()
                for n in {norm(name), key(name)}:
                    nws = n.split()
                    ws.update(nws)
                    real.update(nws)
                    if len(nws) > 1:
                        glued = "".join(nws)            # AC/DC as "acdc"
                        self.glued.add(glued)
                        ws.add(glued)
                for w in ws:
                    m = self.words.setdefault(w, {})
                    m[i] = m.get(i, 0) | (1 << fi)
        self.glued -= real                              # (also a word of its own somewhere)
        # typo candidates: a word's first letter is usually right, else its second
        self.by_letter = {}
        for w in self.words:
            self.by_letter.setdefault(w[0], []).append(w)
            if len(w) > 1:
                self.by_letter.setdefault("+" + w[1], []).append(w)
        self._memo = {}

    def _matches(self, tok, fuzzy):
        """{word: (typos, 1 if only inside the word)} for the words of the names that tok
        matches, with up to `fuzzy` typos."""
        fuzzy = min(fuzzy, allowed(tok))
        key = (tok, fuzzy)
        m = self._memo.get(key)
        if m is not None:
            return m
        if not fuzzy:
            m = {w: (0, not w.startswith(tok)) for w in self.words
                 if (w.startswith(tok) if w in self.glued else tok in w)}
        else:
            m = {}
            cands = set(self.by_letter.get(tok[0], ()))
            if len(tok) >= 6:                           # (a long word: its first letter may be wrong too)
                cands.update(self.by_letter.get("+" + tok[0], ()))       # an extra letter first
                cands.update(self.by_letter.get(tok[1], ()))              # the first missing, or swapped
                cands.update(self.by_letter.get("+" + tok[1], ()))        # the first wrong
            k = fuzzy
            for w in cands:
                if w.startswith(tok) if w in self.glued else tok in w:
                    m[w] = (0, not w.startswith(tok))
                elif len(w) >= len(tok) - k:
                    c = typos(tok, w, k)
                    if c is not None:
                        m[w] = (c, False)
        if len(self._memo) > 400:
            self._memo.clear()
        self._memo[key] = m
        return m

    def find(self, query, typos=None, drop=0, with_missing=False):
        """[(rank key, doc)] for the things with every word of the query, best first: the
        fewest words of the query missing (only with `drop`), the fewest typos (looked for
        only when nothing has none), the fewest words found only inside other words ("let" in
        "Howlett"), the most of the query in the name or `second` (rather than, say, the
        album), the name itself, the most in `second` (a song by the artist typed, not a cover
        naming it), the name starting with the query, the most of the query in the name, the
        shortest name.
        `typos`: only with that many typos a word at most (else the fewest that find any).
        `drop`: how many of the query's words may be missing, for one that isn't in any of a
        thing's names (a featured artist Plex doesn't list): only the things with the most of
        the query are given, so one such word no longer hides every result.
        `with_missing`: (rank key, doc, the query's words that are missing) instead."""
        q = key((query or "")[:MAX_CHARS])
        toks = list(dict.fromkeys(q.split()))
        if not toks:
            return []
        if len(toks) > MAX_WORDS:                       # (the rest isn't searched for: item 18)
            toks = toks[:MAX_WORDS]
            q = " ".join(toks)
        if typos is not None:                           # (just with that many typos a word at most)
            return self._find(q, toks, typos, drop, with_missing)
        out = self._find(q, toks, 0, drop, with_missing)
        for k in range(1, max(allowed(t) for t in toks) + 1):   # (one typo a word first: quicker, and likelier)
            if out:
                break
            out = self._find(q, toks, k, drop, with_missing)
        return out

    def _find(self, q, toks, fuzzy, drop=0, with_missing=False):
        per = []
        alive, had = None, {}                           # (to stop early: see below)
        for i, tok in enumerate(toks):
            best = {}                                   # doc -> [(typos, inside a word), the names it's in so]
            for w, c in self._matches(tok, fuzzy).items():
                for d, mask in self.words[w].items():
                    b = best.get(d)
                    if b is None or c < b[0]:
                        best[d] = [c, mask]
                    elif c == b[0]:
                        b[1] |= mask
            if not best and not drop:
                return []
            per.append(best)
            # (stopped as soon as nothing can have the words still needed: every word's typo search is the
            # cost, so a query no song has is given up after a word or two, not all of them. Item 18)
            if not drop:
                alive = set(best) if alive is None else alive & best.keys()
                if not alive:
                    return []
            else:
                for d in best:
                    had[d] = had.get(d, 0) + 1
                if i + 1 > drop and not any(i + 1 - n <= drop for n in had.values()):
                    return []                           # (each thing is missing more than `drop` words already)
        if drop:
            # the things with the most of the query (all but `drop` of its words at least, and
            # one at least): a word none of them has doesn't hide the rest of the query's results
            # (and one of the words it has is a real one: 3 letters or more, a word of its own or the
            # start of one - not "e" found inside every other name, which would give the whole library)
            counts, firm = {}, set()
            for tok, b in zip(toks, per):
                for d, (c, _mask) in b.items():
                    counts[d] = counts.get(d, 0) + 1
                    if len(tok) >= 3 and not c[1]:
                        firm.add(d)
            counts = {d: n for d, n in counts.items() if d in firm}
            most = max(counts.values(), default=0)
            if most < max(1, len(toks) - drop):
                return []
            docs = {d for d, n in counts.items() if n == most}
        else:
            docs = set(min(per, key=len))
            for b in per:
                docs &= b.keys()
                if not docs:
                    return []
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
                own += bool(mask & self.primary)
                sec += bool(mask & self.second)
                strong += bool(mask & (self.primary | self.second))
            names = self.names[d]
            starts = 0 if any(n.startswith(q) for n in names) else 1
            rank = (len(missing), cost, inside, -strong, q not in names, -sec, starts, -own, len(self.own[d]))
            out.append((rank, d, tuple(missing)) if with_missing else (rank, d))
        return out


def best(rows, query, names):
    """The rows with every word of the query in names(row) (the first: its title), best first (Index.find): searching
    within one artist (2026-12-27). A query with nothing key() keeps (Japanese, say) is looked for as it's written."""
    if not key(query or ""):
        q = " ".join(str(query or "").casefold().split())
        return [r for r in rows if q and any(q in str(n or "").casefold() for n in names(r))]
    return [rows[h[1]] for h in sorted(Index([names(r) for r in rows]).find(query), key=lambda h: h[0])]
