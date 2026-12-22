r"""Parties (2026-11-16), like Spotify's Jam: one person's player is the one playing, and the
people they invite add songs to its queue, which everyone watching sees change.

A party is pinned to one live player of the host's (remote.py: the web player, the Android
app's own player, a TV). Adds reach it as the remote's "add" command, and the queue everyone
sees is the queue that player already reports to the server. So nothing here plays music, and
a party works the same whichever kind of player is hosting.

Who can join is the host's choice when they start it:
  "server"  only people signed in to this StormAmp (their Plex account)
  "link"    anyone with the link as well, with no account ("a guest")

A guest is a party-only sign-in: this file hands out a token (only its SHA-256 is kept, as
auth.py does for sessions) that reaches the party's own endpoints and nothing else (app.py
PARTY_GUEST). **A guest is never streamed a note of music** - they see what's playing and add
to it; the music comes out of the host's player. That keeps the rule that a link never plays
StormAmp's music to someone without an account.

What anyone in a party can do: add songs to the end of the queue, see the whole queue with who
added what, and take out or move songs they added themselves that haven't played yet. Playing,
pausing and skipping stay with the host, as does ending the party and saving it as a playlist.

Nothing is written to disk: a server restart ends every party (the players say what they're
playing again within seconds, and the host can start another).
"""
import hashlib
import secrets
import threading
import time

WAIT = 25                # seconds a long poll is held (well under Cloudflare's 100)
MAX_PARTIES = 8          # at once on this server (per host: ONE_EACH)
MAX_MEMBERS = 40         # per party, the host counted
MAX_ADDS = 2000          # remembered of a party's adds (who added what)
MAX_HELD = 200           # songs held for a player that has gone quiet, until it's back
MAX_GUESTS = 200         # guest sign-ins kept at once
# (audit 2026-11-27 L5: one person with the link could join as guest after guest and keep polling, so the party was
# full for everyone else. Not a few per address: a houseful on one Wi-Fi opening the public link all come through the
# proxy as the router's one address, and is never turned away (deep review 2026-11-21). So one address may fill at
# most half the guest places, and the last places of all are kept for people with an account)
GUESTS_PER_IP = 15       # guests in one party from one address at once
MAX_GUEST_MEMBERS = MAX_MEMBERS - 10   # guests in one party: the last places are kept for people with an account
GUEST_ADD_MAX = 5        # songs a guest adds in one go (the guest page adds one at a time)
IDLE = 6 * 3600          # a party nobody has touched for this long is over
GUEST_SECS = 12 * 3600   # how long a guest's party sign-in lasts
GUEST_IDLE = 1800        # s a guest's page can stop asking before their place is let go
GONE = 90                # a member whose page stopped asking has left
NAME_MAX = 40
TITLE_MAX = 60
WHO = ("server", "link")
NEXTS = ("host", "all")  # who may put a song in next, rather than at the end: the host's choice
ADDERS = ("all", "host") # who may add songs at all: everyone in it, or (for now) only the host
WAITING = 15 * 60        # a song added but not in the host's queue yet is "waiting" for this long
                         # (remote.py SLOW: how long its player has to pick the add up)
# No 0/O, 1/I/L, 5/S, 8/B: a code gets read out loud and typed in
CODE_CHARS = "ACDEFGHJKMNPQRTUVWXY2346789"
CODE_LEN = 6


OUT_MSG = "The person hosting took you out of this party"
JUST_ADDED = 20          # a song added this many seconds ago may not show in the player's queue yet


def _hash(token):
    return hashlib.sha256(token.encode("ascii", "replace")).hexdigest()


_FACE_SALT = secrets.token_hex(16)   # (new each run: the keys mean nothing outside this server)


def face_key(code, mid):
    """A member's picture key, for their party's pages: it doesn't say who they are (no uid,
    nothing that works in another party), only lets the party's own pages ask for the picture."""
    return _hash(f"{_FACE_SALT}:{code}:{mid}")[:16]


def _check_settings(who, nexts, adders):
    if who not in WHO:
        raise PartyError(400, "Who can join: people on this server, or anyone with the link")
    if nexts not in NEXTS:
        raise PartyError(400, "Who can play a song next: the host, or anyone in the party")
    if adders not in ADDERS:
        raise PartyError(400, "Who can add songs: everyone in the party, or only the host")


def clean_name(name, fallback=""):
    name = " ".join(str(name or "").split())[:NAME_MAX]
    return name or fallback


class PartyError(Exception):
    def __init__(self, status, msg):
        super().__init__(msg)
        self.status = status


class Parties:
    def __init__(self):
        self.cv = threading.Condition()
        self._parties = {}      # code -> party
        self._guests = {}       # sha256(token) -> {"code", "mid", "exp"}

    # ---------------------------------------------------------------- helpers (hold cv)
    def _bump(self, party):
        party["ver"] += 1
        self.cv.notify_all()

    def _sweep(self, now=None):
        """Parties nobody has touched for IDLE, and guest sign-ins past their time."""
        now = now or time.time()
        for code in [c for c, p in self._parties.items() if now - p["touched"] > IDLE]:
            self._parties[code]["ended"] = True
            self._bump(self._parties[code])
            del self._parties[code]
        for h in [h for h, g in self._guests.items() if g["exp"] < now]:
            del self._guests[h]
        # guests whose page stopped asking for GUEST_IDLE: their place let go, so a link can't be used to fill a
        # party (or the server's guests) for the 12 hours a guest sign-in lasts (audit 2026-11-20). What they
        # added stays; opening the link again joins them again.
        for p in self._parties.values():
            for mid in [m for m, x in p["members"].items() if x.get("guest") and now - x.get("seen", now) > GUEST_IDLE]:
                del p["members"][mid]
                for h in [h for h, g in self._guests.items() if g["mid"] == mid]:
                    del self._guests[h]
                self._bump(p)

    def _get(self, code):
        p = self._parties.get(str(code or "").strip().upper())
        if p is None:
            raise PartyError(404, "That party is over, or the code is wrong")
        return p

    @staticmethod
    def _member(party, mid):
        m = party["members"].get(mid)
        if m is None:
            if mid in party.get("out", ()):
                raise PartyError(403, OUT_MSG)
            raise PartyError(403, "You're not in that party. Join it again")
        m["seen"] = time.time()
        return m

    def _code(self):
        while True:
            code = "".join(secrets.choice(CODE_CHARS) for _ in range(CODE_LEN))
            if code not in self._parties:
                return code

    # ---------------------------------------------------------------- the host
    def start(self, uid, host_name, device, device_name, title, who, nexts="host", adders="all",
              guest_tidal=False):
        """Start a party on one of this person's players. One each: starting another ends theirs."""
        _check_settings(who, nexts, adders)
        device = str(device or "")
        if not device:
            raise PartyError(400, "Which player is playing?")
        host_name = clean_name(host_name, "Someone")
        title = clean_name(title, f"{host_name}'s Party")[:TITLE_MAX]
        now = time.time()
        with self.cv:
            self._sweep(now)
            for code in [c for c, p in self._parties.items() if p["host"] == uid]:   # ONE_EACH
                self._end(code)
            if len(self._parties) >= MAX_PARTIES:
                raise PartyError(409, f"There are already {MAX_PARTIES} parties on this server")
            code = self._code()
            party = self._parties[code] = {
                "code": code, "host": uid, "hostName": host_name, "device": device,
                "deviceName": clean_name(device_name, "a player"), "title": title, "who": who,
                "next": nexts, "adders": adders, "guestTidal": bool(guest_tidal),
                "since": now, "touched": now, "ver": 1, "ended": False,
                "members": {uid: {"mid": uid, "uid": uid, "name": host_name, "guest": False,
                                  "host": True, "since": now, "seen": now}},
                "adds": [],     # [{"key", "mid", "name", "title", "artist", "at"}]
                "held": [],     # songs whose player had gone when they were added: sent when it's back
                "out": set(),   # members the host took out: they can't come back in (as themself)
            }
            return dict(party)

    def end(self, code, uid):
        with self.cv:
            p = self._get(code)
            if p["host"] != uid:
                raise PartyError(403, "Only the person hosting can end a party")
            self._end(p["code"])
            return {"ok": True}

    def _end(self, code):
        p = self._parties.pop(code, None)
        if p is None:
            return
        p["ended"] = True
        self._bump(p)
        for h in [h for h, g in self._guests.items() if g["code"] == code]:
            del self._guests[h]

    def host_device_changed(self, uid, device, device_name=""):
        """The host moved the party's music to another of their players (Bring Here, Play on…'s
        move): the party goes with it - adds, take-backs and the queue everyone sees are that
        player's now. The code of the party moved, or None if they aren't hosting one."""
        with self.cv:
            for p in self._parties.values():
                if p["host"] == uid and device:
                    if p["device"] != device:
                        p["device"] = device
                        p["deviceName"] = clean_name(device_name, p["deviceName"])
                        p["touched"] = time.time()
                        self._bump(p)
                    return p["code"]
            return None

    def settings(self, code, uid, title=None, who=None, nexts=None, adders=None, guest_tidal=None):
        """The host changes their party while it's on. Only what's given changes. Closing it to
        guests (who: link -> server) takes the guests out of it, and their party sign-ins with them.
        (the party, how many guests were taken out)"""
        with self.cv:
            p = self._get(code)
            if p["host"] != uid:
                raise PartyError(403, "Only the person hosting can change the party")
            _check_settings(who or p["who"], nexts or p.get("next", "host"), adders or p.get("adders", "all"))
            out = 0
            if title is not None:
                p["title"] = clean_name(title, p["title"])[:TITLE_MAX]
            if nexts:
                p["next"] = nexts
            if adders:
                p["adders"] = adders
            if guest_tidal is not None:
                p["guestTidal"] = bool(guest_tidal)
            if who and who != p["who"]:
                p["who"] = who
                if who == "server":
                    gone = [mid for mid, m in p["members"].items() if m["guest"]]
                    for mid in gone:
                        del p["members"][mid]
                    for h in [h for h, g in self._guests.items() if g["code"] == p["code"]]:
                        del self._guests[h]
                    out = len(gone)
            p["touched"] = time.time()
            self._bump(p)
            return dict(p), out

    def may_add(self, code, mid):
        """May this member add songs? The host always; the others unless the host has, for now,
        kept adding to themself."""
        with self.cv:
            p = self._get(code)
            m = self._member(p, mid)
            return bool(m["host"] or p.get("adders", "all") == "all")

    def guest_tidal(self, code):
        """Has the host let this party's guests search Tidal (and add what they find)?"""
        with self.cv:
            return bool(self._get(code).get("guestTidal"))

    def of_host(self, uid):
        with self.cv:
            self._sweep()
            for p in self._parties.values():
                if p["host"] == uid:
                    return dict(p)
            return None

    # ---------------------------------------------------------------- joining
    def listing(self, uid):
        """The parties on this server, for someone signed in: they are all theirs to join, whether
        or not the host also let guests in with a link ("who" only ever widens who may join).
        Nothing about the music is in here - that comes with the party itself."""
        with self.cv:
            self._sweep()
            out = [{"code": p["code"], "title": p["title"], "host": p["hostName"],
                    "hosting": p["host"] == uid, "in": uid in p["members"],
                    "people": len(p["members"]), "since": p["since"]}
                   for p in self._parties.values()]
            return sorted(out, key=lambda x: x["since"])

    def at(self, code, signed_in=True):
        """What a party link leads to, for someone who hasn't joined yet: its name, who's hosting
        and how many are there. Only a party that takes guests, and nothing about the music."""
        with self.cv:
            self._sweep()
            p = self._get(code)
            if p["who"] != "link":
                if not signed_in:       # (the same answer as no party at all: codes can't be found by trying them)
                    raise PartyError(404, "That party is over, or the code is wrong")
                raise PartyError(403, "This party is for people signed in to this StormAmp")
            return {"code": p["code"], "title": p["title"], "host": p["hostName"],
                    "people": len(p["members"]), "full": len(p["members"]) >= MAX_MEMBERS}

    def join(self, code, uid=None, name=None, ip=None):
        """Someone joins: a signed-in person (uid), or a guest of a "link" party (uid None), from
        the address `ip` (a guest: GUESTS_PER_IP from one, MAX_GUEST_MEMBERS in all).
        Returns (party, mid, guest token or None)."""
        now = time.time()
        with self.cv:
            self._sweep(now)
            p = self._get(code)
            if uid is None and p["who"] != "link":
                raise PartyError(404, "That party is over, or the code is wrong")
            if uid is not None and uid in p.get("out", ()):
                raise PartyError(403, OUT_MSG)
            if uid is not None:
                mid, token = uid, None
                there = p["members"].get(mid)
                if there:
                    there["seen"] = now
                    p["touched"] = now
                    return dict(p), mid, None
            else:
                if len(self._guests) >= MAX_GUESTS:
                    raise PartyError(429, "Too many guests on this server just now. Try again in a while")
                guests = [m for m in p["members"].values() if m["guest"]]
                if len(guests) >= MAX_GUEST_MEMBERS and len(p["members"]) < MAX_MEMBERS:
                    raise PartyError(409, "This party has all the guests it can take. People with an account here can still join")
                if ip and sum(1 for m in guests if m.get("ip") == ip) >= GUESTS_PER_IP:
                    raise PartyError(429, f"{GUESTS_PER_IP} guests have already joined from this connection. "
                                          "Leave the party on one of them first")
                mid, token = "g" + secrets.token_hex(8), "spg_" + secrets.token_urlsafe(32)
            if len(p["members"]) >= MAX_MEMBERS:
                raise PartyError(409, f"This party is full ({MAX_MEMBERS} people)")
            who = clean_name(name, "Guest" if uid is None else "Someone")
            p["members"][mid] = {"mid": mid, "uid": uid, "name": who, "guest": uid is None,
                                 "host": False, "since": now, "seen": now,
                                 **({"ip": str(ip)} if uid is None and ip else {})}   # (never shown: snapshot)
            if token:
                self._guests[_hash(token)] = {"code": p["code"], "mid": mid, "exp": now + GUEST_SECS}
            p["touched"] = now
            self._bump(p)
            return dict(p), mid, token

    def guest(self, token):
        """(code, mid) for a guest's party token, else None."""
        if not token or not token.startswith("spg_"):
            return None
        with self.cv:
            self._sweep()
            g = self._guests.get(_hash(token))
            if not g or g["code"] not in self._parties:
                return None
            if g["mid"] not in self._parties[g["code"]]["members"]:
                return None
            return g["code"], g["mid"]

    def leave(self, code, mid):
        with self.cv:
            p = self._get(code)
            if p["host"] == mid:
                raise PartyError(400, "The person hosting ends the party instead of leaving it")
            if p["members"].pop(mid, None) is not None:
                p["touched"] = time.time()
                self._bump(p)
            for h in [h for h, g in self._guests.items() if g["code"] == p["code"] and g["mid"] == mid]:
                del self._guests[h]
            return {"ok": True}

    def kick(self, code, uid, mid):
        """The host takes someone out of their party. Their page hears so at once (their next
        look gets OUT_MSG), a guest's party sign-in stops working, and someone with an account
        can't join this party again. (A guest has no account to know again: the link would let
        them in as a new guest. Closing the party to guests, Party Settings, stops that.)"""
        with self.cv:
            p = self._get(code)
            if p["host"] != uid:
                raise PartyError(403, "Only the person hosting can take someone out of the party")
            if mid == p["host"]:
                raise PartyError(400, "The person hosting ends the party instead")
            m = p["members"].pop(mid, None)
            if m is None:
                raise PartyError(404, "They aren't in the party any more")
            p.setdefault("out", set()).add(mid)
            for h in [h for h, g in self._guests.items() if g["code"] == p["code"] and g["mid"] == mid]:
                del self._guests[h]
            p["touched"] = time.time()
            self._bump(p)
            return m["name"]

    # ---------------------------------------------------------------- the queue
    def on_the_way(self, code, recent=JUST_ADDED):
        """Keys of songs added that the player's queue may not show yet: those held for a player
        that had gone, and those added in the last few seconds (picked up, but the player may
        not have said what its queue is now yet). app.py adds those the player hasn't picked up."""
        with self.cv:
            p = self._get(code)
            now = time.time()
            return ({a["key"] for a in p["adds"] if now - a["at"] < recent}
                    | {str(t.get("ratingKey") or "") for t in p["held"]})

    def note_adds(self, code, mid, tracks):
        """Songs this member just sent to the host's player, so the party can say who added them."""
        with self.cv:
            p = self._get(code)
            m = self._member(p, mid)
            now = time.time()
            for t in tracks:
                p["adds"].append({"key": str(t.get("ratingKey") or ""), "mid": mid, "name": m["name"],
                                  "acct": not m["guest"],
                                  "title": str(t.get("title") or "")[:200],
                                  "artist": str(t.get("artist") or "")[:200], "at": now})
            del p["adds"][:max(0, len(p["adds"]) - MAX_ADDS)]
            p["touched"] = now
            self._bump(p)
            return len(tracks)

    def hold(self, code, tracks):
        """The host's player had gone (closed, asleep, off the network) when these were added:
        the party keeps them until it comes back, instead of the songs going nowhere. They show
        as waiting meanwhile (app.py), because that player's queue hasn't got them."""
        with self.cv:
            p = self._get(code)
            p["held"] = (p["held"] + list(tracks))[-MAX_HELD:]
            p["touched"] = time.time()
            self._bump(p)

    def unhold(self, code, key):
        """Take a song back out of those held for a player that had gone (it was added, then
        taken back before the player was there to get it). How many were dropped."""
        with self.cv:
            p = self._get(code)
            key = str(key or "")
            keep = [t for t in p["held"] if str(t.get("ratingKey") or "") != key]
            n, p["held"] = len(p["held"]) - len(keep), keep
            if n:
                self._bump(p)
            return n

    def take_held(self, code):
        """The songs held for the player, to send now that it's back (and clears them)."""
        with self.cv:
            p = self._parties.get(str(code or "").upper())
            if not p or not p["held"]:
                return []
            held, p["held"] = p["held"], []
            self._bump(p)
            return held

    def added_by(self, code, mid, key):
        """Did this member add this song (and is it still theirs to take out)?"""
        with self.cv:
            p = self._get(code)
            self._member(p, mid)
            key = str(key or "")
            if p["host"] == mid:
                return True              # the host's player, the host's queue
            return any(a["key"] == key and a["mid"] == mid for a in p["adds"])

    def may_next(self, code, mid):
        """May this member put a song in next, rather than at the end? The host always may; the
        others only if the host chose that when they started the party."""
        with self.cv:
            p = self._get(code)
            m = self._member(p, mid)
            return bool(m["host"] or p.get("next") == "all")

    def drop_add(self, code, key):
        """That song is out of the queue: the party forgets one add of it."""
        with self.cv:
            p = self._parties.get(str(code or "").upper())
            if not p:
                return
            for i in range(len(p["adds"]) - 1, -1, -1):
                if p["adds"][i]["key"] == str(key or ""):
                    del p["adds"][i]
                    break
            p["touched"] = time.time()
            self._bump(p)

    def snapshot(self, code, mid):
        """What the party looks like now, for whoever's asking (not the queue: app.py adds
        that from the host's player, which reports it already)."""
        with self.cv:
            p = self._get(code)
            m = self._member(p, mid)
            now = time.time()
            p["touched"] = now
            people = sorted(p["members"].values(), key=lambda x: (not x["host"], x["since"]))
            return {"code": p["code"], "title": p["title"], "host": p["hostName"], "who": p["who"],
                    "device": p["deviceName"], "since": p["since"], "ver": p["ver"],
                    "next": p.get("next", "host"), "mayNext": bool(m["host"] or p.get("next") == "all"),
                    "adders": p.get("adders", "all"), "mayAdd": bool(m["host"] or p.get("adders", "all") == "all"),
                    "guestTidal": bool(p.get("guestTidal")),
                    # (the host's own page: which of their players it's on, so it knows whether
                    # what they queue here lands in the party or only on the device they're using)
                    **({"deviceId": p["device"]} if m["host"] else {}),
                    "me": {"mid": mid, "name": m["name"], "guest": m["guest"], "host": m["host"]},
                    "people": [{"name": x["name"], "guest": x["guest"], "host": x["host"],
                                "here": now - x["seen"] < GONE, "since": x["since"],
                                # (a picture for those with an account: the server fetches it)
                                **({"pic": face_key(p["code"], x["mid"])} if not x["guest"] else {}),
                                **({"mid": x["mid"]} if m["host"] else {})} for x in people],
                    # who added each song still in the queue, and whether it was this member
                    "adds": {a["key"]: {"name": a["name"], "mine": a["mid"] == mid, "at": a["at"],
                                        **({"pic": face_key(p["code"], a["mid"])} if a.get("acct") else {}),
                                        "title": a["title"], "artist": a["artist"]} for a in p["adds"]}}

    def face_of(self, code, mid, key):
        """The account (uid) whose picture this is, for a member of this party asking (a guest
        too), or None: someone with an account who is, or was, in it - never a guest."""
        with self.cv:
            p = self._get(code)
            self._member(p, mid)
            for x in p["members"].values():
                if not x["guest"] and x.get("uid") and face_key(p["code"], x["mid"]) == key:
                    return x["uid"]
            for a in p["adds"]:
                if a.get("acct") and face_key(p["code"], a["mid"]) == key:
                    return a["mid"]          # (an account's member id is its uid)
            return None

    def host_of(self, code, mid=None):
        """(host uid, device id) for sending the party's commands; checks the member if given."""
        with self.cv:
            p = self._get(code)
            if mid is not None:
                self._member(p, mid)
            p["touched"] = time.time()
            return p["host"], p["device"]

    def poll(self, code, mid, v, other=None, other_v=None):
        """Held until the party changes (someone joins or leaves, a song is added), until what
        the host's player is playing changes, until the party ends, or WAIT seconds.

        `other` is a function giving the host player's version (app.py passes remote.py's, which
        changes whenever one of that person's players says what it's playing). It's looked at
        every second rather than waited on, so one wait covers both sides.
        """
        end = time.time() + WAIT
        with self.cv:
            p = self._get(code)
            self._member(p, mid)
            while True:
                gone = p["ended"] or self._parties.get(p["code"]) is not p
                ov = None if other is None else other()
                left = end - time.time()
                if gone or p["ver"] != v or (other is not None and ov != other_v) or left <= 0:
                    break
                self.cv.wait(min(left, 1.0))
                if p["code"] in self._parties:
                    self._member(p, mid)        # (still here: its page is asking)
            if gone:
                return {"ended": True, "ver": p["ver"], "now": time.time()}
            return {"ended": False, "ver": p["ver"], "otherVer": ov, "now": time.time(),
                    "party": self.snapshot(p["code"], mid) if p["ver"] != v else None}
