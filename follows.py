"""Following artists: each person's artists to hear about, and their new releases on Tidal and
YouTube Music (2026-12-09: one Follow for both, Tidal's first).

Anyone who may browse Tidal (Settings › People) can follow an artist (their page in the
library, or Tidal's page for them). StormAmp asks the owner's Tidal about every followed
artist every CHECK_SECS (the watch thread, a few seconds apart), and a release it hasn't
seen for them before, out in the last RECENT_DAYS, goes to each follower's New Releases
(newest first, NEWS_MAX kept). An artist's releases when they're first followed are only
noted, not news. A release's editions (deluxe, clean, Dolby Atmos...) are one release
(tidal._release_key), so a new edition of an old album isn't news.

The page shows New Releases (Library › Following) and says when there are some it hasn't
shown, once per release: its Dismiss (or Show) marks them "told" here, for every device of
theirs (2026-12-07: it said so again on every load until Following was opened). The Android
app asks every few hours in the background and notifies (FollowCheck.kt), each release once
(it keeps when it last asked).

YouTube Music too (2026-12-09, the owner's: "one follow both, preference for Tidal"): every followed
artist is also looked up on YouTube Music by their name (ytmfind, signed out), every CHECK_SECS, for
anyone who may search YouTube Music. An artist Tidal hasn't got, or followed by someone who may search
YouTube Music but not Tidal, is followed by name alone: their id is "y:" + ytmfind.artist_key(name).
Tidal comes first: a release on both is news from Tidal (Tidal is asked first, and a release Tidal
already knows isn't news from YouTube Music for anyone who may browse Tidal), and one YouTube Music
told of first is swapped for Tidal's once Tidal has it (keeping whether it was seen or told).
YouTube Music gives only a release's year: one is news if it wasn't there before and is from the
year RECENT_DAYS ago or later.

follows.json: {"people": {uid: {"artists": {id: {"name", "since"}}, "news": [release]}},
               "known": {tidal id: {"keys": [release keys], "checked": when},
                         "ytm|" + id: the same, for YouTube Music's}}
A release: {"id", "title", "artist", "artistId", "date", "year", "type", "tracks", "explicit",
"image", "found": when StormAmp saw it, "seen": shown on the page, "told": its toast dismissed,
"key": its release_key, "src": "tidal" or "ytm" (none: from before, Tidal's), "nowOn": told again from a
service they put first (see below), "also": [{"src", "id"}] the same release on services told of it before}.

Which services tell them, and which comes first (2026-12-18, the user: "I do want to avoid double ups. But I have
a preference for tidal as it's higher quality. So I want to know about tidal releases even if it already told me
about yt"): each person's "services" {"order": [...], "off": [...]} (Settings › New Releases), Tidal first and both
on unless they change it. A release (release_key: title's core, kind of recording, single/EP/album, who's named)
is told once per service at most: one a service they put lower told of first is told again, once, when one they
put higher has it ("Now on Tidal"), and takes its place in New Releases (the other kept in "also"); one a higher
service told of first means the lower ones' copies aren't told at all. A service switched off tells them nothing
(and what it told before is hidden while it's off).
"""
import json
import os
import re
import threading
import time
import traceback

import jsonstore
import tidal
import ytmfind

CHECK_SECS = 6 * 3600       # each followed artist asked about this often
RECENT_DAYS = 90            # a release first seen that's older than this isn't news (Tidal adding old ones)
NEWS_MAX = 100              # each person's New Releases
MAX_FOLLOWS = 500
AID = re.compile(r"[0-9]{1,15}")
YID = re.compile(r"y:\w{1,200}")        # (followed by name on YouTube Music)
YTM_TYPES = {"single": "SINGLE", "ep": "EP"}
SERVICES = {"tidal": "Tidal", "ytm": "YouTube Music"}   # (the ones releases are told from; first: the default order)


def _src(x):
    return x.get("src") or "tidal"


def services_of(me):
    """A person's {"order": every service, theirs first then the rest as SERVICES has them, "on": {service: bool}}."""
    p = (me or {}).get("services") or {}
    order = [s for s in p.get("order") or [] if s in SERVICES]
    order = list(dict.fromkeys(order + list(SERVICES)))
    off = set(p.get("off") or [])
    return {"order": order, "on": {s: s not in off for s in SERVICES}}


def ytm_id(name):
    """The id of an artist followed by name alone (YouTube Music's): "y:" and their name as compared."""
    k = ytmfind.artist_key(name)
    return f"y:{k}" if k else None


def _sort_date(x):
    # (YouTube Music's have only a year: sorted by when StormAmp found them)
    return x.get("date") or time.strftime("%Y-%m-%d", time.localtime(x.get("found") or 0))


def _read(path):
    """The file; damaged → the copy before it (.prev), else nothing followed (the damaged one kept aside, said in
    the log): jsonstore, audit 2026-11-27 L10. Before, a damaged file stopped the server starting."""
    d = jsonstore.load(path, {})
    return d if isinstance(d, dict) else {}


def _write(path, data):
    jsonstore.save(path, data, indent=1)      # (fsync, and the copy before kept as .prev)


def release_key(a):
    """A release as followed: its title's core, what kind of recording, single/EP/album, and
    who it names when that's more than one (a collaboration is news of its own, not another
    edition of the release without them; one artist's own releases keep the key they had, so
    nothing already seen comes round again)."""
    core, quals, who = tidal._release_key(a.get("title"), a.get("artist"))
    kind = a.get("type") if a.get("type") in ("SINGLE", "EP") else "ALBUM"
    return f"{core}|{','.join(sorted(quals))}|{kind}" + (f"|{','.join(sorted(who))}" if len(who) > 1 else "")


class Follows:
    def __init__(self, path, fetch, can=lambda uid: True, ytm_fetch=None, can_ytm=lambda uid: False,
                 ytm_owned=lambda r: False):
        """fetch(tidal artist id) -> their releases (tidal.Tidal.artist()'s "albums"), or None
        when Tidal hasn't got them; it raises when Tidal can't be asked (not signed in...).
        can(uid): may they still follow (browse Tidal)? Others' follows wait, unchecked.
        ytm_fetch(name) -> YouTube Music's albums naming them (ytmfind.album_row's), raising when
        it can't be asked; can_ytm(uid): may they search YouTube Music? (None: Tidal only.)
        ytm_owned(release): does the library have it already? Then it's noted but isn't news (2026-12-15)."""
        self.path, self.fetch, self.can = path, fetch, can
        self.ytm_fetch, self.can_ytm, self.ytm_owned = ytm_fetch, can_ytm, ytm_owned
        self._lock = threading.Lock()
        d = _read(path)
        self._d = {"people": d.get("people") or {}, "known": d.get("known") or {}}
        self._wake = threading.Event()

    def _save(self):
        _write(self.path, self._d)

    def _me(self, uid):
        return self._d["people"].setdefault(uid, {"artists": {}, "news": []})

    # ---- each person's
    def get(self, uid):
        """{"artists": [{"id", "name", "since"}] by name, "news": newest first, "unseen": n,
        "untold": n of those unseen whose toast wasn't dismissed}."""
        with self._lock:
            me = self._d["people"].get(uid) or {}
            arts = [{"id": k, **v} for k, v in (me.get("artists") or {}).items()]
            sv = services_of(me)
            news = [dict(x) for x in me.get("news") or [] if sv["on"].get(_src(x), True)]   # (a service switched off: hidden)
        # (audit 18 Dec: one release, one row. Tidal told of it, Tidal was switched off, YouTube Music then told of it
        # too, Tidal switched on again: both rows showed. Of an artist's rows for one release, the one from the
        # service they put first is shown, the others named in its "also" - here, as shown, so each is still there
        # for the day its service is the only one on.)
        rank = {s: i for i, s in enumerate(sv["order"])}
        best = {}
        for x in news:
            g = self._twin(x)
            if g and (g not in best or rank.get(_src(x), 99) < rank.get(_src(best[g]), 99)):
                best[g] = x
        shown = []
        for x in news:
            top = best.get(self._twin(x))
            if top is None or top is x or _src(x) == _src(top):     # (two of one service's own: both stay)
                shown.append(x)
            elif not any(isinstance(t, dict) and t.get("src") == _src(x) for t in top.get("also") or []):
                top["also"] = [*(top.get("also") or []), {"src": _src(x), "id": x.get("id")}]
        news = shown
        arts.sort(key=lambda a: a["name"].lower())
        return {"artists": arts, "news": news, "unseen": sum(not x.get("seen") for x in news),
                "untold": sum(not x.get("seen") and not x.get("told") for x in news),
                "services": {**sv, "names": dict(SERVICES)}}

    @staticmethod
    def _twin(x):
        """What makes two rows the same release for get (above): the followed artist and the release's key. None for a
        row with no key (from long before)."""
        return (x.get("artistId"), x["key"]) if x.get("key") else None

    @classmethod
    def _picked(cls, news, pick):
        """The rows pick(x) chooses, and their twins (the same release from another service, hidden behind the row
        shown): seen, told or taken off together, so the other doesn't come up later as if new (audit 18 Dec)."""
        twins = {cls._twin(x) for x in news if pick(x)} - {None}
        return [x for x in news if pick(x) or cls._twin(x) in twins]

    def set_services(self, uid, order=None, on=None):
        """Which services tell them of new releases (on: {service: bool}) and in what order (order: services, the
        one they want first first; any left out follow as before). ValueError if it isn't that."""
        if order is not None and not (isinstance(order, list) and all(isinstance(s, str) and s in SERVICES for s in order)
                                      and len(set(order)) == len(order)):
            raise ValueError(f"Expected order: a list of {', '.join(SERVICES)}")
        if on is not None and not (isinstance(on, dict) and all(k in SERVICES and isinstance(v, bool) for k, v in on.items())):
            raise ValueError(f"Expected on: {{service: true or false}}, the services being {', '.join(SERVICES)}")
        with self._lock:
            me = self._me(uid)
            sv = services_of(me)
            if order is not None:
                sv["order"] = list(dict.fromkeys(order + sv["order"]))
            if on is not None:
                sv["on"].update(on)
            me["services"] = {"order": sv["order"], "off": [s for s in SERVICES if not sv["on"][s]]}
            self._save()
        return self.get(uid)

    @staticmethod
    def _place(me, x, now):
        """Into this person's New Releases, by their services (see the top): x, a release from x["src"], unless that
        service is off for them, has told of it already, or one they put higher has. One from services they put lower
        is taken off and x told in its place ("nowOn", found now: told again, on every device). True if it went in."""
        sv = services_of(me)
        src, k = x["src"], x["key"]
        if not sv["on"].get(src):
            return False
        rank = {s: i for i, s in enumerate(sv["order"])}
        news = me.setdefault("news", [])
        same = [y for y in news if y.get("key") == k]
        if any(y.get("id") == x["id"] for y in news) or \
                any(_src(y) == src or any(isinstance(t, dict) and t.get("src") == src for t in y.get("also") or [])
                    for y in same):
            return False                    # (told once per service at most)
        if any(rank.get(_src(y), 99) < rank[src] and sv["on"].get(_src(y)) for y in same):
            return False                    # (a service they put first told of it already)
        lower = [y for y in same if rank.get(_src(y), 99) > rank[src]]
        if lower:
            also = []
            for y in lower:
                also += [{"src": _src(y), "id": y.get("id")}] + [a for a in y.get("also") or [] if isinstance(a, dict)]
            x["also"] = [dict(t) for t in {(a["src"], a["id"]): a for a in also}.values()]
            if any(sv["on"].get(_src(y)) for y in lower):     # (one they could see: told again, found now)
                x["nowOn"] = True
                x["found"] = now
            me["news"] = news = [y for y in news if y not in lower]
        news.append(x)
        return True

    def tidal_artists(self):
        """Every Tidal artist anyone follows: [{"id", "name"}] (toptracks.pick_artist: the one to take when two of a name
        agree as well as each other)."""
        with self._lock:
            seen = {}
            for me in self._d["people"].values():
                for aid, v in (me.get("artists") or {}).items():
                    if AID.fullmatch(aid) and aid not in seen:
                        seen[aid] = {"id": aid, "name": (v or {}).get("name") or ""}
            return list(seen.values())

    def following(self, uid, aid):
        with self._lock:
            return aid in ((self._d["people"].get(uid) or {}).get("artists") or {})

    def follow(self, uid, aid, name, on):
        """Follow an artist (Tidal's id, or "y:..." for one by name on YouTube Music: ytm_id) and
        their name, or stop; ValueError if it can't be. What it returns has "id": the one followed."""
        if not (isinstance(aid, str) and (AID.fullmatch(aid) or YID.fullmatch(aid))) or not isinstance(on, bool) or \
                (on and not (isinstance(name, str) and name.strip() and len(name) <= 200)):
            raise ValueError("Expected an artist's id and name, and on: true or false")
        with self._lock:
            me = self._me(uid)
            if on:
                if aid not in me["artists"] and len(me["artists"]) >= MAX_FOLLOWS:
                    raise ValueError(f"You follow {MAX_FOLLOWS} artists already: unfollow some first")
                me["artists"].setdefault(aid, {"name": name.strip(), "since": time.time()})
            else:
                me["artists"].pop(aid, None)
                me["news"] = [x for x in me["news"] if x.get("artistId") != aid]
            self._save()
        if on:
            self._wake.set()            # (noted now: what they have out then isn't news)
        return {**self.get(uid), "id": aid}

    def seen(self, uid, rid=None):
        """They've seen their New Releases (the page showed them, or Activity's Clear), or
        just one of them (rid: its id; cleared from Activity). They stay in New Releases."""
        with self._lock:
            me = self._d["people"].get(uid)
            hit = [x for x in self._picked((me or {}).get("news") or [], lambda x: rid is None or x.get("id") == rid)
                   if not x.get("seen")]
            for x in hit:
                x["seen"] = True
            if hit:
                self._save()
        return self.get(uid)

    def told(self, uid, ids=None):
        """Their new-releases toast was dismissed (or Show tapped): those releases (ids: a list
        of ids, None: all) aren't toasted again on any device. They stay New in Following."""
        if ids is not None and not (isinstance(ids, list) and len(ids) <= NEWS_MAX * 2
                                    and all(isinstance(i, str) and i for i in ids)):
            raise ValueError("Expected ids: a list of release ids")
        with self._lock:
            me = self._d["people"].get(uid)
            hit = [x for x in self._picked((me or {}).get("news") or [], lambda x: ids is None or x.get("id") in ids)
                   if not x.get("told")]
            for x in hit:
                x["told"] = True
            if hit:
                self._save()
        return self.get(uid)

    def forget(self, uid, rid):
        """Take one release off their New Releases."""
        with self._lock:
            me = self._d["people"].get(uid)
            if me:
                gone = self._picked(me.get("news") or [], lambda x: x.get("id") == rid)
                me["news"] = [x for x in me.get("news") or [] if not any(x is y for y in gone)]
                self._save()
        return self.get(uid)

    # ---- checking
    def _followers(self, ytm=False):
        """{id: [uid, ...]} of everyone who may still follow: Tidal's ids and those who may browse
        Tidal, or (ytm) every id and those who may search YouTube Music."""
        out = {}
        for uid, me in self._d["people"].items():
            if not (self.can_ytm(uid) if ytm else self.can(uid)):
                continue
            for aid in me.get("artists") or {}:
                if ytm or AID.fullmatch(aid):
                    out.setdefault(aid, []).append(uid)
        return out

    def check_one(self, aid, now=None):
        """Ask Tidal about one followed artist: their new releases to each follower's news.
        Returns how many new ones (0 the first time: then they're only noted)."""
        now = now or time.time()
        albums = self.fetch(aid)
        if albums is None:                  # (Tidal hasn't got them now: asked again next time)
            with self._lock:
                self._d["known"].setdefault(aid, {"keys": None})["checked"] = now
                self._save()
            return 0
        # (theirs: every release crediting them, not only those naming them first. 2026-12-23, the user: new releases
        # "only catching YT and ignoring tidal versions" - Alesso & Pendulum's FADE names Alesso first, so Tidal's copy
        # was dropped here while YouTube Music, matching any of its names, told of it. Others' compilations they're on
        # don't credit them on the release, so still aren't theirs.)
        own = [a for a in albums
               if (aid in a["artistIds"] if a.get("artistIds") else a.get("artistId") in (None, aid))]
        cut = time.strftime("%Y-%m-%d", time.localtime(now - RECENT_DAYS * 86400))
        with self._lock:
            known = self._d["known"].setdefault(aid, {"keys": None})
            first = known.get("keys") is None
            have = set(known.get("keys") or [])
            # (keys kept before a release's credits were part of them, 2026-11-17: the first check since
            # counts a release as seen by its key without them, so "Simon & Garfunkel" - read as two
            # names - isn't announced again; from then on the keys are the new ones)
            old = not first and known.get("v") != 2
            fresh = {}
            for a in own:
                k = release_key(a)
                if k in have or (old and "|".join(k.split("|")[:3]) in have):
                    continue
                if not first and (a.get("date") or "") >= cut:
                    # (its editions: the one to get, as the artist's page shows it)
                    cur = fresh.get(k)
                    if not cur or (bool(cur.get("atmos")), not cur.get("explicit")) > (bool(a.get("atmos")), not a.get("explicit")):
                        fresh[k] = a
            known["keys"] = sorted(have | {release_key(a) for a in own})
            known["v"] = 2
            known["checked"] = now
            for uid, me in self._d["people"].items():
                if aid not in (me.get("artists") or {}) or not self.can(uid):    # (Tidal's: only for who may browse it)
                    continue
                name = me["artists"][aid]["name"]
                for k, a in fresh.items():
                    x = {
                        "id": a["id"], "title": a.get("title") or "", "artist": a.get("artist") or name, "artistId": aid,
                        "artistName": name, "date": a.get("date") or "", "year": (a.get("date") or "")[:4],
                        "type": a.get("type") or "", "tracks": a.get("tracks") or 0, "explicit": bool(a.get("explicit")),
                        "atmos": bool(a.get("atmos")), "hasAtmos": bool(a.get("hasAtmos")),   # (its own section, tidal.js)
                        "image": a.get("image"), "found": now, "seen": False, "key": k, "src": "tidal"}
                    # (YouTube Music told of it first: told again as "Now on Tidal" if they put Tidal first; not at
                    # all if they put YouTube Music first - their services, _place. Before 2026-12-18 it took the
                    # YouTube Music one's place quietly, as it was seen or told.)
                    self._place(me, x, now)
                me["news"] = sorted(me.get("news") or [], key=lambda x: (_sort_date(x), x.get("found") or 0),
                                    reverse=True)[:NEWS_MAX]
            self._save()
        return len(fresh)

    def check_ytm(self, aid, now=None):
        """Ask YouTube Music about one followed artist, by their name: new releases to the news of
        each follower who may search it, unless Tidal has them (see the top). Returns how many new."""
        now = now or time.time()
        with self._lock:
            name = next((me["artists"][aid]["name"] for me in self._d["people"].values()
                         if aid in (me.get("artists") or {})), None)
        if not name:
            return 0
        want = ytmfind.artist_key(name)
        rows = [r for r in self.ytm_fetch(name) or []
                if r.get("id") and any(ytmfind.artist_key(n) == want for n in r.get("artists") or [r.get("artist")])]
        cut = int(time.strftime("%Y", time.localtime(now - RECENT_DAYS * 86400)))
        # (what the library has already: noted below with the rest, never news - asked before the lock, it reads the
        # library; 2026-12-15, the user: Following showed YT Music releases they already had)
        owned = set()
        for r in rows:
            a = {"title": r.get("title"), "artist": r.get("artist") or name,
                 "type": YTM_TYPES.get(str(r.get("type") or "").lower(), "ALBUM")}
            if self.ytm_owned(a):
                owned.add(release_key(a))
        with self._lock:
            known = self._d["known"].setdefault("ytm|" + aid, {"keys": None})
            if not rows:                    # (nothing of theirs: not noted, so what's found first isn't news)
                known["checked"] = now
                self._save()
                return 0
            tkeys = set((self._d["known"].get(aid) or {}).get("keys") or [])   # (Tidal's, a Tidal id's)
            first = known.get("keys") is None
            have = set(known.get("keys") or [])
            fresh = {}
            for r in rows:
                a = {"title": r.get("title"), "artist": r.get("artist") or name,
                     "type": YTM_TYPES.get(str(r.get("type") or "").lower(), "ALBUM")}
                k = release_key(a)
                if k in have or first or (r.get("year") or 0) < cut or k in fresh or k in owned:
                    continue
                fresh[k] = {**r, **a}
            known["keys"] = sorted(have | {release_key({"title": r.get("title"), "artist": r.get("artist") or name,
                                                        "type": YTM_TYPES.get(str(r.get("type") or "").lower(), "ALBUM")})
                                           for r in rows})
            known["checked"] = now
            told = 0
            for uid, me in self._d["people"].items():
                if aid not in (me.get("artists") or {}) or not self.can_ytm(uid):
                    continue
                aname = me["artists"][aid]["name"]
                # (Tidal knew it already and it isn't in their New Releases: out on Tidal before, so not news - unless
                # Tidal's switched off for them, when Tidal's knowing says nothing about what they've been told)
                tidal_too = AID.fullmatch(aid) and self.can(uid) and services_of(me)["on"]["tidal"]
                for k, a in fresh.items():
                    if tidal_too and k in tkeys and not any(y.get("key") == k for y in me.get("news") or []):
                        continue
                    if self._place(me, {
                            "id": a["id"], "title": a.get("title") or "", "artist": a.get("artist") or aname, "artistId": aid,
                            "artistName": aname, "date": "", "year": str(a.get("year") or ""), "type": a["type"], "tracks": 0,
                            "explicit": bool(a.get("explicit")), "atmos": False, "hasAtmos": False, "image": a.get("image"),
                            "found": now, "seen": False, "key": k, "src": "ytm"}, now):
                        told += 1
                me["news"] = sorted(me.get("news") or [], key=lambda x: (_sort_date(x), x.get("found") or 0),
                                    reverse=True)[:NEWS_MAX]
            self._save()
        return len(fresh) if told else 0

    def due(self, now=None, ytm=False):
        """The followed artists to ask Tidal (or YouTube Music) about now: never asked, or not for CHECK_SECS."""
        now = now or time.time()
        if ytm and not self.ytm_fetch:
            return []
        with self._lock:
            known = self._d["known"]
            pre = "ytm|" if ytm else ""
            return [aid for aid in self._followers(ytm)
                    if not known.get(pre + aid) or now - (known[pre + aid].get("checked") or 0) >= CHECK_SECS]

    def check_due(self, ready=lambda: True, gap=3):
        """Ask about each artist that's due (a few seconds apart, not to hammer Tidal): Tidal first
        (when ready: signed in), then YouTube Music. Either stops at its first failure, till next time."""
        if ready():
            for aid in self.due():
                if not ready():
                    break
                try:
                    n = self.check_one(aid)
                    if n:
                        print(f"Following: {n} new release(s) on Tidal for artist {aid}", flush=True)
                except Exception as e:      # (Tidal not signed in, out of reach...: next time)
                    print(f"Following: couldn't ask Tidal about artist {aid}: {e}", flush=True)
                    break
                time.sleep(gap)
        for aid in self.due(ytm=True):
            try:
                n = self.check_ytm(aid)
                if n:
                    print(f"Following: {n} new release(s) on YouTube Music for artist {aid}", flush=True)
            except Exception as e:          # (YouTube Music out of reach...: next time)
                print(f"Following: couldn't ask YouTube Music about artist {aid}: {type(e).__name__}", flush=True)
                break
            time.sleep(gap)

    def watch(self, ready=lambda: True):
        """The background check: every 30 minutes (at once when someone follows another)."""
        time.sleep(60)
        while True:
            try:
                self.check_due(ready)       # (YouTube Music's even when Tidal isn't ready)
            except Exception:
                traceback.print_exc()
            self._wake.wait(1800)
            self._wake.clear()
