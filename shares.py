r"""Playlists shared between StormAmp's people (2026-11-10): a person shares a Plex playlist of
their own with others, each "read" (they can play it), "edit" (they can change its songs too) or
"full" (full rights: its songs, name, description and poster). Only its owner ever deletes it
(2026-11-15): the others can take it off their own list (leave).

Plex keeps each person's playlists to their own account, so a shared one stays its owner's: the
server reads it, and changes it, as its owner (app.py Handler._pl), and only that playlist.
Who it's shared with and deleting it stay the owner's; renaming it and its poster too, unless "full".

shares.json beside users.json: {playlist id: {"owner": uid, "with": {uid: "read" | "edit" | "full"}}}, and "_was"
{playlist id: owner} for every one that has ever been shared: whose it is stays known once the sharing ends, so a sync
someone else had into it (direction.py refuse_into) isn't taken for one into a playlist of their own.
"""
import jsonstore
import json
import os
import threading
import time

MODES = ("read", "edit", "full")
RANK = {m: i for i, m in enumerate(MODES)}


class Shares:
    def __init__(self, path):
        self.path = path
        self._lock = threading.Lock()
        self._server = None
        self._d = {}
        self._was = {}          # {playlist id: owner}: shared now or before (other_owner)
        self.unread = False     # (bind was tried and failed: whose playlists are whose isn't known just now)

    @staticmethod
    def _grants(d):
        return {str(pid): {"owner": s["owner"], "with": {u: m for u, m in s.get("with", {}).items() if m in MODES}}
                   for pid, s in (d.items() if isinstance(d, dict) else [])
                   if isinstance(s, dict) and isinstance(s.get("owner"), str) and isinstance(s.get("with", {}), dict)}

    def _save(self):
        jsonstore.save(self.path, {**self._d, **({"_was": self._was} if self._was else {}),
                                   **({"_server": self._server} if self._server else {})}, indent=1)

    def bind(self, machine, legacy_machine=None):
        """Activate tagged grants, or migrate the primary file for the last configured server."""
        if not machine:
            raise ValueError("Missing Plex machine identity")
        with self._lock:
            if self._server == machine:
                return
            self._server, self._d, self._was, self.unread = None, {}, {}, True
            data, source = jsonstore.load_with_source(self.path, {})
            tag = data.get("_server") if isinstance(data, dict) else None
            legacy = source == self.path and legacy_machine == machine and isinstance(data, dict) and "_server" not in data
            grants = self._grants(data) if tag == machine or legacy else {}
            if tag != machine:
                if source and data and not legacy:
                    jsonstore.set_aside(source, "unbound-" + time.strftime("%Y%m%d-%H%M%S"))
                jsonstore.reset(self.path, lambda: jsonstore.save(self.path, {**grants, "_server": machine}, indent=1))
            was = data.get("_was") if tag == machine else None
            self._was = {**{str(p): u for p, u in (was.items() if isinstance(was, dict) else []) if isinstance(u, str)},
                         **{p: s["owner"] for p, s in grants.items()}}
            self._server, self._d, self.unread = machine, grants, False

    def forget_plex(self, why):
        """Every share let go (another Plex server: its playlist numbers are other playlists there, audit 2026-11-20; the old file is kept as <file>.<why>)."""
        with self._lock:
            jsonstore.set_aside(self.path, why)       # (a copy that can't be made never keeps the old shares on)
            self._d, self._was, self._server = {}, {}, None
            # (the copy before would bring them back if this file were lost; nor is the old file left if the
            # empty one can't be written)
            jsonstore.reset(self.path, self._save)

    def owner(self, pid):
        s = self._d.get(str(pid))
        return s["owner"] if s else None

    def other_owner(self, pid, uid):
        """Whose playlist it is, when the records say it's someone else's than this person's: shared now, with them or
        with anyone, or before. None: theirs, or never shared (then it can only be reached as their own)."""
        o = self.owner(pid) or self._was.get(str(pid))
        return o if o and o != uid else None

    def mode(self, pid, uid):
        """How it's shared with this person: "read", "edit", "full" or None."""
        s = self._d.get(str(pid))
        return s["with"].get(uid) if s and s["owner"] != uid else None

    def shared_with(self, pid):
        s = self._d.get(str(pid))
        return dict(s["with"]) if s else {}

    def for_person(self, uid):
        """The playlists shared with this person: [(pid, owner, mode)]."""
        return [(pid, s["owner"], s["with"][uid]) for pid, s in self._d.items() if uid in s["with"] and s["owner"] != uid]

    def counts(self, owner):
        """This person's own playlists they share: {pid: how many with}."""
        return {pid: len(s["with"]) for pid, s in self._d.items() if s["owner"] == owner and s["with"]}

    def set(self, pid, owner, people):
        """Share it with exactly these ({uid: mode}); nobody: not shared."""
        pid = str(pid)
        people = {u: m for u, m in people.items() if m in MODES and u != owner}
        with self._lock:
            if self._server is None:
                raise RuntimeError("Shares are waiting for the Plex server")
            was = (self._d.get(pid) or {}).get("with") or {}
            # (someone taken off, or lowered - edit to read, say: the copy before still says what they had. Audit
            # 2026-12-11, item 34)
            less = [u for u, m in was.items() if u not in people or RANK.get(people[u], 0) < RANK.get(m, 0)]
            if people:
                self._d[pid] = {"owner": owner, "with": people}
                self._was[pid] = owner
            else:
                self._d.pop(pid, None)
            self._save()
            if less:
                # (someone no longer shared with, or with less: not left in the copy before either, which a damaged
                # file would bring back by itself, deep review 2026-11-21)
                jsonstore.forget_prev(self.path)

    def leave(self, pid, uid):
        """This person takes it off their list (the owner can share it again)."""
        with self._lock:
            s = self._d.get(str(pid))
            if s and s["with"].pop(uid, None) is not None:
                if not s["with"]:
                    self._d.pop(str(pid))
                self._save()
                jsonstore.forget_prev(self.path)        # (nor back from the copy before: item 34)

    def drop(self, pid):
        """Its owner deleted it."""
        with self._lock:
            was = self._was.pop(str(pid), None)
            if self._d.pop(str(pid), None) is not None or was is not None:
                self._save()
