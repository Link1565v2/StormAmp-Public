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
Tidal comes first: a release on both is news from Tidal, and one YouTube Music told of first is
swapped for Tidal's once Tidal has it. Each service's new release is looked up on the other (2026-12-23:
Tidal's search, YouTube Music's search), and the other's copy put with it however old it is there; a
release on Tidal months before it turns up on YouTube Music is news, with Tidal's copy (until then one
Tidal knew already wasn't news from YouTube Music).
Whose a YouTube Music release is (2026-12-24, the user: "yt music matched the wrong rocket ... Is there not an artist
ID it can check against"): the followed artist's own page there is found once, as the artist of that name whose
releases Tidal or the library has for them (_find_home), and read at every check, since a search for a common name may
never show theirs. A release from another artist's id is checked as in check_ytm; one whose artist YouTube Music gives
no id at all is left out only when others share the name and neither Tidal nor its songs say it's theirs (_nameless).
YouTube Music gives only a release's year: one is news if it wasn't there before and is from the
year RECENT_DAYS ago or later.

follows.json: {"people": {uid: {"artists": {id: {"name", "since"}}, "news": [release], "gone": ["service:artist id|release key" dismissed]}},
               "known": {tidal id: {"keys": [release keys], "checked": when},
                         "ytm|" + id: the same, for YouTube Music's, with "channels"/"others": ids known to be theirs /
                                      another's, "home": their own page's id, "homeAt": when it was looked for, "page":
                                      [release ids seen on it], "hidden": [release ids found not to be theirs]}}
A release: {"id", "title", "artist", "artistId", "date", "year", "type", "tracks", "explicit",
"image", "found": when StormAmp saw it, "seen": shown on the page, "told": its toast dismissed,
"key": its release_key, "src": "tidal" or "ytm" (none: from before, Tidal's), "nowOn": told again from a
service they put first (see below), "also": [{"src", "id", "row"}] the same release on
other services ("row": their own New Releases row, to list if this one is dismissed; get leaves it out)}.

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
HOME_SECS = 86400           # (an artist whose own page on YouTube Music wasn't found: looked for again)
NEW_ON_PAGE = 5             # (of the new releases on their page, this many looked up at a check; the rest at the next)
NEWS_MAX = 100              # each person's New Releases
GONE_MAX = 1000             # (each person's dismissed releases remembered, so not told again from another service)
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


def _chans_of(r, want):
    """The YouTube Music channels of a release's credits named as the followed artist (want: their artist_key)."""
    return {c["id"] for c in r.get("credits") or []
            if isinstance(c, dict) and c.get("id") and ytmfind.artist_key(c.get("name")) == want}


def _core(key):
    """A release_key's title and kind of recording only: whether it's a single or an album isn't always said."""
    return "|".join(key.split("|")[:2])


def _ytm_release(r, name):
    """A YouTube Music album row as release_key reads it."""
    return {"title": r.get("title"), "artist": r.get("artist") or name,
            "type": YTM_TYPES.get(str(r.get("type") or "").lower(), "ALBUM")}


def _tidal_row(a, k, aid, name, now):
    """A New Releases row for Tidal's release a (tidal.albums()'s)."""
    return {"id": a["id"], "title": a.get("title") or "", "artist": a.get("artist") or name, "artistId": aid,
            "artistName": name, "date": a.get("date") or "", "year": (a.get("date") or "")[:4],
            "type": a.get("type") or "", "tracks": a.get("tracks") or 0, "explicit": bool(a.get("explicit")),
            "atmos": bool(a.get("atmos")), "hasAtmos": bool(a.get("hasAtmos")),   # (its own section, tidal.js)
            "image": a.get("image"), "found": now, "seen": False, "key": k, "src": "tidal"}


def _ytm_row(r, k, aid, name, now, want):
    """A New Releases row for YouTube Music's release r (ytmfind.album_row's)."""
    a = _ytm_release(r, name)
    return {"id": r["id"], "title": a["title"] or "", "artist": a["artist"], "artistId": aid, "artistName": name,
            "date": "", "year": str(r.get("year") or ""), "type": a["type"], "tracks": 0,
            "explicit": bool(r.get("explicit")), "atmos": False, "hasAtmos": False, "image": r.get("image"),
            "found": now, "seen": False, "key": k, "src": "ytm", "ych": sorted(_chans_of(r, want))}


def _best(albums):
    """Of one release's Tidal editions, the one to get, as the artist's page shows it (Dolby Atmos, then explicit)."""
    return min(albums, key=lambda a: (not a.get("atmos"), not a.get("explicit")))


def _has_copy(me, aid, k, src):
    """Is the release (key k) of artist aid in their New Releases from src already, as a row or named in one's also?"""
    return any(y.get("artistId") == aid and y.get("key") == k and
               (_src(y) == src or any(isinstance(t, dict) and t.get("src") == src for t in y.get("also") or []))
               for y in me.get("news") or [])


def _also(x):
    """A row as another's "also" names it, the row itself kept: listed in the other's place if that's dismissed."""
    return {"src": _src(x), "id": x.get("id"), "row": {k: v for k, v in x.items() if k != "also"}}


def _dismissed(me, aid, k, src):
    """Has this person dismissed src's copy of the release (key k) of artist aid? (With no service: every one's.)"""
    gone = me.get("gone") or []
    return f"{src}:{aid}|{k}" in gone or f"{aid}|{k}" in gone


def _missing_copy(me, aid, keys, src):
    """Of these releases of an artist's that src has (keys), the ones this person was told of from another service, still
    listed or dismissed there, without src's copy (or with only its id: from before 2026-12-26, no "row")."""
    out = {y["key"] for y in me.get("news") or [] if y.get("artistId") == aid and y.get("key") in keys and _src(y) != src
           and not any(isinstance(t, dict) and t.get("src") == src and t.get("row") for t in y.get("also") or [])}
    out |= {k for k in keys if any(_dismissed(me, aid, k, s) for s in SERVICES if s != src)}
    return {k for k in out if not _dismissed(me, aid, k, src)
            and not any(y.get("artistId") == aid and y.get("key") == k and _src(y) == src for y in me.get("news") or [])}


class Follows:
    def __init__(self, path, fetch, can=lambda uid: True, ytm_fetch=None, can_ytm=lambda uid: False,
                 ytm_owned=lambda r: False, ytm_credits=None, tidal_find=None, ytm_find=None, ytm=None):
        """fetch(tidal artist id) -> their releases (tidal.Tidal.artist()'s "albums"), or None
        when Tidal hasn't got them; it raises when Tidal can't be asked (not signed in...).
        can(uid): may they still follow (browse Tidal)? Others' follows wait, unchecked.
        ytm_fetch(name) -> YouTube Music's albums naming them (ytmfind.album_row's), raising when
        it can't be asked; can_ytm(uid): may they search YouTube Music? (None: Tidal only.)
        ytm_owned(release): does the library have it already? Then it's noted but isn't news (2026-12-15).
        ytm_credits(YouTube Music album id) -> its credits ([{"name", "id"}], ytmfind's), for New Releases from before
        those were kept (2026-12-23); None: not asked. tidal_find(query) -> Tidal's albums for a search (tidal.albums()'s,
        with "artistIds"), to tell whose a YouTube Music release is (check_ytm) and find Tidal's copy of one; ytm_find(query)
        -> YouTube Music's albums for a search (ytmfind.album_row's), to find its copy of a Tidal release; None: not asked. ytm: ytmfind's channels(name), channel(id, full) and album(id),
        for the artist's own page there (2026-12-24); None: not asked."""
        self.path, self.fetch, self.can = path, fetch, can
        self.ytm_fetch, self.can_ytm, self.ytm_owned, self.ytm_credits = ytm_fetch, can_ytm, ytm_owned, ytm_credits
        self.tidal_find, self.ytm_find, self.ytm = tidal_find, ytm_find, ytm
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
            for a in arts:                      # (one followed by name: their YouTube Music page, when it's known)
                home = (self._d["known"].get("ytm|" + a["id"]) or {}).get("home") if a["id"].startswith("y:") else None
                if home:
                    a["ytm"] = home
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
        for x in shown:
            if x.get("also"):                   # (their rows are for forget, not the page)
                x["also"] = [{"src": t.get("src"), "id": t.get("id")} for t in x["also"] if isinstance(t, dict)]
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
        shown): seen or told together, so the other doesn't come up later as if new (audit 18 Dec)."""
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
        if not sv["on"].get(src) or _dismissed(me, x.get("artistId"), k, src):
            return False                    # (off, or this service's copy dismissed - forget)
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
                also += [_also(y)] + [a for a in y.get("also") or [] if isinstance(a, dict)]
            x["also"] = [dict(t) for t in {(a["src"], a["id"]): a for a in also}.values()]
            if any(sv["on"].get(_src(y)) and (y.get("found") or 0) < now for y in lower):
                # (one they could see: told again, found now - not one found in this same check, its other copy)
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

    def follow(self, uid, aid, name, on, home=None):
        """Follow an artist (Tidal's id, or "y:..." for one by name on YouTube Music: ytm_id) and
        their name, or stop; ValueError if it can't be. What it returns has "id": the one followed. home: followed by
        name from their YouTube Music page, that page's id: which of that name they are, when it isn't known yet."""
        if not (isinstance(aid, str) and (AID.fullmatch(aid) or YID.fullmatch(aid))) or not isinstance(on, bool) or \
                (on and not (isinstance(name, str) and name.strip() and len(name) <= 200)):
            raise ValueError("Expected an artist's id and name, and on: true or false")
        with self._lock:
            me = self._me(uid)
            if on:
                if aid not in me["artists"] and len(me["artists"]) >= MAX_FOLLOWS:
                    raise ValueError(f"You follow {MAX_FOLLOWS} artists already: unfollow some first")
                me["artists"].setdefault(aid, {"name": name.strip(), "since": time.time()})
                if aid.startswith("y:") and isinstance(home, str) and ytmfind.CHANNEL_ID.fullmatch(home):
                    k = self._d["known"].setdefault("ytm|" + aid, {"keys": None})
                    others = any(aid in (p.get("artists") or {}) for u, p in self._d["people"].items() if u != uid)
                    if k.get("home") != home and not (k.get("home") and others):
                        k.clear()                       # (what was known was another's of the name: learnt again)
                        k.update({"keys": None, "home": home})
            else:
                me["artists"].pop(aid, None)
                me["news"] = [x for x in me["news"] if x.get("artistId") != aid]
                # (what they dismissed is dismissed from every service now: followed again, what's out then isn't news)
                if me.get("gone"):
                    pre = {f"{s}:{aid}|": f"{aid}|" for s in SERVICES}
                    me["gone"] = list(dict.fromkeys(next((new + g[len(old):] for old, new in pre.items() if g.startswith(old)), g)
                                                    for g in me["gone"]))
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
        """Take one service's copy of a release off their New Releases (Dismiss, tidal.js; 2026-12-26, the user: "need a
        way to dismiss new releases"). Only that service's: "If I dismiss a YTMusic release I still want to see the tidal
        release if I didn't download the YT one and vice versa" (the same day). Another service's copy, till then named
        in its "also", is listed in its place, as seen and told as it was; one found later is told as new. It's kept in
        their "gone" ("service:artist id|release key"), so that service's isn't told again. (Once one is downloaded and
        in Plex, app.py's follow_info leaves out the others.)"""
        with self._lock:
            me = self._d["people"].get(uid)
            news = (me or {}).get("news") or []
            gone = [x for x in news if x.get("id") == rid]
            if gone:
                news = [x for x in news if x.get("id") != rid]
                keys = [f'{_src(x)}:{x.get("artistId")}|{x["key"]}' for x in gone if x.get("key")]
                me["gone"] = [g for g in me.get("gone") or [] if g not in keys][-(GONE_MAX - len(keys)):] + keys
                rank = {s: i for i, s in enumerate(services_of(me)["order"])}
                for x in gone:
                    if not x.get("key"):
                        continue
                    left = [t for t in x.get("also") or [] if isinstance(t, dict) and t.get("src") in SERVICES
                            and t["src"] != _src(x) and not _dismissed(me, x.get("artistId"), x["key"], t["src"])
                            and not any(self._twin(y) == self._twin(x) and _src(y) == t["src"] for y in news)]
                    left.sort(key=lambda t: rank[t["src"]])
                    if left:
                        # (named with no row, before 2026-12-26: what the two share, no picture or track count, which are
                        # each service's own)
                        t = left[0]
                        row = dict(t.get("row") or {**{k: v for k, v in x.items() if k not in ("also", "ych")}, "id": t["id"],
                                                    "src": t["src"], "image": None, "tracks": 0, "atmos": False, "hasAtmos": False})
                        row.pop("nowOn", None)
                        row.update(seen=bool(x.get("seen")), told=bool(x.get("told")))
                        if left[1:]:
                            row["also"] = left[1:]
                        news.append(row)
                me["news"] = sorted(news, key=lambda x: (_sort_date(x), x.get("found") or 0), reverse=True)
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
            # (each release of theirs here, any date, seen before or not: one YouTube Music told of gets Tidal's copy
            # too - 2026-12-23, the user: "If YT music sees it as a new release, make sure it checks against tidal as
            # well, and vice-versa. Even if one service isn't 'new'". FADE, out on Tidal in February, was news from
            # YouTube Music in December, which gives only a year, and Tidal's copy, too old to be news, was never told.)
            eds = {}
            for a in own:
                eds.setdefault(release_key(a), []).append(a)
            for uid, me in self._d["people"].items():
                if aid not in (me.get("artists") or {}) or not self.can(uid):    # (Tidal's: only for who may browse it)
                    continue
                name = me["artists"][aid]["name"]
                for k, a in fresh.items():
                    # (YouTube Music told of it first: told again as "Now on Tidal" if they put Tidal first; named in
                    # its "also" if they put YouTube Music first - their services, _place. Before 2026-12-18 it took
                    # the YouTube Music one's place quietly, as it was seen or told.)
                    self._link(me, _tidal_row(a, k, aid, name, now), now)
                for k in _missing_copy(me, aid, eds, "tidal") - set(fresh):
                    self._link(me, _tidal_row(_best(eds[k]), k, aid, name, now), now)
                me["news"] = sorted(me.get("news") or [], key=lambda x: (_sort_date(x), x.get("found") or 0),
                                    reverse=True)[:NEWS_MAX]
            self._save()
        if fresh:
            self._ytm_copies(aid, fresh, now)
        return len(fresh)

    @classmethod
    def _link(cls, me, x, now):
        """x into their New Releases (_place); when it isn't put in because the same release from a service they put
        first is there, named in that one's "also", so each service's copy is there to open. True if it went in."""
        if cls._place(me, x, now):
            return True
        if services_of(me)["on"].get(x["src"]) and not _dismissed(me, x["artistId"], x["key"], x["src"]):
            for y in me.get("news") or []:
                if y.get("artistId") == x["artistId"] and y.get("key") == x["key"]:
                    old = next((t for t in y.get("also") or [] if isinstance(t, dict) and t.get("src") == x["src"]), None)
                    if old is None and not _has_copy(me, x["artistId"], x["key"], x["src"]):
                        y["also"] = [*(y.get("also") or []), _also(x)]
                    elif old is not None and not old.get("row"):    # (named before rows were kept)
                        old.update(_also(x))
                    break
        return False

    def _ytm_copies(self, aid, fresh, now):
        """Tidal's new releases of theirs (fresh: {key: release}) looked up on YouTube Music too, so its copy is in New
        Releases with Tidal's for whoever may search it, whether or not YouTube Music would count it new (2026-12-23)."""
        if not self.ytm_find:
            return
        with self._lock:
            name = next((me["artists"][aid]["name"] for uid, me in self._d["people"].items()
                         if aid in (me.get("artists") or {}) and self.can_ytm(uid)), None)
            yk = self._d["known"].get("ytm|" + aid) or {}
            others, chans, hidden = set(yk.get("others") or []), set(yk.get("channels") or []), set(yk.get("hidden") or [])
        if not name:
            return
        want = ytmfind.artist_key(name)
        found = {}
        for k, a in list(fresh.items())[:5]:
            try:
                rows = self.ytm_find(f"{name} {a.get('title') or ''}") or []
            except Exception:               # (YouTube Music out of reach: its own check finds it later)
                continue
            for r in sorted(rows, key=lambda r: not _chans_of(r, want) & chans):    # (from a page known to be theirs, first)
                ch = _chans_of(r, want)
                if r.get("id") and r["id"] not in hidden and any(ytmfind.artist_key(n) == want for n in r.get("artists") or [r.get("artist")]) \
                        and release_key(_ytm_release(r, name)) == k and not (ch and ch <= others):
                    found[k] = r
                    break
        if not found:
            return
        with self._lock:
            yk = self._d["known"].get("ytm|" + aid)
            if yk and yk.get("keys") is not None:
                yk["keys"] = sorted(set(yk["keys"]) | set(found))
            for uid, me in self._d["people"].items():
                if aid not in (me.get("artists") or {}) or not self.can_ytm(uid):
                    continue
                aname = me["artists"][aid]["name"]
                for k, r in found.items():
                    self._link(me, _ytm_row(r, k, aid, aname, now, want), now)
                me["news"] = sorted(me.get("news") or [], key=lambda x: (_sort_date(x), x.get("found") or 0),
                                    reverse=True)[:NEWS_MAX]
            self._save()

    @staticmethod
    def _channels(known, rows, name, want, sure):
        """The followed artist's YouTube Music channels known so far (kept in known["channels"]): any whose releases
        Tidal has for them or the library has (sure: those release keys), and any Tidal said was theirs (check_ytm).
        Rows from before credits were kept (a cached answer) say nothing."""
        chans = set(known.get("channels") or [])
        if not any("credits" in r for r in rows):
            return set()
        new = set()
        for r in rows:
            if release_key(_ytm_release(r, name)) in sure:
                new |= _chans_of(r, want)
        if new - chans:
            chans |= new
            known["channels"] = sorted(chans)
        return chans

    def _matches(self, rows, name, cores):
        """How many of a YouTube Music page's titles are the followed artist's: Tidal's (cores) or the library's."""
        n = set()
        for r in rows:
            a = _ytm_release(r, name)
            c = _core(release_key({**a, "artist": name}))
            if c.strip("|") and (c in cores or self.ytm_owned({**a, "artist": name})):
                n.add(c)
        return len(n)

    def _find_home(self, name, cores, first):
        """The followed artist's own page on YouTube Music: its id, or None when none is clearly theirs. Of the artists
        with exactly that name (first: ids known to be theirs), the one with two or more of their releases; one is
        enough only when they have no more than two and no other artist of the name has one."""
        ids, one, failed = list(first), [], None
        for look in (lambda: self.ytm.channels(name), lambda: self._channels_by_title(name, cores)):
            ids += [c for c in look() if c not in ids]
            for c in ids[:12]:
                try:
                    n = self._matches(self.ytm.channel(c), name, cores)
                except Exception as e:          # (one page that can't be read mustn't hide theirs)
                    failed = e
                    continue
                if n >= 2:
                    return c
                if n and c not in one:
                    one.append(c)
        if failed:                              # (it may have been theirs: looked for again at the next check)
            raise failed
        return one[0] if len(one) == 1 and 0 < len(cores) <= 2 else None

    def _channels_by_title(self, name, cores):
        """(when the search for their name alone doesn't show them) searched for with a few of their titles."""
        want, out = ytmfind.artist_key(name), []
        for c in sorted(cores, key=len, reverse=True)[:3] if self.ytm_find else []:
            for r in self.ytm_find(f"{name} {c.split('|')[0]}") or []:
                out += sorted(_chans_of(r, want))
        return list(dict.fromkeys(out))

    def _from_home(self, home, page, name):
        """The releases on their own page that weren't there before (page: the ids that were), as search rows with
        their type and credits, which the page doesn't give. -> (rows, the ids not looked up yet)."""
        rows, left = [], []
        new = [r for r in self.ytm.channel(home, True) if r["id"] not in page]
        for i, r in enumerate(new):
            if i >= NEW_ON_PAGE:
                left.append(r["id"])
                continue
            try:
                a = self.ytm.album(r["id"])
            except Exception:                   # (asked again next time)
                left.append(r["id"])
                continue
            cr = list(a.get("credits") or [])
            if home not in {c.get("id") for c in cr}:       # (on their page, so theirs, however it's credited)
                cr = [c for c in cr if ytmfind.artist_key(c.get("name")) != ytmfind.artist_key(name)] + [{"name": name, "id": home}]
            names = [c["name"] for c in cr]
            rows.append({**{k: v for k, v in a.items() if k != "tracks"}, "credits": cr, "artists": names, "artist": ", ".join(names),
                         "year": a.get("year") or r.get("year")})
        return rows, left

    def _nameless(self, rid, name):
        """A release whose artist YouTube Music gives no id, and Tidal hasn't as theirs: is it another's? Only when
        others there share the name, and two of its songs aren't ones the library has by the artist followed (a live
        set of their songs is theirs: Superheaven's Live In Austin has no id either)."""
        if len(self.ytm.channels(name)) < 2:
            return False
        songs = {ytmfind.song_key(t.get("title")): re.sub(r"[\(\[][^)\]]*[)\]]", " ", t.get("title") or "").strip()
                 for t in self.ytm.album(rid).get("tracks") or []}
        return sum(bool(k) and self.ytm_owned({"title": t, "artist": name, "type": "SINGLE"}) for k, t in songs.items()) < 2

    def _stranger(self, ids, name, cores, home=None):
        """Is each of these ids another artist's page: three releases or more, none of them the followed artist's? With
        their own page known (home), "theirs" is a title on it or in the library, not Tidal's: Tidal can put two artists
        of one name under one id (2026-12-26: Tidal's Glare, the shoegaze band, also had six singles of a Korean GLaRe's,
        so GLaRe's page matched "theirs" and its 쫄지말go! was news for the band)."""
        if home:
            cores = {_core(release_key({**_ytm_release(r, name), "artist": name})) for r in self.ytm.channel(home, True)} - {"|"}
        pages = [self.ytm.channel(c) for c in ids]
        return all(len(p) >= 3 and not self._matches(p, name, cores) for p in pages)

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
        # (their own page there: found once, then read each time)
        with self._lock:
            k0 = dict(self._d["known"].get("ytm|" + aid) or {})
            cores = {_core(k) for k in (self._d["known"].get(aid) or {}).get("keys") or []} - {"|"}
        home, page, on_page = k0.get("home"), k0.get("page"), None
        looked = False
        if self.ytm:
            try:
                if not home and now - (k0.get("homeAt") or 0) >= HOME_SECS:
                    home = self._find_home(name, cores, k0.get("channels") or [])
                    looked = True
                if home and page is None:       # (first read: what's there is noted, as when first followed)
                    on_page = [r["id"] for r in self.ytm.channel(home, True)]
                elif home:
                    more, left = self._from_home(home, set(page), name)
                    on_page = [r["id"] for r in self.ytm.channel(home, True) if r["id"] not in left]
                    got = {r["id"] for r in more}
                    rows = more + [r for r in rows if r["id"] not in got and r["id"] not in left]
            except Exception:                   # (that page out of reach: the search's answer only, this time)
                on_page = None
        noted = set(page if page is not None else [])
        # (only the followed artist's: 2026-12-23, the user: "Hide incorrect artists". YouTube Music is searched by
        # name, so others of that name came along: a French Pendulum's "Arc no. 8" was news for the Pendulum followed.
        # Each artist is a channel there, but one artist can have more than one (Crossfade's live single, LOLO's song
        # with Two Friends), so a release from a channel not known to be theirs is looked up on Tidal and left out only
        # when Tidal credits it to someone else and not them; that channel is then known as another's.)
        # (their New Releases from YouTube Music from before then: whose each is - "ych" - asked of the album)
        older = {}
        if self.ytm_credits:
            with self._lock:
                ask = list(dict.fromkeys(x["id"] for me in self._d["people"].values() for x in me.get("news") or []
                                         if x.get("artistId") == aid and x.get("src") == "ytm" and "ych" not in x
                                         and x.get("id")))[:10]
            for rid in ask:
                try:
                    older[rid] = sorted(_chans_of({"credits": self.ytm_credits(rid)}, want))
                except Exception:           # (asked again next time)
                    pass
        # (what the library has already: noted below with the rest, never news - asked before the lock, it reads the
        # library; 2026-12-15, the user: Following showed YT Music releases they already had)
        owned = set()
        for r in rows:
            a = _ytm_release(r, name)
            if self.ytm_owned(a):
                owned.add(release_key(a))
        with self._lock:
            known = self._d["known"].setdefault("ytm|" + aid, {"keys": None})
            tkeys = set((self._d["known"].get(aid) or {}).get("keys") or [])   # (Tidal's, a Tidal id's)
            chans = self._channels(known, rows, name, want, tkeys | owned)
            others = set(known.get("others") or [])
            if looked:
                known["homeAt"] = now
            if home:
                known["home"] = home
                chans = chans | {home}
                known["channels"], others = sorted(chans), others - {home}
                known["others"] = sorted(others)
            if on_page is not None:
                known["page"] = sorted(noted | set(on_page))
            hidden = set(known.get("hidden") or [])
            sure = tkeys | owned
            here = {r["id"]: sorted(_chans_of(r, want)) for r in rows if "credits" in r}
            mine_news = [x for me in self._d["people"].values() for x in me.get("news") or []
                         if x.get("artistId") == aid and x.get("src") == "ytm"]
            for x in mine_news:
                if "ych" not in x and (x.get("id") in here or x.get("id") in older):
                    x["ych"] = here.get(x["id"], older.get(x["id"]))
            unsure = lambda ch: not ch & chans and not ch <= others if ch else bool(home)
            on_tidal = bool(AID.fullmatch(aid) and self.tidal_find)
            ask, cross = {}, {}
            if (on_tidal or home) and known.get("keys") is not None:
                have = set(known.get("keys") or [])
                for r in rows:
                    a, ch = _ytm_release(r, name), _chans_of(r, want)
                    k = release_key(a)
                    if k not in have and k not in owned and (r.get("year") or 0) >= cut and r["id"] not in hidden:
                        if unsure(ch) and "credits" in r and k not in sure:
                            ask.setdefault(r["id"], (a, ch))
                        # (new here: Tidal's copy looked up too, whether or not Tidal would count it new - 2026-12-23,
                        # the user: "make sure it checks against tidal as well ... Even if one service isn't 'new'")
                        if on_tidal and not (ch and ch <= others):
                            cross.setdefault(r["id"], (a, ch))
                for x in mine_news:
                    if x.get("ych") is not None and unsure(set(x["ych"])) and x["id"] not in hidden and x.get("key") not in sure:
                        ask.setdefault(x["id"], ({"title": x.get("title"), "artist": x.get("artist") or name,
                                                  "type": x.get("type") or "ALBUM"}, set(x["ych"])))
        whose, tcopy, cant, nothers = {}, {}, set(ask), set()     # (cant: not answered yet; nothers: not theirs)
        for rid, (a, ch) in list({**ask, **cross}.items())[:10]:
            try:
                found = (self.tidal_find(f"{name} {a['title']}") or []) if on_tidal else []
                tidal_ok = True
            except Exception:               # (Tidal not signed in...: kept, asked again next time, unless YouTube Music
                found, tidal_ok = [], False  # itself shows it's not theirs: then it waits for Tidal's word)
                if not home:
                    continue
            k, ids, eds = release_key(a), set(), []
            for t in found:
                if release_key(t) == k:
                    tids = set(t.get("artistIds") or [t.get("artistId")]) - {None}
                    ids |= tids
                    if aid in tids and t.get("id"):
                        eds.append(t)
            if rid in ask:
                try:
                    # (Tidal's yes isn't the last word once their own page is known: a page of three or more with
                    # nothing of theirs on it is another's, however Tidal files it - Tidal's Glare, 26 Dec, above)
                    if ids and aid in ids and ch and home and self._stranger(ch, name, cores, home):
                        nothers.add(rid)
                        whose[rid] = (False, ch)
                    elif ids and (ch or aid in ids):
                        whose[rid] = (aid in ids, ch)
                    # (Tidal can't say: what YouTube Music itself shows, once their own page is known; else kept)
                    elif home and (self._stranger(ch, name, cores, home) if ch else self._nameless(rid, name)):
                        if not tidal_ok:
                            continue
                        nothers.add(rid)
                        if ch:                  # (that page another's: its next releases left out without asking)
                            whose[rid] = (False, ch)
                    cant.discard(rid)
                except Exception:           # (YouTube Music out of reach: asked again next time)
                    pass
            if eds:
                tcopy[k] = _best(eds)
        with self._lock:
            known = self._d["known"].setdefault("ytm|" + aid, {"keys": None})
            chans = set(known.get("channels") or [])
            others = set(known.get("others") or [])
            for theirs, ch in whose.values():
                if theirs:
                    chans |= ch
                else:
                    others |= ch
            if whose:
                known["channels"], known["others"] = sorted(chans), sorted(others - chans)
            notmine = others - chans
            bad = lambda ch: bool(ch) and ch <= notmine     # (every channel of that name on it: another's)
            if nothers:
                known["hidden"] = [*(known.get("hidden") or []), *sorted(nothers)][-200:]
            hidden = set(known.get("hidden") or [])
            # (one not answered yet waits for the next check, once their own page is known: neither told nor noted)
            wait = cant if home else set()
            rows = [r for r in rows if not bad(_chans_of(r, want)) and r["id"] not in hidden and r["id"] not in wait]
            for me in self._d["people"].values():
                me["news"] = [x for x in me.get("news") or [] if not (x.get("artistId") == aid and x.get("src") == "ytm"
                                                                     and (bad(set(x.get("ych") or [])) or x.get("id") in hidden))]
                for x in me["news"]:        # (nor named under Tidal's: it would be listed if that were dismissed)
                    if x.get("artistId") == aid and x.get("also"):
                        x["also"] = [t for t in x["also"] if not (isinstance(t, dict) and t.get("src") == "ytm" and (
                            bad(set((t.get("row") or {}).get("ych") or [])) or t.get("id") in hidden))]
            tkeys = set((self._d["known"].get(aid) or {}).get("keys") or [])
            if not rows:                    # (nothing of theirs: not noted, so what's found first isn't news)
                known["checked"] = now
                self._save()
                return 0
            first = known.get("keys") is None
            have = set(known.get("keys") or [])
            fresh = {}
            for r in rows:
                a = {"title": r.get("title"), "artist": r.get("artist") or name,
                     "type": YTM_TYPES.get(str(r.get("type") or "").lower(), "ALBUM")}
                k = release_key(a)
                if k in have or first or (r.get("year") or 0) < cut or k in fresh or k in owned or r["id"] in noted:
                    continue
                fresh[k] = {**r, **a}
            known["keys"] = sorted(have | {release_key({"title": r.get("title"), "artist": r.get("artist") or name,
                                                        "type": YTM_TYPES.get(str(r.get("type") or "").lower(), "ALBUM")})
                                           for r in rows})
            known["checked"] = now
            tcopy = {k: t for k, t in tcopy.items() if k in fresh}
            tk = self._d["known"].get(aid)
            if tcopy and tk and tk.get("keys") is not None:
                tk["keys"] = sorted(set(tk["keys"]) | set(tcopy))
            byk = {}
            for r in rows:
                byk.setdefault(release_key(_ytm_release(r, name)), r)
            told = 0
            for uid, me in self._d["people"].items():
                if aid not in (me.get("artists") or {}) or not self.can_ytm(uid):
                    continue
                aname = me["artists"][aid]["name"]
                # (new here: told, with Tidal's copy when Tidal has it, though Tidal knew it before - out on Tidal months
                # ago, as FADE was; before 2026-12-23 one Tidal knew already wasn't news. The service they put first
                # goes in first, the other named in its "also".)
                rank = {s: i for i, s in enumerate(services_of(me)["order"])}
                for k, a in fresh.items():
                    xs = [_ytm_row(a, k, aid, aname, now, want)]
                    if k in tcopy and self.can(uid):
                        xs.append(_tidal_row(tcopy[k], k, aid, aname, now))
                    for x in sorted(xs, key=lambda x: rank.get(x["src"], 99)):
                        if self._link(me, x, now):
                            told += 1
                # (and Tidal's told of before, any of theirs here, seen here before or not: YouTube Music's copy too)
                for k in _missing_copy(me, aid, byk, "ytm") - set(fresh):
                    self._link(me, _ytm_row(byk[k], k, aid, aname, now, want), now)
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
