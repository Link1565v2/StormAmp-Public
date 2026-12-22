"""Made for you (2026-11-10, the owner's request): radio (more like these: when the queue runs out,
or from a song or an artist), each person's mixes (Daily Mixes, On Repeat, Discover, Rediscover),
and each person's year in review.

Built from the library, Plex's similar artists (its metadata, kept here a month) and everyone's
plays (Plex's play history, kept here in a file and topped up). Not Plex's sonic analysis: the
owner chose not to turn that on. Nothing here writes to Plex; mixes are StormAmp pages only.

The app (app.py) hands it what it needs as functions, so tests can give fakes (tests/check_foryou.py):
    library()     -> {"tracks": {rk: track}, "artists": {key: artist}, "albums": {key: album}}
                     (tracks as Plex lists them: ratingKey, title, artist, artistKey (the album
                     artist's), albumKey, duration; artists: key, title, thumb; albums: key, thumb)
    history(since, after) -> plays newest first: [{"ratingKey", "accountId", "at", "duration"}]
    similar(artist_key)   -> keys of the artists Plex says are like it (in the library), best first
"""
import json
import math
import os
import random
import threading
import time
from collections import Counter, defaultdict
from datetime import date, datetime, timedelta

SESSION_GAP = 30 * 60          # plays further apart than this (by one account): another sitting
SIMILAR_FOR = 30 * 86400       # Plex's similar artists, kept this long
PLAYS_FOR = 10 * 60            # the play history, topped up when older than this


class Plays:
    """Everyone's plays as [at, ratingKey, accountId, duration ms], oldest first; kept in a file,
    topped up from Plex's history (only what's newer than the newest kept)."""

    def __init__(self, path, history):
        self.path, self._history = path, history
        self._lock = threading.Lock()
        self.rows, self.at, self.version = None, 0, 0
        try:
            with open(path, encoding="utf-8") as f:
                self.rows = [tuple(r) for r in json.load(f)]
        except (OSError, ValueError):
            self.rows = None

    def ready(self):
        return self.rows is not None

    def refresh(self, max_age=PLAYS_FOR):
        """Top up from Plex if it's been a while (all of it, the first time). Returns the rows."""
        with self._lock:
            if self.rows is not None and time.time() - self.at < max_age:
                return self.rows
            newest = self.rows[-1][0] if self.rows else None
            got = self._history(0, newest)          # (newest first)
            new = [(int(p["at"]), str(p["ratingKey"]), str(p.get("accountId") or ""), int(p.get("duration") or 0))
                   for p in reversed(got) if p.get("ratingKey")]
            if new or self.rows is None:
                self.rows = (self.rows or []) + new
                self.version += 1
                os.makedirs(os.path.dirname(self.path) or ".", exist_ok=True)
                tmp = self.path + ".tmp"
                with open(tmp, "w", encoding="utf-8") as f:
                    json.dump(self.rows, f, separators=(",", ":"))
                os.replace(tmp, self.path)
            self.at = time.time()
            return self.rows


class Similar:
    """Plex's similar artists for an artist (the library's), kept a month in a file."""

    def __init__(self, path, fetch):
        self.path, self._fetch = path, fetch
        self._lock = threading.Lock()
        try:
            with open(path, encoding="utf-8") as f:
                self._d = json.load(f)
        except (OSError, ValueError):
            self._d = {}

    def get(self, key):
        key = str(key)
        hit = self._d.get(key)
        if hit and time.time() - hit[0] < SIMILAR_FOR:
            return hit[1]
        try:
            got = [str(k) for k in self._fetch(key)]
        except Exception:  # noqa: BLE001  (Plex away: none, this time; asked again next time)
            return hit[1] if hit else []
        with self._lock:
            self._d[key] = [time.time(), got]
            tmp = self.path + ".tmp"
            os.makedirs(os.path.dirname(self.path) or ".", exist_ok=True)
            with open(tmp, "w", encoding="utf-8") as f:
                json.dump(self._d, f)
            os.replace(tmp, self.path)
        return got


class ForYou:
    def __init__(self, library, plays, similar, now=time.time):
        self._library, self.plays, self.similar, self._now = library, plays, similar, now
        self._ix, self._ix_for = None, None
        self._mixes = {}
        self._lock = threading.Lock()

    # ------------------------------------------------------------------ indexes
    def _index(self):
        """What's worked out from the library and the plays, again when either has changed."""
        lib = self._library()
        rows = self.plays.rows or []
        key = (id(lib["tracks"]), len(rows), self.plays.version)
        with self._lock:
            if self._ix_for == key:
                return self._ix
            by_artist = defaultdict(list)
            A = lib["artists"]
            by_name = {}
            for k, a in A.items():
                by_name.setdefault((a.get("title") or "").casefold(), k)
            art, names = {}, {}                               # song -> the artist it counts as (_song_artist)
            by_album = defaultdict(set)                       # album -> the artists on it
            for rk, t in lib["tracks"].items():
                a = _song_artist(t, A, by_name, names)
                if a:
                    art[rk] = a
                    by_artist[a].append(rk)
                    if t.get("albumKey"):
                        by_album[t["albumKey"]].add(a)
            pop = Counter(r[1] for r in rows)                 # (everyone's plays of each song)
            # sittings: one account's plays with no long gap; which artists turn up together
            sit_of = defaultdict(set)                         # artist -> sittings
            last, sit = {}, 0
            sits = defaultdict(set)                           # sitting -> artists
            for at, rk, acct, _ in rows:
                a = art.get(rk)
                if not a:
                    continue
                if acct not in last or at - last[acct][0] > SESSION_GAP:
                    sit += 1
                    last[acct] = (at, sit)
                else:
                    last[acct] = (at, last[acct][1])
                s = last[acct][1]
                sits[s].add(a)
                sit_of[a].add(s)
            self._ix = {"lib": lib, "art": art, "names": names, "by_album": by_album, "by_artist": by_artist, "pop": pop, "sits": sits, "sit_of": sit_of, "together": {}}
            self._ix_for = key
            self._mixes = {}
            return self._ix

    def _together(self, ix, a, n=15):
        """Artists played in the same sittings as `a`, by how much (cosine, 0-1), most first."""
        if a in ix["together"]:
            return ix["together"][a]
        mine = ix["sit_of"].get(a) or set()
        c = Counter()
        for s in mine:
            for b in ix["sits"][s]:
                if b != a:
                    c[b] += 1
        out = sorted(((b, k / math.sqrt(len(mine) * len(ix["sit_of"][b]))) for b, k in c.items() if k >= 2),
                     key=lambda x: -x[1])[:n]
        ix["together"][a] = out
        return out

    def _artist_of(self, ix, rk):
        return ix["art"].get(str(rk))

    def _mine(self, accounts, since=0):
        return [r for r in (self.plays.rows or []) if r[2] in accounts and r[0] >= since]

    # ------------------------------------------------------------------ radio
    def radio(self, seeds=(), artists=(), exclude=(), accounts=(), n=20, seed=None):
        """Songs to follow these (`seeds`: songs, latest last; or `artists`), none of `exclude` nor
        what this person played in the last few hours. As ratingKeys, no artist twice in a row."""
        ix = self._index()
        rng = random.Random(seed)
        w = defaultdict(float)
        order = [self._artist_of(ix, rk) for rk in reversed(list(seeds))] + [str(a) for a in artists]
        base = []
        for i, a in enumerate(order):
            if a and a in ix["by_artist"]:
                w[a] += 1.0 / (1 + 0.5 * i)
                if a not in base:
                    base.append(a)
        if not base:
            return []
        for a in base[:5]:
            wa = w[a]
            for j, b in enumerate(self.similar.get(a)[:15]):
                if b in ix["by_artist"]:
                    w[b] += wa * 0.8 * (1 - j / 20)
            for b, c in self._together(ix, a):
                w[b] += wa * 0.7 * min(1.0, c * 2)
        if len(w) < 4:                                   # (an artist with few links, e.g. only on a compilation: the others on its albums)
            for rk in list(seeds)[-3:]:
                t = ix["lib"]["tracks"].get(str(rk)) or {}
                for b in ix["by_album"].get(t.get("albumKey"), ()):
                    if b not in w:
                        w[b] += 0.5
        if len(w) < 8:                                   # (few like them: the ones like those too)
            for b in [x for x in list(w) if x not in base][:6]:
                for c in self.similar.get(b)[:8]:
                    if c in ix["by_artist"] and c not in w:
                        w[c] += w[b] * 0.3
        recent = {r[1] for r in self._mine(set(accounts), self._now() - 4 * 3600)}
        skip = {str(x) for x in exclude} | recent | {str(x) for x in seeds}
        top_pop = max(ix["pop"].values() or [1])
        scored = []
        for a, wa in w.items():
            for rk in ix["by_artist"][a]:
                if rk in skip:
                    continue
                p = math.log1p(ix["pop"].get(rk, 0)) / math.log1p(top_pop)
                scored.append((wa * (0.5 + 0.5 * p) * rng.uniform(0.55, 1.45), rk, a))
        scored.sort(key=lambda x: -x[0])
        cap = {a: max(2, math.ceil(n * 0.15)) if a in base[:1] else 2 for a in w}
        took, per = [], Counter()
        for _, rk, a in scored:
            if per[a] < cap[a]:
                took.append((rk, a))
                per[a] += 1
                if len(took) >= n:
                    break
        if len(took) < n:                                # (too few artists for that: more of each)
            have = {rk for rk, _ in took}
            took += [(rk, a) for _, rk, a in scored if rk not in have][:n - len(took)]
        return [rk for rk, _ in _spread(took, rng)]

    # ------------------------------------------------------------------ mixes
    def mixes(self, uid, accounts, today=None):
        """This person's mixes for today: [{"id", "title", "subtitle", "artist" (key, for its picture),
        "tracks": [rk]}], and whether they're from their own plays or (too few yet) everyone's."""
        ix = self._index()
        today = today or date.fromtimestamp(self._now())
        k = (uid, today.isoformat())
        if k in self._mixes:
            return self._mixes[k]
        now = self._now()
        mine = self._mine(set(accounts))
        basis = "you" if len(mine) >= 20 else "everyone"
        rows = mine if basis == "you" else (self.plays.rows or [])
        tracks = ix["lib"]["tracks"]
        # how much they like each artist: their plays, the recent ones counting most (half after 90 days)
        aff, count, last = Counter(), Counter(), {}
        for at, rk, _, _ in rows:
            count[rk] += 1
            last[rk] = max(last.get(rk, 0), at)
            a = self._artist_of(ix, rk)
            if a:
                aff[a] += 0.5 ** ((now - at) / (90 * 86400))
        played_artists = set(aff)
        top = [a for a, _ in aff.most_common(30)]
        rng = lambda name: random.Random(f"{uid}:{today.isoformat()}:{name}")  # noqa: E731
        out = []

        # Daily Mixes: their favourite artists in groups of ones that go together
        def link(a, b):
            s = 1.0 if b in self.similar.get(a)[:20] or a in self.similar.get(b)[:20] else 0.0
            return s + dict(self._together(ix, a, 30)).get(b, 0.0)
        left = list(top)
        for i in range(4):
            if not left:
                break
            centre = left.pop(0)
            near = sorted(((link(centre, b) * (1 + aff[b]), b) for b in left), key=lambda x: -x[0])
            group = [centre] + [b for s, b in near if s > 0.15][:5]
            left = [b for b in left if b not in group]
            r = rng(f"daily{i}")
            known = [rk for a in group for rk in ix["by_artist"].get(a, []) if count[rk]]
            known.sort(key=lambda rk: -(count[rk] * r.uniform(0.6, 1.4)))
            fresh_artists = group + [b for a in group for b in self.similar.get(a)[:6] if b in ix["by_artist"] and b not in top]
            fresh = [rk for a in dict.fromkeys(fresh_artists) for rk in ix["by_artist"].get(a, []) if not count[rk]]
            r.shuffle(fresh)
            picked = _cap(known, ix, 4)[:24] + _cap(fresh, ix, 2)[:16]
            if len(picked) < 10:
                continue
            r.shuffle(picked)
            names = [ix["lib"]["artists"].get(a, {}).get("title", "") for a in group[:3]]
            out.append({"id": f"daily{len(out) + 1}", "title": f"Daily Mix {len(out) + 1}",
                        "subtitle": ", ".join(x for x in names if x) + (" and more" if len(group) > 3 else ""),
                        "artist": centre, "tracks": [rk for rk, _ in _spread([(rk, self._artist_of(ix, rk)) for rk in picked], r)]})

        # On Repeat: what they've played most in the last 30 days
        month = Counter(rk for at, rk, _, _ in mine if at >= now - 30 * 86400 and rk in tracks)
        rep = [rk for rk, c in month.most_common(30) if c >= 2]
        if len(rep) >= 8:
            out.append({"id": "repeat", "title": "On Repeat", "subtitle": "What you've played most this month",
                        "artist": self._artist_of(ix, rep[0]), "tracks": rep})

        # Discover: artists like their favourites that they've never played (new each week)
        wk = today - timedelta(days=today.weekday())
        r = random.Random(f"{uid}:{wk.isoformat()}:discover")
        cand = Counter()
        for i, a in enumerate(top[:15]):
            for j, b in enumerate(self.similar.get(a)[:12]):
                if b in ix["by_artist"] and b not in played_artists:
                    cand[b] += (1 - i / 20) * (1 - j / 15)
            for b, c in self._together(ix, a):
                if b not in played_artists:
                    cand[b] += 0.5 * c
        disc = []
        ranked = sorted(cand.items(), key=lambda x: -(x[1] * r.uniform(0.7, 1.3)))
        each = 2 if len(ranked) >= 15 else 4             # (few new artists: more of each)
        for b, _ in ranked:
            songs = sorted(ix["by_artist"][b], key=lambda rk: -(ix["pop"].get(rk, 0) + r.random()))
            disc += songs[:each]
            if len(disc) >= 30:
                break
        if len(disc) >= 10:
            out.append({"id": "discover", "title": "Discover", "subtitle": "Artists like yours you haven't played yet · new each Monday",
                        "artist": self._artist_of(ix, disc[0]), "tracks": [rk for rk, _ in _spread([(rk, self._artist_of(ix, rk)) for rk in disc], r)]})

        # Rediscover: songs they played a lot, but not for six months
        old = [rk for rk, c in count.items() if c >= 3 and last[rk] < now - 182 * 86400 and rk in tracks]
        r = rng("rediscover")
        old.sort(key=lambda rk: -(count[rk] * r.uniform(0.6, 1.4)))
        old = _cap(old, ix, 5)[:30]
        if basis == "you" and len(old) >= 10:
            out.append({"id": "rediscover", "title": "Rediscover", "subtitle": "Songs you loved and haven't played in a while",
                        "artist": self._artist_of(ix, old[0]), "tracks": old})
        res = {"basis": basis, "mixes": out}
        self._mixes[k] = res
        return res

    # ------------------------------------------------------------------ year in review
    def years(self, accounts):
        return sorted({datetime.fromtimestamp(r[0]).year for r in self._mine(set(accounts))}, reverse=True)

    def year(self, accounts, y):
        """Their year (so far, if it's this one): plays, time, top artists, songs and album, by month,
        their busiest day, the first song, the artists new to them."""
        ix = self._index()
        tracks = ix["lib"]["tracks"]
        start, end = datetime(y, 1, 1).timestamp(), datetime(y + 1, 1, 1).timestamp()
        mine = self._mine(set(accounts))
        rows = [r for r in mine if start <= r[0] < end]
        before = {self._artist_of(ix, r[1]) for r in mine if r[0] < start}
        dur = lambda r: (tracks.get(r[1]) or {}).get("duration") or r[3] or 0  # noqa: E731
        songs, arts, art_ms, albums, months, days = Counter(), Counter(), Counter(), Counter(), [0] * 12, Counter()
        new = set()
        for r in rows:
            d = datetime.fromtimestamp(r[0])
            months[d.month - 1] += 1
            days[d.date().isoformat()] += 1
            t = tracks.get(r[1])
            if not t:
                continue
            songs[r[1]] += 1
            a = ix["art"].get(r[1])
            if a:
                arts[a] += 1
                art_ms[a] += dur(r)
                if a not in before:
                    new.add(a)
            if t.get("albumKey"):
                albums[t["albumKey"]] += 1
        A, AL = ix["lib"]["artists"], ix["lib"]["albums"]
        busiest = days.most_common(1)
        first = next((r for r in rows if r[1] in tracks), None)
        top_album = None
        if albums:
            k, c = albums.most_common(1)[0]
            al = AL.get(k, {})
            top_album = {"key": k, "title": al.get("title", ""), "artist": al.get("artist", ""), "thumb": al.get("thumb"), "plays": c}
        return {
            "year": y, "soFar": y == datetime.fromtimestamp(self._now()).year,
            "plays": len(rows), "minutes": round(sum(dur(r) for r in rows) / 60000),
            "songs": len(songs), "artists": len(arts), "newArtists": len(new),
            "topArtists": [{"key": a, "title": A.get(a, {}).get("title") or ix["names"].get(a, ""), "thumb": A.get(a, {}).get("thumb"),
                            "plays": c, "minutes": round(art_ms[a] / 60000)} for a, c in arts.most_common(5)],
            "topSongs": [rk for rk, _ in songs.most_common(50)],
            "songPlays": {rk: c for rk, c in songs.most_common(50)},
            "topAlbum": top_album,
            "months": months,
            "busiest": {"date": busiest[0][0], "plays": busiest[0][1]} if busiest else None,
            "first": {"ratingKey": first[1], "at": first[0]} if first else None,
        }


VARIOUS = {"various artists", "various", "va"}


def _song_artist(t, artists, by_name, names):
    """The artist a song counts as: its album's; on a compilation (Various Artists) its own: the
    library's artist of that name, or (none) the name itself, as "~name" (its name kept in names)."""
    a = t.get("artistKey")
    if a and (artists.get(a, {}).get("title") or "").casefold() not in VARIOUS:
        return a
    own = (t.get("artist") or "").strip()
    if not own or own.casefold() in VARIOUS:
        return None
    k = by_name.get(own.casefold())
    if not k:
        k = "~" + own.casefold()
        names[k] = own
    return k


def _cap(rks, ix, most):
    """In order, at most `most` songs of any one artist."""
    per, out = Counter(), []
    for rk in rks:
        a = ix["art"].get(rk)
        if per[a] < most:
            out.append(rk)
            per[a] += 1
    return out


def _spread(items, rng):
    """[(rk, artist)] reordered so one artist doesn't play twice in a row where that can be helped
    (keeping roughly the order given)."""
    left, out = list(items), []
    n = Counter(a for _, a in left)
    while left:
        prev = out[-1][1] if out else None
        # of the next few, one by another artist (not one of the last two, if there's one): the one whose
        # artist has most still to place (so none is left bunched up at the end); none in those few: the
        # next by another artist at all
        lately = {x[1] for x in out[-2:]}
        near = [k for k, x in enumerate(left[:8]) if x[1] not in lately] or [k for k, x in enumerate(left[:8]) if x[1] != prev]
        # (one artist with half or more of what's left: theirs now, wherever it is, or they end up together)
        crowd = [k for k, x in enumerate(left) if x[1] != prev and n[x[1]] * 2 >= len(left)]
        if crowd:
            i = crowd[0]
        elif near:
            i = max(near, key=lambda k: (n[left[k][1]], -k))
        else:
            i = next((k for k, x in enumerate(left) if x[1] != prev), 0)
        n[left[i][1]] -= 1
        out.append(left.pop(i))
    return out
