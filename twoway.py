"""Both Ways (2026-11-15): a Plex playlist and a playlist on Tidal or YouTube Music kept as one,
edited on either side. The third way, beside copies of Plex playlists on the service
(tidal.Backup: Plex is the master) and the service's playlists brought back to Plex
(downsync.py: the service is the master).

Each sync is a three-way merge against what both sides held when last synced (the "base": the
songs, each a pair of library ratingKey and service song id, either of which may be missing):
- a song added on either side goes on the other;
- a song removed on either side is removed from the other;
- a song one side can't have stays on its own side, and its absence on the other isn't taken
  for a removal: a Tidal or YouTube Music song not in the library (or only maybe: ? to review),
  or a Plex song the service hasn't got (or only maybe, or won't play). It's looked up again at
  each sync, so once it's downloaded, chosen, or found, it goes across;
- the order and the name: from the side that changed them since the last sync; when both did,
  from the side the playlist came from (Plex for one made in Plex or a copy of a Plex playlist,
  the service for one brought back from it), and Plex when that isn't known.

As strict as the other two: only sure matches cross (the copies to the service' matches and
choices, tidal.Backup.match_for; the library's for the service's songs, downsync.DownSync.match,
with its choices). Plex is written with app.apply_changes (a snapshot first, read back after),
the service with tidal.Backup.put (read back after).

The deletion guard: when either side has lost a third of the playlist or 10 songs since the last
sync, whichever is fewer, nothing is written, and the page asks: Sync Anyway. Each person can set
their own share and number (the service's "bothGuard": {"share": percent, "songs"}); those are the
defaults. A side deleted
altogether - the playlist itself, in Plex or on the service - isn't synced any more (18 Dec 2026:
the other side is left as it is, a playlist like any other; it was asked about, and Sync Anyway
made it again); it's never taken as "delete the other one too".

Which side wins when both changed the order or the name: the person's choice for that playlist
("wins": "plex" | "service"), or by default the side it came from ("origin"), Plex if not known.

Kept in <the service's state file>-both.json (each person's own): {"links": {id: {"plexId",
"svcId", "origin": "plex"|"service", "wins": "plex"|"service"|None, "base": [[ratingKey|null, service id|null], ...] | null
(never synced), "name", "at", "error", "held", "counts", "plexOnly", "svcOnly", "waiting", "withdrawn": [service ids
the service withdrew], "empties": how many withdrawn entries the service's playlist showed at the last sync ("dead":
which ones, where the service says - every one seen that hasn't come back to life since), "aside": [{"title", "artist", "album", "duration", "was", "at", "after", "had": the Plex songs the
base held then}: songs only Plex had whose file left the library, looked for again at each sync]}}}.
"""
import jsonstore
from collections import Counter
import hashlib
import json
import math
import os
import secrets
import threading
import time
import traceback

import tidal
from plex import PlexError

app = None                  # app.py (set by musicservices, as it's set itself)
GUARD_SHARE, GUARD_SONGS = 33, 10     # the deletion guard's defaults: % of the playlist, songs
WAIT_FOR = 2 * 86400        # s a link waits for its downloads to arrive, at most
ASIDE_FOR = 365 * 86400     # s a song whose file left the library is looked for again, before it's given up on


def guard(base_len, share=GUARD_SHARE, songs=GUARD_SONGS):
    """How many songs gone from one side since the last sync hold a sync back: `share` percent of
    the playlist or `songs` songs, whichever is fewer (and at least one)."""
    return max(1, min(math.ceil(base_len * share / 100 - 1e-9), songs))


def guard_setting(c):
    """(share percent, songs) from someone's settings, or the defaults."""
    g = c.get("bothGuard") or {}
    share, songs = g.get("share"), g.get("songs")
    ok = lambda v, hi: isinstance(v, int) and not isinstance(v, bool) and 1 <= v <= hi
    return (share if ok(share, 100) else GUARD_SHARE), (songs if ok(songs, 10000) else GUARD_SONGS)


def _side(v, default):
    return v if v in ("plex", "service") else default


def _uniq(xs):
    return list(dict.fromkeys(x for x in xs if x))


class Claim:
    """The service held for a change to how a playlist syncs (audit 4 Dec: direction.py checked that no sync was
    running and then worked for minutes without the lock, and a sync starting in between could leave the playlist
    syncing neither way). Taken under the service's sync lock in the same step as the check, it shows as the
    service syncing (svc.syncing), which every sync's own check-and-start reads: one asked for meanwhile is told a
    sync is running, a nightly one waits for the next minute. A merge's own sync takes it over (TwoWay.sync), so
    there's no moment between the two; otherwise whoever took it lets it go."""

    def __init__(self, svc, lock):
        self.svc, self.lock, self.held = svc, lock, False

    def take(self, busy):
        """Held from now, unless busy() (asked under the lock): True if it's held."""
        with self.lock:
            if self.held or busy():
                return False
            self.svc.syncing = self.held = True
            return True

    def release(self):
        if self.held:
            self.held = self.svc.syncing = False


class TwoWay:
    def __init__(self, path, svc):
        self.path, self.svc = path, svc
        self._lock = threading.Lock()
        self._own_lock = threading.Lock()   # (one sync at a time: see _run_lock)
        self.running = False
        self.progress = None
        self.last = None
        self.state = jsonstore.load(path, {})   # (damaged: kept aside, the copy before used, audit 2026-11-20)
        self.state.setdefault("links", {})
        self._after_restart()

    def _after_restart(self):
        """A link still marked "switching" as the file is read: the server stopped while its sync before a change
        was going, and the thread that was to finish the change went with it (audit 4 Dec: the mark stayed for
        good - a direction change's merge left the playlist syncing Both Ways every night, removals and all, every
        later direction change on the service was refused as "a sync is running", and its page waited for ever).
        A merge for a direction change goes back to the one-way sync it was (kept with the mark: "switchBack"), which
        says why; a Both Ways link that was to become one way stays Both Ways, and says so. Either way the mark goes."""
        for lid, L in list(self.links.items()):
            if not isinstance(L, dict) or "switching" not in L:
                continue
            back = L.pop("switchBack", None)
            L.pop("switching", None)
            back = back if isinstance(back, dict) else {}
            name = getattr(self.svc, "name", "The service")
            try:
                if back.get("otherwise") in ("copy", "back") and L.get("plexId") and L.get("svcId"):
                    self._put_back(lid, L, back["otherwise"], _side(back.get("originBefore"), None),
                                   "StormAmp was restarted while it was going", claimed=True)
                    if lid not in self.links:
                        print(f"{name} <-> Plex: '{L.get('name')}' was being merged for a change of direction when "
                              "StormAmp stopped: put back to syncing one way, "
                              + ("from Plex" if back["otherwise"] == "copy" else f"from {name}") + ", as it was", flush=True)
                        continue
                else:
                    L["switchError"] = "Not changed: StormAmp was restarted during the sync before it. It still syncs both ways"
                print(f"{name} <-> Plex: '{L.get('name')}' was about to change how it syncs when StormAmp stopped: "
                      "not changed, it still syncs both ways", flush=True)
            except Exception as e:      # noqa: BLE001 (never in the way of reading the links: said, the mark gone)
                L["switchError"] = "Not changed: StormAmp was restarted during the sync before it. It still syncs both ways"
                print(f"{name} <-> Plex: '{L.get('name')}': couldn't put back how it synced after a restart ({e!r}): "
                      "it still syncs both ways", flush=True)
            try:
                self.save()
            except Exception as e:      # noqa: BLE001
                print(f"{name} <-> Plex: couldn't keep the links after a restart ({e!r})", flush=True)

    def save(self):
        with self._lock:
            # (in one go, not written out piece by piece as it's walked: another thread changing the
            # state meanwhile stopped the save, and the sync with it, audit 2026-11-17)
            jsonstore.save(self.path, None, text=jsonstore.dumps(self.state))

    @property
    def links(self):
        return self.state["links"]

    def forget_plex(self, why):
        """Every Both Ways link let go (another Plex server: its playlist numbers are other playlists there, audit 2026-11-20; the old file is kept as <file>.<why>): link them again on the new server."""
        jsonstore.set_aside(self.path, why)
        self._epoch += 1            # (a sync running now is for the old server: it stops)
        self.state["links"] = {}
        jsonstore.reset(self.path, self.save)

    _epoch = 0

    def plex_ids(self):
        return {L["plexId"] for L in self.links.values() if L.get("plexId")}

    def svc_ids(self):
        return {L["svcId"] for L in self.links.values() if L.get("svcId")}

    # ------------------------------------------------------------ linking
    def link(self, plex_id=None, svc_id=None, claimed=False):
        """Sync a playlist both ways from now on: a Plex playlist (and its copy on the service,
        if it's kept there), or one of theirs on the service (and its Plex copy, if it's brought
        back). The one-way sync it had stops; both playlists stay as they are until the first
        sync, which puts the two together (nothing removed: the base is empty).
        claimed: the caller holds the service (Claim), so no sync is running, nor can one start."""
        svc = self.svc
        if bool(plex_id) == bool(svc_id):
            raise app.ApiError(400, "Which playlist?")
        plex_id, svc_id = (str(plex_id) if plex_id else None), (str(svc_id) if svc_id else None)
        if plex_id in self.plex_ids() or svc_id in self.svc_ids():
            raise app.ApiError(409, "That playlist already syncs both ways")
        if self.busy(claimed):          # (a one-way sync partway through would make it again)
            raise app.ApiError(409, "A sync is running: try again once it's done")
        c = svc.cfg()
        import direction
        if plex_id:
            plex_id = str(plex_id)
            direction.refuse_into(svc, plex_id)     # (someone else's, shared with them: only from Plex, 2026-12-20)
            try:
                info = svc.plex().playlist(plex_id)
            except PlexError as e:
                raise app.ApiError(404, f"Couldn't read that playlist from Plex: {e}")
            if info.get("smart"):
                raise app.ApiError(400, "A smart playlist is made from rules in Plex: it can't take songs from "
                                        f"{svc.name}, so it can't sync both ways (keep a copy on {svc.name} instead)")
            if plex_id in svc.down.plex_copies():
                return self.link(svc_id=svc.down.plex_copies()[plex_id], claimed=claimed)     # (it's the Plex copy of one of theirs)
            self._not_written_elsewhere(plex_id, info["title"])
            up = svc.backup.state["playlists"].get(plex_id) or {}
            # (its origin: the side it was copied from, or the one its owner chose when changing its direction -
            # direction.py, 2026-11-25)
            L = {"plexId": plex_id, "svcId": up.get("tidalId"), "origin": _side(up.get("origin"), "plex"), "name": info["title"]}
            if plex_id in (c.get("playlists") or []):
                svc.save(playlists=[x for x in c["playlists"] if x != plex_id])
            if up:
                with svc.backup._lock:
                    svc.backup.state["playlists"].pop(plex_id, None)      # (no longer a copy: Both Ways)
                svc.backup.save()
        else:
            svc_id = str(svc_id)
            p = next((x for x in svc.lists(force=True, strict=True) if x["id"] == svc_id), None)
            if not p:
                raise app.ApiError(404, f"No such playlist of yours on {svc.name}")
            if p.get("copyOf"):
                return self.link(plex_id=p["copyOf"], claimed=claimed)     # (it's the copy of a Plex playlist)
            if svc_id not in svc.down.chosen():
                svc.down.forget_others(svc_id)      # (it went into someone else's once: a Plex playlist of their own now)
            down = svc.down.state["playlists"].get(svc_id) or {}
            if down.get("plexId"):
                direction.refuse_into(svc, down["plexId"])
                self._not_written_elsewhere(down["plexId"], p["name"])
            L = {"plexId": down.get("plexId"), "svcId": svc_id, "origin": _side(down.get("origin"), "service"), "name": p["name"]}
            if svc_id in svc.down.chosen():
                svc.save(fromService=[x for x in svc.down.chosen() if x != svc_id])
            if down:
                svc.down.state["playlists"].pop(svc_id, None)
                svc.down.save()
        lid = secrets.token_hex(6)
        self.links[lid] = {**L, "base": None, "at": None, "error": None, "held": None}
        self.save()
        print(f"{svc.name} <-> Plex ({svc.uid or 'the owner'}): '{L['name']}' syncs both ways now", flush=True)
        return lid

    def _not_written_elsewhere(self, plex_id, title):
        """Refuse a Plex playlist another of the person's services already writes into (brought back from it, or
        Both Ways with it): the two would undo each other - a song this one adds taken out by that one as not its
        own, then taken off here as removed in Plex (audit 2026-11-27; direction.py refused it already)."""
        import direction
        direction.app = direction.app or app
        names = direction.written_elsewhere(self.svc, plex_id)
        if names:
            raise app.ApiError(409, f"“{title}” is already kept in step from {' and '.join(names)}: two services "
                                    "writing one Plex playlist would undo each other. Change it there first")

    def new(self, name):
        """A new, empty playlist made in Plex and on the service at once, synced both ways from the
        start (it comes from Plex: it wins ties). Plex won't make an empty playlist, so it's made
        with one song from the library, which is taken straight out again and the playlist read
        back: if it isn't empty after, the Plex one is deleted and nothing's made."""
        svc, name = self.svc, " ".join(str(name or "").split())
        if not name or len(name) > 200:
            raise app.ApiError(400, "Give the new playlist a name")
        lib = app.library()
        if not lib.tracks:
            raise app.ApiError(409, "The library has no songs yet")
        td, px = svc.connect(), svc.plex()             # (signed in to the service, before anything's made)
        pid = px.create_playlist(name, [lib.tracks[0]["ratingKey"]])
        try:
            for it in px.playlist_items(pid):
                px.remove_item(pid, it["itemId"])
            if px.playlist_items(pid):
                raise PlexError("a song was still in it after it was taken out")
        except Exception as e:
            try:
                px.delete_playlist(pid)
            except Exception:  # noqa: BLE001 (said below)
                raise app.ApiError(502, f"Couldn't make “{name}” empty in Plex ({e}), nor delete it again: "
                                        "delete it in Plex, then try again") from None
            raise app.ApiError(502, f"Couldn't make a new empty playlist in Plex ({e}): nothing was made") from None
        try:
            sid = td.create_playlist(name, tidal.description(""))
        except Exception as e:
            try:
                px.delete_playlist(pid)
            except Exception:  # noqa: BLE001
                pass
            raise app.ApiError(502, f"Couldn't make the playlist on {svc.name} ({e}): nothing was made") from None
        lid = secrets.token_hex(6)
        self.links[lid] = {"plexId": pid, "svcId": sid, "origin": "plex", "name": name,
                           "base": None, "at": None, "error": None, "held": None, "madeEmpty": True}
        self.save()
        print(f"{svc.name} <-> Plex ({svc.uid or 'the owner'}): new playlist '{name}' syncs both ways", flush=True)
        return lid

    def unlink(self, lid, then=None, origin=None, claimed=False):
        """Stop syncing both ways: both playlists stay as they are, neither kept in step.
        then (2026-11-21, a playlist's sync changed on the service's page): "copy" keeps it one way
        from Plex, "back" one way from the service - the same pair, the one the other's copy: the
        two remembered as copy and master as a one-way sync of its own would have, so neither side
        is made again. The master's songs are what the copy gets at its next sync.
        origin (2026-11-25): the side it counts as coming from from then on ("plex" | "service"), kept with the one-way
        sync for when it syncs both ways again (ties); by default the one it had here.
        claimed: the caller holds the service (Claim), so no sync is running, nor can one start."""
        if then not in (None, "copy", "back"):
            raise app.ApiError(400, "Then what: copy, back, or nothing")
        if origin not in (None, "plex", "service"):
            raise app.ApiError(400, "Which side does it come from: plex or service")
        L = self.links.get(lid)
        if L is None:
            raise app.ApiError(404, "That playlist doesn't sync both ways")
        svc = self.svc
        import direction
        theirs = direction.others(svc, L.get("plexId"))
        if then == "back":
            direction.refuse_into(svc, L.get("plexId"))
        if then == "copy" and theirs:
            if not direction.shared_mode(svc, L["plexId"]):
                raise app.ApiError(403, "That playlist isn't shared with you any more, so it can't be copied: turn it off")
            if not L.get("svcId"):              # (paused before it ever synced: there's no pair to keep, only Plex's)
                if self.busy(claimed):
                    raise app.ApiError(409, "A sync is running: try again once it's done")
                self.links.pop(lid)
                self.save()
                svc.save(playlists=list(dict.fromkeys([*(str(x) for x in svc.cfg().get("playlists") or []), str(L["plexId"])])))
                return
        if then:
            if not (L.get("plexId") and L.get("svcId")):
                raise app.ApiError(409, "It hasn't synced both ways yet, so it isn't on both sides: sync it first")
            if self.busy(claimed):
                raise app.ApiError(409, "A sync is running: try again once it's done")
        self.links.pop(lid)
        self.save()
        waiting = [a.get("title") or "?" for a in L.get("aside") or [] if isinstance(a, dict)]
        if waiting:
            # (songs only Plex had whose files had left the library, still being looked for: said, as nothing
            # looks for them from here on)
            print(f"{svc.name} <-> Plex: '{L.get('name')}' no longer syncs both ways: no longer looked for in the "
                  f"library (their files had left it): {tidal.names([{'name': t} for t in waiting], 10)}", flush=True)
        came = origin or _side(L.get("origin"), None)
        if then == "copy":
            pid, sid = str(L["plexId"]), str(L["svcId"])
            with svc.backup._lock:
                svc.backup.state["playlists"][pid] = {"tidalId": sid, "title": L.get("name") or "",
                                                      **({"origin": came} if came else {})}
            svc.backup.save()
            svc.save(playlists=list(dict.fromkeys([*(str(x) for x in svc.cfg().get("playlists") or []), pid])))
        elif then == "back":
            pid, sid = str(L["plexId"]), str(L["svcId"])
            svc.down.state["playlists"][sid] = {"plexId": pid, **({"origin": came} if came else {})}
            svc.down.save()
            svc.save(fromService=list(dict.fromkeys([*svc.down.chosen(), sid])))
        if then:
            print(f"{svc.name} <-> Plex ({svc.uid or 'the owner'}): '{L.get('name')}' syncs one way now, "
                  + ("from Plex" if then == "copy" else f"from {svc.name}"), flush=True)

    def switch_after_sync(self, lid, then=None, otherwise=None, origin=None, origin_before=None, claim=None):
        """Change how it syncs (as unlink) once one more sync both ways has put the two sides together,
        so the one that's the copy from then on has nothing of its own to lose (2026-11-21: asked, on the
        service's page, before a change). In a thread: the sync's own, then this waits for it. A sync
        that didn't go through (an error, or held back) changes nothing: said in the link's switchError.
        otherwise (2026-11-25, a one-way sync's direction changed with a merge first - direction.py): "copy" | "back",
        how it synced before it was linked for the merge; a merge that didn't go through puts it back so (origin_before
        its origin then), the reason said on that one-way sync, rather than leaving it syncing both ways unasked.
        origin: the side it counts as coming from once changed (unlink).
        claim: the service as the caller holds it (Claim, direction.py): the sync takes it over."""
        if then not in (None, "copy", "back") or otherwise not in (None, "copy", "back"):
            raise app.ApiError(400, "Then what: copy, back, or nothing")
        L = self._get(lid)
        L.pop("switchError", None)
        # (how that sync itself went, not only what it left on the link - audit 2026-11-27: one that failed before
        # it reached the playlist (the service not answering, signed out, another Plex server by then) left the
        # link looking clean, and the change went ahead unmerged: the new copy's own songs were then taken off)
        began, done, ended = time.time(), threading.Event(), {}

        def after(error):
            ended["error"] = error
            done.set()
        # (audit 4 Dec: the mark, and what to go back to, are in the file before the sync starts, and stay there
        # until the change is made or undone: only the thread below ever took the mark off, so a restart during the
        # sync left it for good. _after_restart reads them when the file is next loaded.)
        L["switching"] = then or "off"
        L["switchBack"] = {"then": then, "otherwise": otherwise, "origin": origin, "originBefore": origin_before, "at": began}
        self.save()
        try:
            self.sync([lid], why="before changing how it syncs", after=after, claim=claim)    # (busy: refused here, nothing changed)
        except BaseException:
            L.pop("switching", None)
            L.pop("switchBack", None)
            self.save()
            raise

        def wait():
            done.wait()
            # (the service held from the moment no sync is going until the change is made: a nightly sync starting
            # between the merge's end and the change had it refused as "a sync is running", and the playlist was
            # left syncing both ways - audit 4 Dec, the same gap as direction.py's)
            mine = Claim(self.svc, self._run_lock)
            while not mine.take(self.busy):
                time.sleep(0.05)
            try:
                change()
            finally:
                mine.release()

        def change():
            L2 = self.links.get(lid)
            if L2 is None:
                return
            L2.pop("switching", None)
            L2.pop("switchBack", None)
            missed = ended.get("error") or (None if (L2.get("at") or 0) >= began else "the sync didn't get to it")
            if missed or L2.get("error") or L2.get("held"):
                if otherwise:
                    self._put_back(lid, L2, otherwise, origin_before, missed, claimed=True)
                    return
                L2["switchError"] = "Not changed: the sync before it didn't go through"
                self.save()
                print(f"{self.svc.name} <-> Plex: '{L2.get('name')}' left syncing both ways (its sync didn't go through)", flush=True)
                return
            try:
                self.unlink(lid, then, origin=origin, claimed=True)
            except app.ApiError as e:
                if otherwise:
                    self._put_back(lid, L2, otherwise, origin_before, str(e), claimed=True)
                    return
                L2["switchError"] = f"Not changed: {e}"
                self.save()
        self.switcher = threading.Thread(target=wait, daemon=True)     # (the last one, to wait for: tests)
        self.switcher.start()

    def _put_back(self, lid, L, then, origin, why=None, claimed=False):
        """A direction change's merge that didn't go through: the playlist goes back to syncing one way as it did
        (then), and that one-way sync says why (2026-11-25)."""
        svc = self.svc
        why = why or L.get("error") or "it was held back"
        try:
            self.unlink(lid, then, origin=origin, claimed=claimed)
        except app.ApiError as e:       # (then it's left syncing both ways, said there)
            L["switchError"] = f"Direction not changed, and it couldn't go back to one way ({e}): it syncs both ways for now"
            self.save()
            return
        msg = f"Direction not changed: the sync both ways before it didn't go through ({why})"
        if then == "copy":
            with svc.backup._lock:
                svc.backup.state["playlists"][str(L["plexId"])]["error"] = msg
            svc.backup.save()
        else:
            svc.down.state["playlists"][str(L["svcId"])]["error"] = msg
            svc.down.save()
        print(f"{svc.name} <-> Plex: '{L.get('name')}' left as it was (its merge didn't go through)", flush=True)

    def set_wins(self, lid, wins):
        """Which side wins for this playlist when both changed its order or name: "plex", "service",
        or None for the side it came from (the default)."""
        if wins not in (None, "plex", "service"):
            raise app.ApiError(400, "Which side wins: plex, service, or none for the side it came from")
        self._get(lid)["wins"] = wins
        self.save()
        return self.status()

    def _get(self, lid):
        L = self.links.get(lid)
        if L is None:
            raise app.ApiError(404, "That playlist doesn't sync both ways")
        return L

    def songs(self, lid, live=False):
        """Every song of a link, in order, as both sides held it at the last sync (its base): each {"side": "both" |
        "plex" | "service", "rk", "sid", "title", "artist", "album", "duration"}, the one-sided ones with "why" as the
        page shows it. For its page's list, as the other ways' pages have one (2026-11-22).

        live (its page's Refresh, 2026-11-22): both playlists read now as well, and what's changed on either since the
        last sync said, nothing written: a song added on one side ("since": "added", "side" the side it's on, after the
        rest, in that side's order) or taken off one ("since": "gone", "from": "plex" | "service"), which the next sync
        carries across. Songs added on the service after a sync weren't on the list at all until the next one."""
        L = self._get(lid)
        lib = app.sync_library(self.svc.uid)
        po = {s.get("rk"): s for s in L.get("plexOnly") or []}
        so = {s.get("sid"): s for s in L.get("svcOnly") or []}
        base = L.get("base") or []
        plive = slive = None
        if live:
            plive, slive = self._read_now(L)
        P = {t["ratingKey"] for t in plive or []}
        T = {t["ratingKey"] for t in slive or [] if t.get("ratingKey")}
        out = []
        for rk, sid in base:
            t = (lib.get(rk) if rk else None) or po.get(rk) or so.get(sid) or {}
            s = {"side": "both" if rk and sid else "plex" if rk else "service", "rk": rk, "sid": sid,
                 **{k: t.get(k) for k in ("title", "artist", "album", "duration")},
                 **({"why": (po.get(rk) or {}).get("why")} if rk and not sid else
                    {"why": (so.get(sid) or {}).get("why")} if sid and not rk else {})}
            # (gone from a side read now; a side not read - deleted, or never one - isn't taken as anything)
            off = [side for side, k, now in (("plex", rk, P if plive is not None else None),
                                             ("service", sid, T if slive is not None else None))
                   if k and now is not None and k not in now]
            if off:
                s.update(since="gone", **{"from": off[0] if len(off) == 1 else "both"})
            out.append(s)
        Bp = {rk for rk, _ in base if rk}
        Bs = {sid for _, sid in base if sid}
        seen = set()
        for t in plive or []:
            rk = t.get("ratingKey")
            if rk and rk not in Bp and rk not in seen:
                seen.add(rk)
                m = lib.get(rk) or t
                out.append({"side": "plex", "rk": rk, "sid": None, "since": "added",
                            **{k: m.get(k) for k in ("title", "artist", "album", "duration")}})
        for t in slive or []:
            sid = t.get("ratingKey")
            if sid and sid not in Bs and sid not in seen:
                seen.add(sid)
                out.append({"side": "service", "rk": None, "sid": sid, "since": "added",
                            **({"unavailable": True} if t.get("unavailable") else {}),
                            **{k: t.get(k) for k in ("title", "artist", "album", "duration")}})
        return {"id": lid, "at": L.get("at"), "songs": out,
                **({"readAt": time.time(), "read": {"plex": plive is not None, "service": slive is not None}} if live else {})}

    def _read_now(self, L):
        """Both playlists of a link as they are now, for songs(live): (Plex's, the service's), None for a side that
        isn't there (deleted, or never made). Read only: nothing written, nothing remembered."""
        svc, name = self.svc, self.svc.name
        if not svc.signed_in():
            raise app.ApiError(401, f"Not signed in to {name}: sign in again on its page")
        plive = slive = None
        if L.get("plexId"):
            try:
                import direction
                px = direction.plex_of(svc, L["plexId"])
                if px.playlist(L["plexId"]):
                    plive = px.playlist_items(L["plexId"])
            except PlexError as e:
                if e.status != 404:
                    raise app.ApiError(503, f"Plex isn't answering, so the playlists weren't read: {e}")
            except (KeyError, IndexError):
                pass
        if L.get("svcId"):
            td = svc.connect()
            try:
                got = td.playlist(L["svcId"])
            except tidal.TidalError as e:
                raise app.ApiError(503, f"{name} didn't answer, so the playlists weren't read: {e}")
            if got:
                # (YouTube Music answers an empty one with a page that reads as signed out: one it counts as
                # empty isn't read - as a sync - and one that fails to read is said, never taken as empty)
                count = next((p.get("count") for p in svc.lists() if p.get("id") == L["svcId"]), None)
                if count == 0:
                    slive = []
                else:
                    try:
                        slive = td.playlist_tracks(L["svcId"])
                    except tidal.TidalError as e:
                        raise app.ApiError(503, f"The {name} playlist couldn't be read: {e}")
        return plive, slive

    def wait_for_downloads(self, lid, ids=None):
        """Songs only on the service were sent to download: sync again once the library has them. ids: those
        songs, kept as "getting" until a sync finds them in the library (the page's count, 2026-11-30)."""
        L = self._get(lid)
        L["waiting"] = time.time()
        if ids:
            L["getting"] = list(dict.fromkeys([*(L.get("getting") or []), *[str(x) for x in ids]]))[-500:]
        self.save()
        return {"ok": True}

    def status(self):
        c = self.svc.cfg()
        return {"links": {k: dict(v, base=None, baseCount=len(v.get("base") or []),
                                  **({"paused": p} if (p := self.paused(k)) else {})) for k, v in list(self.links.items())},
                "nightly": c.get("bothNightly", True), "lastRun": c.get("bothLastRun"),
                "running": self.running, "progress": self.progress, "guard": list(guard_setting(c)),
                "guardDefault": [GUARD_SHARE, GUARD_SONGS]}

    def set_guard(self, share, songs):
        """Their own deletion guard: `share` percent of the playlist (1-100) or `songs` songs
        (1-10000), whichever is fewer."""
        for v, hi in ((share, 100), (songs, 10000)):
            if not isinstance(v, int) or isinstance(v, bool) or not 1 <= v <= hi:
                raise app.ApiError(400, "The share is 1 to 100 percent, and the songs 1 to 10000")
        self.svc.save(bothGuard={"share": share, "songs": songs})
        return self.status()

    # ------------------------------------------------------------ syncing
    @property
    def _run_lock(self):
        """The service's own sync lock, the one its copies to the service and the ones brought back take
        too: checking that none of the three is going and starting this one is one step, so a sync asked
        for and a nightly one in the same instant can't both start (audit 2026-11-27 L4). (A stand-in
        service with none, in the checks: one of its own.)"""
        return getattr(self.svc, "_sync_lock", None) or self._own_lock

    def paused(self, lid):
        """Why this link doesn't run: its Plex playlist is someone else's (direction.paused). None: it runs."""
        import direction
        return direction.paused(self.svc, (self.links.get(lid) or {}).get("plexId"))

    def busy(self, claimed=False):
        """A sync of this service's going (any of the three ways). claimed: the caller holds the service (Claim),
        which is what svc.syncing is saying, so that isn't counted."""
        svc = self.svc
        return bool(self.running or (svc.syncing and not claimed) or (svc.backup and svc.backup.running)
                    or (svc.down and svc.down.running))

    def sync(self, lids, force=False, why="asked", after=None, claim=None):
        """after(error): called once the sync is over, with what stopped the whole of it (None: it ran; each
        playlist's own trouble is on its link).
        claim: the service as the caller holds it (Claim): this sync takes it over as it starts, in one step."""
        svc = self.svc
        if getattr(app, "plex_switching", lambda: False)():
            raise app.ApiError(409, "The Plex server is being changed: try again in a moment")
        go = [k for k in lids if not self.paused(k)]
        if lids and not go:
            raise app.ApiError(403, self.paused(lids[0])["why"])
        lids = go
        with self._run_lock:
            if self.busy(bool(claim and claim.held)):
                raise app.ApiError(409, f"A {svc.name} sync is running: try again once it's done")
            self.running = True
            if claim:
                claim.release()     # (running from here: the hold is this sync's now)
            epoch = self._epoch     # (which Plex server it was asked for: taken as it's let in)
        self.progress = {"title": "", "index": 0, "count": len(lids)}

        def run():
            error, failed = None, 0
            try:
                svc.before_sync()
                failed = self._sync(lids, force, epoch)
            except Exception as e:      # noqa: BLE001 (shown, not raised)
                if not isinstance(e, (app.ApiError, PlexError)) and type(e).__name__ != "TidalError":
                    traceback.print_exc()
                error = str(e)
            finally:
                self.last = {"at": time.time(), "count": len(lids), "failed": failed, "error": error}
                self.progress, self.running = None, False
                try:        # (Find Missing Songs, findmissing.py: for each that has it on, once the sync is over)
                    f = getattr(svc, "find", None)
                    if f is not None:
                        f.after_sync("both", [k for k in lids if k in self.links], why)
                except Exception:   # noqa: BLE001 (never in the way of the sync's own ending)
                    traceback.print_exc()
                try:
                    print(f"{svc.name} <-> Plex ({svc.uid or 'the owner'}, {why}): {len(lids)} playlist(s)"
                          + (f", {failed} not synced" if failed else "") + (f": {error}" if error else ""), flush=True)
                finally:
                    # (whatever the log line does - a name the console can't write, a log that's closed - whoever
                    # waits is told: a change of direction waiting on this held the service busy until a restart,
                    # review 2026-11-27)
                    if after:
                        after(error)
        threading.Thread(target=run, daemon=True).start()

    def _sync(self, lids, force=False, epoch=None):
        svc = self.svc
        epoch = self._epoch if epoch is None else epoch
        backup_epoch = svc.backup._epoch
        if self._epoch != epoch:
            raise app.ApiError(409, "The Plex server changed before this sync began: sync again")
        td, lib, px = svc.connect(), app.sync_library(svc.uid), svc.plex()
        lists = {p["id"]: p for p in svc.lists(force=True, strict=True)}   # (signed out: an error, never "deleted")
        failed = 0
        for n, lid in enumerate(lids):
            if self._epoch != epoch:    # (another Plex server now, follow-up audit 2026-11-20: px is the old one's)
                break
            L = self.links.get(lid)
            if L is None:
                continue
            self.progress = {"title": L.get("name") or "", "index": n, "count": len(lids)}
            try:
                with svc.backup.on_server(backup_epoch):
                    self._one(L, td, lib, px, lists, force)
            except Exception as e:      # noqa: BLE001 (one going wrong doesn't stop the rest)
                if not isinstance(e, (app.ApiError, PlexError)) and type(e).__name__ != "TidalError":
                    traceback.print_exc()
                L.update(at=time.time(), error=str(e))
            gone = L.pop("_gone", None)
            if gone:                    # (a side deleted: not synced any more, under this sync's own hold)
                try:
                    svc.one_side_gone(("both", lid, L.get("svcId")), gone[0], L.get("name"))
                except Exception:       # noqa: BLE001 (said; the rest still go)
                    traceback.print_exc()
                continue
            if L.get("error"):
                failed += 1
            self.save()
            svc.backup.save()
        return failed

    def _one(self, L, td, lib, px, lists, force):
        svc, name, now = self.svc, self.svc.name, time.time()
        import direction
        if L.get("plexId"):
            direction.refuse_into(svc, L["plexId"])     # (never into someone else's playlist, 2026-12-20)
        base = L.get("base")
        # Sync Anyway goes past the hold it was pressed for, not any other (2026-11-15 audit): `force` is that
        # hold's note as the page showed it (2026-11-21: it was whatever is held here by now, so a hold that had
        # grown since was let through unseen). True, from an older page, lets nothing through.
        shown = force if isinstance(force, dict) else {}
        # (and the ones said yes to before, for this same state of things: two holds on one playlist - a repeat
        # and a lot gone, say - each stopped the sync when the other was let through, for ever, deep review
        # 2026-11-21. Each is the whole note, so it only ever lets through exactly what was shown; forgotten
        # once a sync goes through.)
        okd = [h for h in (L.get("okd") or []) if isinstance(h, dict)]
        if shown and shown not in okd:
            okd = (okd + [shown])[-6:]
            L["okd"] = okd
        L["held"] = None
        # ---- read both sides
        pinfo = plive = None
        if L.get("plexId"):
            try:
                pinfo = px.playlist(L["plexId"])
            except PlexError as e:
                if e.status != 404:
                    raise               # (Plex not answering isn't the playlist gone)
            except (KeyError, IndexError):
                # (audit 18 Dec: Plex answered, with no playlist in the answer. A deleted one is a 404; this isn't
                # known to be that, so it's "couldn't read" this time and the sync is left as it is)
                raise PlexError("Plex answered without the playlist in its answer: left as it is till the next sync") from None
            if pinfo and pinfo.get("smart"):
                raise app.ApiError(400, "That Plex playlist is a smart one now: it can't sync both ways")
            if pinfo:
                plive = px.playlist_items(L["plexId"])
        sp = lists.get(L["svcId"]) if L.get("svcId") else None
        if L.get("svcId") and sp is None:
            # not among their playlists: asked about itself, so only one that's really gone is
            # (not one the list hadn't caught up with yet: a new one, say)
            got = td.playlist(L["svcId"])
            if got:
                sp = {**got, "count": None}
        # (a brand-new empty one isn't read: YouTube Music answers that with an empty page, which
        # reads as being signed out; nothing's in it to read. Only when the service really gave its
        # count as 0: a count YouTube Music left out read as 0 too, and a full playlist was then
        # emptied on the first sync. One Both Ways made itself is read, but an answer that reads as
        # signed out is taken as its being empty still, audit 2026-11-17)
        first0 = base is None and sp is not None and sp.get("count") == 0
        if not sp:
            slive = None
        elif first0 and sp.get("countKnown", True):
            slive = []
        elif first0 and L.get("madeEmpty"):
            try:
                slive = td.playlist_tracks(L["svcId"])
            except tidal.TidalError:
                slive = []
        else:
            slive = td.playlist_tracks(L["svcId"])
        # a side deleted since the last sync: asked about, never followed
        gone = [side for side, there, had in (("plex", pinfo, L.get("plexId")), ("service", sp, L.get("svcId")))
                if had and not there and base is not None]
        if gone and not any(h.get("gone") == gone for h in okd):
            # (2026-12-18, the owner's ask: "If I delete on one side only - the sync should set itself to not synced".
            # It was held, asking. Now it isn't synced any more and the other side is left as it is: _sync unlinks it.
            # A hold already shown on an older link can still be passed with Sync Anyway.)
            L["_gone"] = gone
            return
        if pinfo is None:
            L["plexId"] = None
        if sp is None:
            L["svcId"] = None
        ptracks = {t["ratingKey"]: t for t in plive or []}
        stracks = {t["ratingKey"]: t for t in slive or [] if t.get("ratingKey")}
        P = _uniq(t["ratingKey"] for t in plive or [])
        T = _uniq(t["ratingKey"] for t in slive or [])
        counts = Counter(t["ratingKey"] for t in slive or [] if t.get("ratingKey"))
        repeated = sorted((sid, n) for sid, n in counts.items() if n > 1)
        repeats = sum(n - 1 for _, n in repeated)
        repeat_hold = {"repeats": repeats, "sig": hashlib.sha256(json.dumps(repeated).encode()).hexdigest()}
        if repeats and repeat_hold not in okd:
            # (Both Ways keeps each song once, as Plex does: a repeat on the service would be taken
            # out, so it's asked about first - 2026-11-15 audit)
            L.update(at=now, held=repeat_hold,
                     error=f"The {name} playlist has {'a song' if repeats == 1 else f'{repeats} songs'} in it more than once. "
                           f"Both Ways keeps each song once, as Plex does. Nothing was changed: take the repeat out on {name}, "
                           f"or press Sync Anyway to have it taken out.")
            return
        B = [list(x) for x in base or []]
        # ---- what each side did since the last sync
        Bp = {rk for rk, _ in B if rk}
        Bs = {sid for _, sid in B if sid}
        # (a side whose last write failed partway may be missing songs it was meant to keep: put back,
        # not taken as removed there - 2026-11-15 audit)
        dirty = set(L.get("dirty") or [])
        # ---- songs missing from a side: sure of it before it's acted on (30 Nov 2026). A read that came back
        # short, with no error, looked just like songs taken out by hand, and they were taken off the other side
        # for good. So a side that seems to have lost songs is read a second time, and the two have to agree.
        missing_p = Bp - set(P) if pinfo is not None else set()
        if missing_p and [t["ratingKey"] for t in px.playlist_items(L["plexId"])] != [t["ratingKey"] for t in plive]:
            raise app.ApiError(503, "The Plex playlist read differently twice in a row, so it may not have been read in "
                                    "full. Nothing was changed: the next sync tries again")
        if sp is not None and Bs - set(T):
            if [t.get("ratingKey") for t in td.playlist_tracks(L["svcId"])] != [t.get("ratingKey") for t in slive]:
                raise app.ApiError(503, f"The {name} playlist read differently twice in a row, so it may not have been "
                                        "read in full. Nothing was changed: the next sync tries again")
        # ---- a song missing from the Plex playlist whose file has left the library wasn't taken out by hand: a file
        # replaced (ripped again, a better copy, converted) gets a new number in Plex, and Plex drops the old one
        # from every playlist by itself. It was taken as removed, and went from the service too (30 Nov 2026). Its
        # pair keeps the service's song, and the library is searched for the new file below, as for any song of
        # the service's: found, it goes back into the Plex playlist at the song's place; not found, the song stays
        # on the service and is looked for again at each sync. Plex itself is asked whether the old one is still
        # there (StormAmp's own copy of the library can be a little behind); when the two don't agree, or the
        # library has nothing to search, nothing is done rather than guessed.
        # (asked as the owner when it's the same server: the library here is the owner's whole one, and a person it's
        # shared with can be told "no such item" for a file that's still there, in a part not shared with them)
        replaced = set()
        owner = getattr(app, "plex", None)
        same = getattr(owner, "machine_id", None) and owner.machine_id == getattr(px, "machine_id", None)
        still = getattr(owner if same else px, "has_item", None)
        deleted = getattr(app, "song_deleted", None)
        for rk in sorted(missing_p, key=str):
            if deleted and deleted(rk, svc.uid):
                continue                        # (deleted from the library by the owner in StormAmp, 19 Dec 2026: on
                                                # purpose, so it goes from the service too - deleted.py)
            known = lib.get(rk) is not None
            if still(rk) if still else known:
                continue                        # (still in the library: taken out of the playlist by hand)
            if known:
                raise app.ApiError(409, "A song that was in this playlist has gone from Plex's library, and StormAmp's "
                                        "copy of the library hasn't caught up yet. Nothing was changed: it syncs once "
                                        "the library has been read again")
            replaced.add(rk)
        if replaced:
            empty = not getattr(lib, "tracks", None)
            if empty or app._lib.get("loading") or app._lib.get("error"):
                one = len(replaced) == 1
                raise app.ApiError(409, f"{'A song that was' if one else f'{len(replaced)} songs that were'} in this "
                                        f"playlist {'has' if one else 'have'} gone from Plex's library, and the library "
                                        + ("is empty" if empty else "is being read again" if app._lib.get("loading")
                                           else "couldn't be read")
                                        + ", so a new copy can't be looked for. Nothing was changed: the next sync "
                                          "tries again")
        gone_p = missing_p - replaced if "plex" not in dirty else set()
        gone_s = Bs - set(T) if sp is not None and "service" not in dirty else set()
        # ---- songs the service withdrew (Spotify lists one as an entry with no song): not taken as
        # removed there, so not taken out of Plex - a song one side can't have stays on its own side.
        # Spotify doesn't say which song an empty entry was, so when more went than it shows empty
        # entries, it's asked about first; Sync Anyway takes them all as removed (audit 2026-11-17)
        Tset = set(T)
        wd = {x for x in (L.get("withdrawn") or []) if x not in Tset}  # (one back on the service: a song again)
        # (only an empty entry that's new since the last sync can be a song that went just now. An empty entry
        # stays in the playlist for good, and counted every time it made each song taken out by hand afterwards
        # look withdrawn: kept in Plex, never removed, nothing said - review 30 Nov 2026. So what was there is kept
        # with the base. YouTube Music says which entries they are ("dead": every one seen there, so one it leaves
        # out of a read and shows again isn't new - until it's listed with its video again: a song once more, whose
        # next going is new); Spotify only how many ("empties": new ones are however many more than last time).
        # Songs gone and new empty entries, as many of each: those songs were withdrawn. No new empty entries:
        # taken out by hand. Any other mix of the two can't be told apart, and is asked about, never decided
        # here. Nor is anything
        # decided at the first sync of a link that has nothing kept yet (one from before 30 Nov 2026): with
        # nothing gone, what's there is only noted.)
        num = lambda v: isinstance(v, int) and not isinstance(v, bool)
        ids = None if not hasattr(td, "withdrawn_ids") else list(td.withdrawn_ids(L["svcId"])) if sp is not None else []
        empties = len(ids) if ids is not None else td.withdrawn(L["svcId"]) if sp is not None and hasattr(td, "withdrawn") else 0
        ghosts, alive = set(), set()
        if ids is not None:
            alive = set(td.alive_ids(L["svcId"])) if sp is not None and hasattr(td, "alive_ids") else set()
            # (an empty entry the base has down as a song of the service's, under the entry's id: how it was kept
            # before 30 Nov 2026. It's that entry, still there - not a song gone)
            ghosts = {x for x in Bs if x in set(ids)}
            gone_s -= ghosts
            seen_dead = L.get("dead") if isinstance(L.get("dead"), list) else None
            fresh = None if seen_dead is None else len(set(ids) - set(seen_dead) - ghosts)
        else:
            seen_dead = None
            # (a song noted as withdrawn that's listed again has given its empty entry back: one fewer of the
            # ones counted last time is still there. Without that, a song restored as another was withdrawn left
            # the count as it was, and the one withdrawn read as taken out by hand - fourth review 30 Nov 2026)
            restored = len([x for x in L.get("withdrawn") or [] if x in Tset])
            fresh = max(0, empties - max(0, L["empties"] - restored)) if num(L.get("empties")) else None
        # (a known limit, looked at and left - fourth review 30 Nov 2026: a song added on the service and withdrawn
        # there before any sync saw it leaves a new empty entry that was never one of the base's songs. If a song
        # is taken out by hand in that same interval, the two pair up below, and that song stays in Plex)
        if gone_s and (empties if fresh is None else fresh):
            n, k = len(gone_s), empties if fresh is None else fresh
            withdrawn_hold = {"withdrawn": n, "sig": hashlib.sha256(
                json.dumps([k, fresh is None, sorted(gone_s)]).encode()).hexdigest()}
            if fresh is None or n != fresh:
                if withdrawn_hold not in okd:
                    went = "A song went" if n == 1 else f"{n} songs went"
                    has = (f"it has {'an entry' if k == 1 else f'{k} entries'} in it for songs {name} has withdrawn, "
                           "from before StormAmp kept track of those" if fresh is None else
                           f"{name} has withdrawn {'one song' if k == 1 else f'{k} songs'} in it")
                    L.update(at=now, held=withdrawn_hold,
                             error=f"{went} from the {name} playlist, and {has}, so it can't tell which you "
                                   f"took out. Nothing was changed: Sync Anyway takes {'it' if n == 1 else f'all {n}'} "
                                   "out of Plex too.")
                    return
            else:
                wd |= gone_s
                gone_s = set()
        L["withdrawn"] = sorted(wd) or None
        lim = guard(len(B), *guard_setting(svc.cfg()))
        entries = [{"rk": rk, "sid": sid} for rk, sid in B if rk not in gone_p and sid not in gone_s]
        for e in entries:                       # (a withdrawn one: kept in Plex only)
            if e["sid"] in wd:
                e["sid"], e["withdrawn"] = None, True
            elif e["sid"] in ghosts:
                e["sid"] = None
        was = {s.get("rk"): s for s in L.get("plexOnly") or []}
        for e in entries:                       # (its file replaced: the service's song kept, the new file looked for)
            if e["rk"] in replaced:
                e["was"], e["rk"] = e["rk"], None
                e.pop("withdrawn", None)
        taken = {e["rk"] for e in entries if e["rk"]}
        # ---- one the service never had: no song of the service's to find its new file by, so by what it was
        # called here (as the copies' matching noted it for every song looked up, else as the page last listed
        # it). Not in the library yet, it's set aside ("aside") with those names and looked for again at every
        # sync, then put back after the song it followed. It was dropped there and then, with nothing said, so a
        # new copy scanned a day later never came back (review 30 Nov 2026). Given up on after ASIDE_FOR, said.
        noted = svc.backup.state["matches"]

        def named(t):
            d = t.get("duration")
            return {"title": t.get("title") or "", "artist": t.get("artist") or "", "album": t.get("album") or "",
                    "duration": int(d) if isinstance(d, (int, float)) and not isinstance(d, bool) else 0}

        def in_lib(t, new, loose=False):
            """The library file that's this song, among those new(ratingKey) lets through, or None."""
            if not t.get("title"):
                return None
            t = named(t)
            rk = app.in_library(lib, t)
            # (its length not known: the matcher has only names to go by, and took another song of nearly the
            # same name for it. So only a song named just the same will do)
            same = lambda b: b and all(tidal.norm(b.get(k)) == tidal.norm(t[k]) for k in ("title", "artist", "album"))
            # (a known limit, looked at and left - fourth review 30 Nov 2026: with no length, the matcher's own pick
            # is taken if it's named just the same, and that could be another, longer take with the very same tags)
            if rk and new(rk) and (t["duration"] or same(lib.get(rk))):
                return rk
            # (the matcher gives one file, and that one may not do - the song's other copy, say: any other file
            # of just that name and that length. Its length not known, there's no telling one take of a name from
            # another - one four minutes longer was put in, third review 30 Nov 2026 - so none is taken and the
            # song keeps waiting; `loose` is for asking whether it's in the playlist already, which adds nothing)
            if not t["duration"] and not loose:
                return None
            twins = [b["ratingKey"] for b in getattr(lib, "tracks", None) or [] if same(b) and new(b["ratingKey"])
                     and (not t["duration"] or abs((b.get("duration") or 0) - t["duration"]) <= 3000)]
            return twins[0] if twins else None
        # (a song whose file went may only come back as a file that's new to this playlist: never one the base
        # has, or had when it was set aside - a second copy of the song that the person has since taken out by
        # hand was put back for it, and stayed on the service, review 30 Nov 2026 - nor one found for another)
        aside, back, lost = [], [], []
        for a in L.get("aside") or []:          # (set aside at an earlier sync)
            if not isinstance(a, dict) or not a.get("title"):
                continue
            if not isinstance(a.get("had"), list):
                # (one with nothing kept of what the playlist held then: what it holds now, at the least)
                a = {**a, "had": sorted(Bp | set(ptracks), key=str)}
            had = set(a["had"])
            fits = lambda rk: rk not in Bp and rk not in had and rk not in taken
            # (first, whether a new file of it is in the playlist already - put in by hand, or by a sync that didn't
            # get to its end: then it's home. Looked for the other way round, a second new file of the same name
            # went in beside it, third review 30 Nov 2026)
            there = in_lib(a, lambda rk: fits(rk) and rk in ptracks, loose=True)
            rk = None if there else in_lib(a, lambda rk: fits(rk) and rk not in ptracks)
            if there:                           # (its new file put in by hand already)
                taken.add(there)
                print(f"{name} <-> Plex: '{L.get('name')}': '{a['title']}' (its file had left the library) is in the "
                      "playlist again", flush=True)
            elif rk:
                back.append({"rk": rk, "sid": None, "back": a})
                taken.add(rk)
            elif now - (a.get("at") or now) > ASIDE_FOR:
                print(f"{name} <-> Plex: '{L.get('name')}': '{a['title']}' left the library "
                      f"{round((now - a['at']) / 86400)} days ago and no new copy has turned up: no longer looked for",
                      flush=True)
            else:
                aside.append(a)
        for n, e in enumerate(entries):
            if e["rk"] or e["sid"] or not e.get("was"):
                continue
            t = (noted.get(e["was"]) or {}).get("plex") or was.get(e["was"]) or {}
            fits = lambda rk: rk not in Bp and rk not in taken
            there = in_lib(t, lambda rk: fits(rk) and rk in ptracks, loose=True)
            rk = None if there else in_lib(t, lambda rk: fits(rk) and rk not in ptracks)
            if there:                           # (its new file put in by hand already: that's the song, as added)
                taken.add(there)
            elif rk:
                e["rk"] = rk
                taken.add(rk)
            else:
                lost.append((n, e, t))
        for n, e, t in lost:
            if not t.get("title"):
                print(f"{name} <-> Plex: '{L.get('name')}': a song only Plex had (number {e['was']}) has left the "
                      "library, and its name wasn't kept, so a new copy can't be looked for", flush=True)
                continue
            prev = next((x for x in reversed(entries[:n]) if x["rk"] or x["sid"]), None)
            aside.append({**named(t), "was": e["was"], "at": now, "after": [prev["rk"], prev["sid"]] if prev else None,
                          "had": sorted(Bp, key=str)})
            print(f"{name} <-> Plex: '{L.get('name')}': the file of '{t['title']}' (only Plex had it) has left the "
                  "library and no new copy is there yet: set aside, and looked for again at each sync", flush=True)
        entries = [e for e in entries if e["rk"] or e["sid"]] + back
        pos = {id(e): n for n, e in enumerate(entries)}     # (where the ones still there were, last time)
        by_rk = {e["rk"]: e for e in entries if e["rk"]}
        by_sid = {e["sid"]: e for e in entries if e["sid"]}
        why_p, why_s = {}, {}                   # one-sided songs: why ("review", "none", ...)
        for e in entries:
            if e.pop("withdrawn", False):
                why_p[e["rk"]] = {"status": "withdrawn"}
        paired = svc.down._paired(lib)

        def to_svc(rk):
            t = ptracks.get(rk) or lib.get(rk)
            if not t:
                return None
            m = svc.backup.match_for(td, t)
            if m["status"] in ("auto", "manual") and m.get("id") in wd:
                why_p[rk] = {"status": "withdrawn"}    # (not sent back: it would only be withdrawn again)
                return None
            if m["status"] in ("auto", "manual") and m.get("id"):
                return m["id"]
            why_p[rk] = m
            return None

        looked = {}

        def to_lib(sid):
            if sid in looked:
                return looked[sid]
            t = stracks.get(sid)
            if not t:
                return None
            m = svc.down.match(t, lib, paired)
            if m["state"] == "in":
                looked[sid] = m["rk"]
                return m["rk"]
            why_s[sid] = m
            looked[sid] = None
            return None

        def add(e):
            entries.append(e)
            if e["rk"]:
                by_rk[e["rk"]] = e
            if e["sid"]:
                by_sid[e["sid"]] = e
        # ---- added on Plex, added on the service
        # (a song new on both sides at once is one song: the Plex one goes with the service's own entry for it,
        # whichever of the service's versions that is. Looked up forwards only, a sync tried again after it had
        # written Plex but not finished - the song it had just put in Plex, new there, the service's still new too -
        # could find another version of it, and both ended up on the service: audit 2026-11-27)
        new_s = {}
        for sid in [x for x in T if x not in Bs and x not in by_sid]:
            rk = to_lib(sid)
            if rk:
                new_s.setdefault(rk, sid)
        for rk in [x for x in P if x not in Bp]:
            if rk in by_rk:
                continue
            if rk in new_s and new_s[rk] not in by_sid:
                add({"rk": rk, "sid": new_s[rk]})
                continue
            sid = to_svc(rk)
            if sid and sid in by_sid:
                if by_sid[sid]["rk"] is None:
                    by_sid[sid]["rk"] = rk
                    by_rk[rk] = by_sid[sid]
                else:
                    why_p[rk] = {"status": "twice"}     # (the same service song as another of the playlist's)
                    add({"rk": rk, "sid": None})
                continue
            add({"rk": rk, "sid": sid})                 # (added on both sides: the service's is this one)
        for sid in [x for x in T if x not in Bs]:
            if sid in by_sid:
                continue
            rk = to_lib(sid)
            if rk and rk in by_rk:
                if by_rk[rk]["sid"] is None:
                    by_rk[rk]["sid"] = sid
                    by_sid[sid] = by_rk[rk]
                else:
                    why_s[sid] = {"state": "dupe"}
                    add({"rk": None, "sid": sid})
                continue
            add({"rk": rk, "sid": sid})
        # ---- one-sided ones from before: looked up again (downloaded, chosen, found since?)
        for e in entries:
            if e["rk"] and not e["sid"] and e["rk"] not in why_p:
                sid = to_svc(e["rk"])
                if sid and sid not in by_sid:
                    e["sid"] = sid
                    by_sid[sid] = e
            elif e["sid"] and not e["rk"] and e["sid"] not in why_s:
                rk = to_lib(e["sid"])
                if rk and e.get("was") and rk in Bp:
                    continue                    # (its file replaced: a new file only, not one the playlist had)
                if rk and rk not in by_rk:
                    e["rk"] = rk
                    by_rk[rk] = e
        # ---- the order, and the name
        tie = L.get("wins") or L.get("origin") or "plex"
        side_p = [by_rk[rk] for rk in P if rk in by_rk]
        side_s = [by_sid[sid] for sid in T if sid in by_sid]

        def moved(side):
            seq = [pos[id(e)] for e in side if id(e) in pos]
            return seq != sorted(seq)
        mp, ms = moved(side_p), moved(side_s)
        lead = "plex" if mp and not ms else "service" if ms and not mp else tie
        if pinfo is None:
            lead = "service"
        elif sp is None:
            lead = "plex"
        # (2026-11-21, the user's rule: the first sync of two playlists both already there - one copied one
        # way, now both ways - takes the order and the name from the one with more songs; nothing is taken
        # out, the other's own songs kept beside their neighbours there. The same number: the side it came from, as before)
        bigger = None
        if base is None and pinfo is not None and sp is not None and len(P) != len(T):
            bigger = lead = "plex" if len(P) > len(T) else "service"
        first, other = (side_p, side_s) if lead == "plex" else (side_s, side_p)
        order = list(dict.fromkeys(map(id, first)))
        by_id = {id(e): e for e in entries}
        for n, e in enumerate(other):           # the other side's own: after what's before it there
            if id(e) in order:
                continue
            prev = next((id(x) for x in reversed(other[:n]) if id(x) in order), None)
            order.insert(order.index(prev) + 1 if prev else 0, id(e))
        for n, e in enumerate(entries):         # (anything on neither: kept at the end)
            if id(e) in order:
                continue
            if e.get("back"):                   # (...but one set aside and found again: after the song it followed)
                a = e["back"].get("after")
                prev = next((id(x) for x in entries if a and id(x) in order and (
                    (a[0] and x["rk"] == a[0]) or (a[1] and x["sid"] == a[1]))), None)
                if a and not prev:
                    order.append(id(e))         # (that one's gone since: at the end)
                else:
                    order.insert(order.index(prev) + 1 if prev else 0, id(e))
            elif e.get("was"):                  # (...and a file replaced, on Plex's side only: where the old one was)
                prev = next((id(x) for x in reversed(entries[:n]) if id(x) in order), None)
                order.insert(order.index(prev) + 1 if prev else 0, id(e))
            else:
                order.append(id(e))
        final = [by_id[i] for i in order]
        pname = pinfo["title"] if pinfo else None
        sname = sp["name"] if sp else None
        old = L.get("name")
        np_, ns_ = pname is not None and pname != old, sname is not None and sname != old
        title = (pname if np_ and not ns_ else sname if ns_ and not np_ else
                 (pname if tie == "plex" else sname) if np_ and ns_ else old) or pname or sname or f"From {name}"
        if bigger:
            title = (pname if bigger == "plex" else sname) or title
        # (cut to the lowest limit of the services keeping the Plex one in step, on both sides: the service cutting a
        # longer one itself read as a rename there at the next sync, and the name went back and forth - 2026-11-21)
        cap = getattr(svc, "name_limit", None) and L.get("plexId") and svc.name_limit(L["plexId"])
        most = cap[0] if cap else getattr(svc, "NAME_MAX", 0)
        if most:
            title = tidal.fit_name(title, most)
        want_p = _uniq(e["rk"] for e in final)
        want_s = _uniq(e["sid"] for e in final)
        for e in final:
            if e.get("back"):
                print(f"{name} <-> Plex: '{L.get('name')}': a new copy of '{e['back']['title']}' (set aside when its "
                      "file left the library) is in the library: it goes back into the playlist", flush=True)
            if e.get("was"):
                t = (lib.get(e["rk"]) if e["rk"] else None) or stracks.get(e["sid"]) or {}
                print(f"{name} <-> Plex: '{L.get('name')}': the file of '{t.get('title') or e['was']}' has left the "
                      "library (not taken as removed): " + ("its new copy goes into the playlist" if e["rk"] else
                                                            f"no new copy found, so it stays on {name} only"), flush=True)
        # ---- the deletion guard: what each side loses since the last sync once both sides' changes
        # are put together (the songs gone from it there, and those taken out because they went
        # from the other side - 2026-11-15 audit: each side's own alone let twice the limit through)
        # (a file that's left the library isn't something this sync takes out of Plex: not counted, 30 Nov 2026)
        lost_p = len(Bp - set(want_p) - replaced) if pinfo is not None else 0
        lost_s = len(Bs - set(want_s)) if sp is not None else 0
        # (exactly which songs each side would lose: Sync Anyway is for those, as shown, and no more)
        gsig = hashlib.sha256(json.dumps([sorted(map(str, Bp - set(want_p) - replaced)) if pinfo is not None else [],
                                          sorted(map(str, Bs - set(want_s))) if sp is not None else []]).encode()).hexdigest()[:32]
        force_guard = any("limit" in h and h.get("sig") == gsig for h in okd)
        if B and not force_guard and (lost_p >= lim or lost_s >= lim):
            side, k = ("Plex", lost_p) if lost_p >= lim else (name, lost_s)
            L.update(at=now, held={"plex": lost_p, "service": lost_s, "limit": lim, "sig": gsig},
                     error=f"Held back: the {side} playlist would have {k} songs fewer than at the last sync. Nothing was "
                           f"changed. If that's right, press Sync Anyway.")
            return
        # ---- write Plex
        L["dirty"] = sorted(dirty | {"plex"})          # (until it's done)
        self.save()
        if L.get("plexId") is None:
            if want_p:
                svc.backup._fresh()
                r = app.apply_changes({"playlistId": None, "title": title, "desired": [{"ratingKey": rk} for rk in want_p]}, px)
                L["plexId"] = r["playlistId"]
                self.save()                     # (never made twice)
                ok_p = r["verified"]
            else:
                ok_p = True
        elif P != want_p or pname != title:
            free = {}
            for t in plive:
                free.setdefault(t["ratingKey"], []).append(t["itemId"])
            desired = [{"itemId": free[rk].pop(0) if free.get(rk) else None, "ratingKey": rk} for rk in want_p]
            svc.backup._fresh()
            direction.refuse_into(svc, L["plexId"])     # (again as it's written: reading it all can take minutes)
            r = app.apply_changes({"playlistId": L["plexId"], "title": title, "desired": desired,
                                   "expected": [t["itemId"] for t in plive]}, px, app.snapshot_dir(svc.uid or app.OWNER))
            ok_p = r["verified"]
        else:
            ok_p = True
        if ok_p:
            dirty.discard("plex")
        L["dirty"] = sorted(dirty | {"service"}) or None
        self.save()
        # ---- write the service
        keep = {sid for sid, t in stracks.items() if t.get("unavailable")}
        # (what was read there, each as often as it was: the write takes off nothing else - a song added on the
        # service since the read is left for the next sync to bring to Plex, 30 Nov 2026: see tidal.Backup.put)
        seen = [t["ratingKey"] for t in slive or [] if t.get("ratingKey")]
        refused, swapped = set(), {}
        try:
            if L.get("svcId") is None:
                svc.backup._fresh()
                L["svcId"] = td.create_playlist(title, tidal.description((pinfo or {}).get("summary")))
                self.save()                     # (never made twice)
                _, _, _, refused = svc.backup.put(td, L["svcId"], want_s, made=True, keep=keep, swapped=swapped)
            else:
                if sname != title:
                    svc.backup._fresh()
                    td.update_playlist(L["svcId"], title, sp.get("description") or "")
                if T != want_s or repeats:      # (Sync Anyway past a repeat: taken out)
                    # (had: what it was read as holding a moment ago. Read as empty now, that's the service's
                    # trouble, not "all gone": every song would be added again - audit 2026-11-27)
                    _, _, _, refused = svc.backup.put(td, L["svcId"], want_s, keep=keep, swapped=swapped,
                                                      had=len(slive or []), seen=seen)
        finally:
            # (YouTube Music can put a song in as another video of it: the song's match goes to that video, as the
            # copies' does, so it's found as the same song from now on - 22 Nov 2026)
            svc.backup._swapped([{"ratingKey": e["rk"]} for e in final if e["rk"] and e["sid"] in swapped], swapped)
        # (...and the base has the video that went in: with the one asked for, the next sync took that one as
        # taken off the service, and took the song out of Plex)
        for e in final:
            if e["sid"] in swapped:
                new = swapped[e["sid"]]
                if new in by_sid and by_sid[new] is not e:      # (already another of the playlist's: once only)
                    why_p[e["rk"]] = {"status": "twice"}
                    e["sid"] = None
                else:
                    by_sid.pop(e["sid"], None)
                    e["sid"] = by_sid[new] = new
        # ---- the new base: what both sides hold now
        for e in final:
            if e["sid"] in refused:             # (the service wouldn't take it: on Plex's side only)
                why_p[e["rk"]] = {"status": "refused"}
                e["sid"] = None
        # (Plex's read-back not matching: the last base kept, so the next sync does it again rather
        # than taking a song Plex didn't take as removed there - 2026-11-15 audit)
        dirty.discard("service")
        L["dirty"] = sorted(dirty) or None
        if ok_p:
            L["base"] = [[e["rk"], e["sid"]] for e in final]
            # (kept with the base they go with: the empty entries it has accounted for, the songs still set aside)
            L["empties"], L["aside"] = empties, aside or None
            L.pop("emptiesTop", None)           # (kept for a few hours on 30 Nov 2026: no longer gone by)
            if ids is not None:
                # (the ones there now, all of them, and the ones seen before that aren't listed at all just now;
                # not one that's listed with its video again. Never more than 2000 of the unlisted ones)
                unlisted = [x for x in seen_dead or [] if x not in set(ids) and x not in alive]
                L["dead"] = sorted(ids) + unlisted[-2000:]
        L["name"] = title
        lib_brief = lambda rk: {k: (lib.get(rk) or {}).get(k) for k in ("ratingKey", "title", "artist", "album", "duration")}
        svc_brief = lambda t: {k: t.get(k) for k in ("title", "artist", "album", "duration")}
        plex_only = [{"rk": e["rk"], **lib_brief(e["rk"]), "why": (why_p.get(e["rk"]) or {}).get("status") or "none",
                      "cands": [{k: c.get(k) for k in ("id", "title", "artist", "album", "duration")}
                                for c in ((why_p.get(e["rk"]) or {}).get("cands") or []) if not c.get("atmos")][:4]}
                     for e in final if e["rk"] and not e["sid"]]
        svc_only = [{"sid": e["sid"], **svc_brief(stracks.get(e["sid"]) or {}),
                     "why": (why_s.get(e["sid"]) or {}).get("state") or "none",
                     "cands": [lib_brief(rk) for rk in (why_s.get(e["sid"]) or {}).get("cands") or []][:4]}
                    for e in final if e["sid"] and not e["rk"]]
        if L.get("waiting") and (not svc_only or now - L["waiting"] > WAIT_FOR):
            L.pop("waiting", None)
        # (the downloads asked for that the library hasn't got yet: still only on the service, as not in the library)
        still = {e["sid"] for e in svc_only if e["why"] == "none"}
        L["getting"] = [x for x in L.get("getting") or [] if x in still] if L.get("waiting") else []
        if not L["getting"]:
            L.pop("getting", None)
        L.update(at=now, libAt=app._lib.get("loadedAt"), plexOnly=plex_only[:300], svcOnly=svc_only[:300],
                 counts={"both": sum(1 for e in final if e["rk"] and e["sid"]), "plexOnly": len(plex_only),
                         "svcOnly": len(svc_only), "total": len(final),
                         "addedPlex": len([x for x in want_p if x not in set(P)]), "addedService": len([x for x in want_s if x not in set(T)]),
                         "removedPlex": len([x for x in P if x not in set(want_p)]), "removedService": len([x for x in T if x not in set(want_s)])},
                 error=None if ok_p else "Plex took it, but reading it back didn't match: the next sync tries again")
        L.pop("okd", None)

    # ------------------------------------------------------------ by itself
    def tick(self, now):
        svc, c = self.svc, self.svc.cfg()
        lids = [k for k, L in self.links.items() if not L.get("held") and not self.paused(k)]
        if not lids or self.busy() or not svc.signed_in() or app.plex is None:
            return
        if getattr(svc, "all_running", False):
            return                      # (Sync Now is going through its steps: not in between them, 2026-11-27)
        from musicservices import NIGHTLY_HOUR, nightly_after, nightly_due, nightly_taken
        if c.get("bothNightly", True) and now.hour >= NIGHTLY_HOUR and nightly_due(c, "bothLastRun", "bothRetry", now):
            # (the day kept only once the sync's been taken: one turned away as busy is tried next minute,
            # audit 2026-11-20; one taken that then fails as a whole is tried again later that day, audit 2026-11-27)
            try:
                self.sync(lids, why="nightly", after=nightly_after(svc, "bothRetry", now, f"{svc.name} <-> Plex"))
            except app.ApiError as e:
                if e.status == 409:
                    return
                raise
            nightly_taken(svc, "bothRetry", now)
            svc.save(bothLastRun=now.strftime("%Y-%m-%d %H:%M"))
            return
        lib_at = app._lib.get("loadedAt")
        waiting = [k for k in lids if self.links[k].get("waiting") and lib_at and lib_at != self.links[k].get("libAt")]
        if waiting:
            self.sync(waiting, why="downloads arrived")
