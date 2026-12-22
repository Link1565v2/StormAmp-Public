"""Remote control ("Play on…", like Spotify Connect): each person's open StormAmp players
(the web app in a browser, a TV, the Android app's player) tell the server what they're
playing, and any of that person's apps can see them and send them commands.

Only the person's own players: everything here is kept per signed-in person (uid), so a TV
on someone else's profile isn't seen. Nothing is written to disk; a server restart forgets
the players, which tell it again within seconds.

A player:
  POST /api/remote/bye    {id}                              switched off, put away, closed: off
                                                            the list at once (else it drops off
                                                            once it's stopped asking, GONE)
  POST /api/remote/state  {id, name, kind, state, queue?}   on every change (and the queue,
                                                            around the current track, when it changed)
                          caps?: ["lent-direct", ...]       what this player can do (5 Dec 2026, lent
                                                            songs: lent.py); kept until it says again
  GET  /api/remote/wait?id=&after=N                         held open until there's a command
                                                            (or WAIT seconds); also says it's still there
A remote:
  GET  /api/remote/devices?v=N                              held open until something changed
  GET  /api/remote/poll?v=N[&id=&after=N]                   both in one (the web app: a browser has
                                                            only six connections to a server)
  GET  /api/remote/queue?id=                                a player's queue
  POST /api/remote/command {to, cmd, arg}                   play, pause, toggle, next, prev, seek,
                                                            jump, shuffle, repeat, volume, load, add,
                                                            remove ({ratingKey}: a song out of the
                                                            queue, for parties: party.py), stop,
                                                            name (the player keeps its new name),
                                                            viz (a TV's visualiser: {set, style, open}),
                                                            video (true / false: its music videos on or
                                                            off, kept there as its own film button is;
                                                            17 Dec 2026),
                                                            set ({crossfade, smart, level, autoplay, stream,
                                                            streamMobile}: its own playback settings, from the
                                                            controlling app's Settings; player.js remotePrefsSet
                                                            takes only those; 19 Dec 2026)
"""
import collections
import hashlib
import hmac
import ipaddress
import os
import re
import secrets
import threading
import time

WAIT = 25            # seconds a long poll is held (well under Cloudflare's 100)
GONE = WAIT + 15     # a player not heard from for this long has gone (closed, asleep)
LIVE = 5             # seconds between its asks that a player's still counted as answering
MAX_DEVICES = 12     # per person: the oldest goes
MAX_QUEUE = 2000     # tracks kept of a player's queue
MAX_CMDS = 50
STALE = 30          # seconds a command waits for its player (playing, pausing, skipping...)
# ...except adding a song to the queue or taking one out (a party): those change what's queued,
# not what's playing, so they're safe to run late. A phone that was asleep, in the background or
# off the network for a few minutes still gets the songs people added while it was away, instead
# of them going quietly nowhere.
SLOW = 15 * 60
QUEUE_CMDS = {"add", "remove"}
COMMANDS = {"play", "pause", "toggle", "next", "prev", "seek", "jump", "shuffle", "repeat",
            "volume", "load", "add", "remove", "stop", "name", "viz", "video", "set"}
KINDS = {"web", "tv", "phone", "cast"}
MAX_CAPS = 8         # what a player says it can do ("lent-direct"): this many, each this long at most
CAP = re.compile(r"[A-Za-z0-9._-]{1,20}")
# (the addresses a home network gives out, for `net`. Not Python's is_private: that also takes in
# ranges that are nobody's home, where a whole /24 must not count as one network)
HOME_NETS = [ipaddress.ip_network(n) for n in ("10.0.0.0/8", "172.16.0.0/12", "192.168.0.0/16")]
HOME_NET6 = ipaddress.ip_network("fc00::/7")


def lent_hidden(t):
    """A track as a player reported it; one lent by a phone ("lent:<id>", or with `lent`) only as its stand-in,
    whatever the player said of it (review 5 Dec 2026: a player open since before lent songs named them, and the
    name was shown in Activity and kept). As static/player.js lentHide."""
    if not isinstance(t, dict):
        return t
    rk, l = str(t.get("ratingKey") or ""), t.get("lent")
    if not rk.startswith("lent:") and not l:
        return t
    lid = str((l.get("id") if isinstance(l, dict) else "") or rk[5:])[:64]
    d = t.get("duration")
    return {"ratingKey": "lent:" + lid, "local": True, "lent": {"id": lid}, "title": "A song from your phone",
            "artist": "", "album": "", "duration": d if isinstance(d, (int, float)) and not isinstance(d, bool) else 0}


class Remote:
    def __init__(self):
        self.cv = threading.Condition()
        self.people = {}        # uid -> {device id -> device}
        self.ver = {}           # uid -> version of that person's device list (any change)
        self._net_secret = os.urandom(32)   # (for `net`: new each start, never kept or sent)

    # ---------------------------------------------------------------- helpers (hold cv)
    def _bump(self, uid):
        self.ver[uid] = self.ver.get(uid, 0) + 1
        self.cv.notify_all()

    def _prune(self, uid, now):
        devs = self.people.get(uid, {})
        dead = [k for k, d in devs.items() if now - d["seen"] > GONE and not d["waiting"]]
        for k in dead:
            del devs[k]
        if dead:
            self._bump(uid)

    def _device(self, uid, did, now):
        devs = self.people.setdefault(uid, {})
        d = devs.get(did)
        if d is None:
            while len(devs) >= MAX_DEVICES:
                del devs[min(devs, key=lambda k: devs[k]["seen"])]
            d = devs[did] = {"id": did, "name": "StormAmp", "kind": "web", "seen": now, "waiting": 0,
                             "state": {}, "at": now, "queue": None, "qver": 0, "told": False, "listed": True,
                             "net": secrets.token_hex(4), "caps": [],     # (no address known yet: like no other's)
                             "cmds": collections.deque(maxlen=MAX_CMDS), "cseq": 0}
            self._bump(uid)
        d["seen"] = now
        return d

    @staticmethod
    def _check_id(did):
        did = str(did or "")
        if not (0 < len(did) <= 80) or not all(c.isalnum() or c in "-_." for c in did):
            raise ValueError("Bad device id")
        return did

    def net(self, uid, ip):
        """`net` for a player at this address (5 Dec 2026, lent songs: a phone offers its song straight
        to a player only when both have the same one): 8 hex digits that are the same for two of
        one person's players that look to be on the same network, and say nothing else - an HMAC,
        with a secret made new each start, of the address's /24 if it's a home network's (10.x,
        172.16-31.x, 192.168.x; an fc00::/7 IPv6 one's /64), else the whole address (two players
        behind one router, asking through the web address). An app at home on the LAN address and another through the public one don't
        match: then the direct way just isn't offered. No address, or one that can't be read: a
        random one, which matches nothing."""
        try:
            a = ipaddress.ip_address(str(ip or "").strip())
            if a.version == 6 and a.ipv4_mapped:
                a = a.ipv4_mapped
        except ValueError:
            return secrets.token_hex(4)
        if a.is_loopback:
            where = "loopback"                          # (a page on the server's own PC: only like itself)
        elif a.version == 4 and any(a in n for n in HOME_NETS):
            where = "lan4:" + str(ipaddress.ip_network(f"{a}/24", strict=False))
        elif a.version == 6 and a in HOME_NET6:
            where = "lan6:" + str(ipaddress.ip_network(f"{a}/64", strict=False))
        else:
            where = "at:" + str(a)
        return hmac.new(self._net_secret, f"{uid}|{where}".encode("utf-8"), hashlib.sha256).hexdigest()[:8]

    @staticmethod
    def _caps(said):
        """What a player says it can do, as kept and passed on: short plain words, a few at most."""
        if not isinstance(said, list):
            return []
        out = []
        for c in said:
            if isinstance(c, str) and CAP.fullmatch(c) and c not in out:
                out.append(c)
        return out[:MAX_CAPS]

    # ---------------------------------------------------------------- a player
    def state(self, uid, body, ip=None):
        """`ip`: the address the report came from (app.py's _ip()), for `net`; none given, it's
        left as it was."""
        did = self._check_id(body.get("id"))
        now = time.time()
        with self.cv:
            d = self._device(uid, did, now)
            d["told"] = True
            if ip is not None:
                d["net"] = self.net(uid, ip)
            if "caps" in body:                      # (not said this time: as it last said)
                d["caps"] = self._caps(body.get("caps"))
            d["name"] = str(body.get("name") or d["name"])[:60]
            if body.get("kind") in KINDS:
                d["kind"] = body["kind"]
            # A Chromecast, said by the page that's controlling it (static/cast.js): it's in
            # Activity like any other player, but not in "Play on…", where it would be a player
            # that never answers - the page there offers its own Chromecasts instead.
            d["listed"] = bool(body.get("listed", True))
            st = body.get("state")
            if isinstance(st, dict):
                if isinstance(st.get("track"), dict):
                    st = {**st, "track": lent_hidden(st["track"])}
                d["state"], d["at"] = st, now
            q = body.get("queue")
            if isinstance(q, dict) and isinstance(q.get("tracks"), list):
                d["queue"] = {"tracks": [lent_hidden(t) for t in q["tracks"][:MAX_QUEUE]], "index": int(q.get("index") or 0),
                              "from": str(q.get("from") or "")[:200], "shuffled": bool(q.get("shuffled"))}
                d["qver"] += 1
            self._bump(uid)
        return {"ok": True}

    def wait(self, uid, did, after):
        """Commands for this player after number `after` (held up to WAIT seconds). The
        first call gives after=-1: the player starts fresh, so commands sent before it
        opened aren't run now."""
        did = self._check_id(did)
        end = time.time() + WAIT
        with self.cv:
            d = self._device(uid, did, time.time())
            if after < 0:
                d["acked"] = d["cseq"]
                return {"cmds": [], "after": d["cseq"], "hello": not d["told"]}
            after = min(after, d["cseq"])           # (the server restarted, or forgot it: its numbers start again)
            d["acked"] = after                      # (it has had everything up to here: pending)
            if not d["told"]:                       # (...so it needs telling what the player is, now)
                return {"cmds": [], "after": after, "hello": True}
            d["waiting"] += 1
            try:
                while True:
                    # (not old ones: a phone waking from sleep mustn't start playing. Adding to
                    # the queue is different - see SLOW - so those wait much longer.)
                    now_ = time.time()
                    new = [c for c in d["cmds"] if c["seq"] > after
                           and now_ - c["sent"] < (SLOW if c["cmd"] in QUEUE_CMDS else STALE)]
                    left = end - time.time()
                    if new or left <= 0 or self.people.get(uid, {}).get(did) is not d:
                        break
                    self.cv.wait(left)
            finally:
                d["waiting"] -= 1
                d["seen"] = time.time()
            # hello: the server doesn't know this player (it restarted): tell it again (POST state)
            return {"cmds": new, "after": max([after] + [c["seq"] for c in new]), "hello": not d["told"]}

    # ---------------------------------------------------------------- a remote
    def _list(self, uid):
        devs = sorted(self.people.get(uid, {}).values(), key=lambda d: d["name"].lower())
        now = time.time()
        # live: asking for its commands right now (a player always is, between one ask and
        # the next): one that isn't has stopped (switched off, asleep) and soon drops off
        return [{"id": d["id"], "name": d["name"], "kind": d["kind"], "state": d["state"], "at": d["at"],
                 "qver": d["qver"], "live": bool(d["waiting"]) or now - d["seen"] < LIVE,
                 "net": d["net"], "caps": list(d["caps"])}
                for d in devs if d.get("listed", True)]

    def playing(self, recent=15 * 60):
        """For Activity: what everyone's players have on (playing, or paused in the last
        `recent` seconds): [{"uid", "device", "kind", "state", "at"}]."""
        now = time.time()
        out = []
        with self.cv:
            for uid, devs in self.people.items():
                for d in devs.values():
                    st = d["state"] or {}
                    if not isinstance(st.get("track"), dict) or now - d["seen"] > GONE:
                        continue
                    if st.get("playing") or now - d["at"] < recent:
                        out.append({"uid": uid, "id": d["id"], "device": d["name"], "kind": d["kind"],
                                    "listed": d.get("listed", True), "state": st, "at": d["at"]})
        return out

    def devices(self, uid, v):
        """The person's players, once their version isn't `v` (held up to WAIT seconds)."""
        r = self.poll(uid, None, 0, v)
        return {"v": r["v"], "now": r["now"], "devices": r.get("devices") or self._locked_list(uid)}

    def _locked_list(self, uid):
        with self.cv:
            return self._list(uid)

    def version(self, uid):
        """This person's device-list version as it is now, without waiting. It changes whenever
        one of their players says what it's playing, so a party's poll watches it (party.py)."""
        with self.cv:
            return self.ver.get(uid, 0)

    def device(self, uid, did):
        """One of the person's players as it is now (its state and queue), or None."""
        with self.cv:
            d = self.people.get(uid, {}).get(self._check_id(did)) if did else None
            if d is None:
                return None
            now = time.time()
            return {"id": d["id"], "name": d["name"], "kind": d["kind"], "state": d["state"], "at": d["at"],
                    "queue": d["queue"], "qver": d["qver"],
                    "live": bool(d["waiting"]) or now - d["seen"] < LIVE,
                    "net": d["net"], "caps": list(d["caps"])}

    def poll(self, uid, did, after, v):
        """A web page's one long poll: commands for its player `did` after number `after`
        (none if did is None), and the person's players once their version isn't `v`.
        Held until there's either, or WAIT seconds."""
        if did is not None:
            did = self._check_id(did)
        end = time.time() + WAIT
        with self.cv:
            d = self._device(uid, did, time.time()) if did else None
            fresh = d is not None and after < 0     # (see wait: commands from before it opened aren't run)
            if fresh:
                after = d["cseq"]
            elif d is not None:
                after = min(after, d["cseq"])       # (the server restarted, or forgot it: see wait)
            if d is not None:
                d["acked"] = after                  # (it has had everything up to here: pending)
            if d is not None:
                d["waiting"] += 1
            new = []
            try:
                while True:
                    now = time.time()
                    self._prune(uid, now)
                    if d is not None:
                        new = [c for c in d["cmds"] if c["seq"] > after and now - c["sent"] < STALE]
                    cur = self.ver.get(uid, 0)
                    left = end - now
                    if fresh or new or cur != v or left <= 0 or (d is not None and (not d["told"] or self.people.get(uid, {}).get(did) is not d)):
                        break
                    self.cv.wait(min(left, 10))   # (wakes now and then to drop players that went)
            finally:
                if d is not None:
                    d["waiting"] -= 1
                    d["seen"] = time.time()
            out = {"cmds": new, "after": max([after] + [c["seq"] for c in new]), "v": cur, "now": now,
                   "hello": d is not None and not d["told"]}
            if cur != v:
                out["devices"] = self._list(uid)
            return out

    def pending(self, uid, did, cmd="add"):
        """The arguments of the `cmd` commands sent to this player that it hasn't picked up yet
        (its next wait or poll says how far it has got). A party asks, so a song on its way to
        the player isn't added twice (app.py _party_queued)."""
        with self.cv:
            d = self.people.get(uid, {}).get(self._check_id(did)) if did else None
            if d is None:
                return []
            now, acked = time.time(), d.get("acked", 0)
            return [c["arg"] for c in d["cmds"] if c["cmd"] == cmd and c["seq"] > acked and now - c["sent"] < SLOW]

    def queue(self, uid, did):
        with self.cv:
            d = self.people.get(uid, {}).get(self._check_id(did))
            if d is None:
                raise LookupError("That player has gone")
            return {"queue": d["queue"], "qver": d["qver"], "state": d["state"], "at": d["at"], "now": time.time()}

    def bye(self, uid, body):
        """The player's gone (switched off, put away, closed): off the list now."""
        did = self._check_id(body.get("id"))
        with self.cv:
            if self.people.get(uid, {}).pop(did, None) is not None:
                self._bump(uid)
        return {"ok": True}

    def command(self, uid, body):
        did = self._check_id(body.get("to"))
        cmd = body.get("cmd")
        if cmd not in COMMANDS:
            raise ValueError("Unknown command")
        with self.cv:
            self._prune(uid, time.time())
            d = self.people.get(uid, {}).get(did)
            if d is None:
                raise LookupError("That player has gone (closed, or asleep)")
            d["cseq"] += 1
            d["cmds"].append({"seq": d["cseq"], "cmd": cmd, "arg": body.get("arg"), "sent": time.time()})
            self.cv.notify_all()
        return {"ok": True}
