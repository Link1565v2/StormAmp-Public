"""Tidal, YouTube Music and Spotify: the streaming services the owner's playlists are copied to.

Moved out of app.py on 2026-11-09, unchanged but for what it reads from app.py, now `app.<name>`:
the settings (app.auth), the Plex connection (app.plex), the library (app.library(), app._lib) and
the rest. `app` is the running app.py itself, handed over as it starts (app.py: `musicservices.app
= sys.modules[__name__]`), so each is read as it is then (main() sets auth and plex later).
"""
import base64
import collections
import json
import os
import re
import secrets
import shutil
import struct
import subprocess
import tempfile
import threading
import time
import traceback

import converted
import direction
import downsync
import findmissing
import dpapi
import mvmove
import spotify
import tidal
import twoway
import ytmrelay
import ytmusic
from matcher import core, norm
from plex import PlexError

app = None                  # app.py (set by app.py as it starts)


# ---------------------------------------------------------------- Tidal and YouTube Music
# Streaming services the owner's playlists are copied to (backups, see tidal.Backup), whose
# own playlists are shown here, and which songs can be added to. Each has a Service: its
# settings in settings.json (Service.setting), the matches and copies in its state file
# beside it (tidal.json, ytmusic.json), and its own sign-in. Its routes are /api/<key>/...
NIGHTLY_HOUR = 3            # the nightly syncs run after 3 am (or at start-up, if it was missed)
LISTS_FOR = 300             # s a service's list of playlists is reused
SYNC_ALL_LONGEST = 6 * 3600 # s Sync Now waits for one of its steps before letting the nightly syncs run again
_svc_lock = threading.Lock()  # token renewals (during a sync) and Settings both write the settings


def owner_plex():
    if app.plex is None:
        raise app.plex_unavailable()
    return app.plex


def _result(r):
    return {k: v for k, v in r.items() if k not in ("ids", "rks")}


# A nightly sync that's taken and then fails as a whole (the service or Plex not answering) is tried again later
# the same day, after these waits, and then not until tomorrow: one bad moment doesn't use up the day, and a
# service that's down isn't asked every minute (audit 2026-11-27 L3). Each way keeps its own retry in the
# person's settings, beside its last run: "nightlyRetry", "fromRetry", "bothRetry" = {"day", "tries", "at"}.
NIGHTLY_RETRY = (1800, 3600, 7200)


def nightly_due(c, last_key, retry_key, now):
    """Whether a nightly sync is due at `now` (a datetime): not run today, or a retry of today's is due."""
    today = now.strftime("%Y-%m-%d")
    if (c.get(last_key) or "")[:10] != today:
        return True
    r = c.get(retry_key) or {}
    return r.get("day") == today and r.get("at") is not None and now.timestamp() >= r["at"]


_retry_lock = threading.Lock()  # (a retry marked as going, and a sync's end writing the next one)


def nightly_taken(svc, retry_key, now):
    """The nightly sync's been taken: a retry that was due is now going, so it isn't started twice."""
    with _retry_lock:
        r = svc.cfg().get(retry_key) or {}
        if r.get("day") == now.strftime("%Y-%m-%d") and r.get("at") is not None and r["at"] <= now.timestamp():
            svc.save(**{retry_key: dict(r, at=None)})


def nightly_after(svc, retry_key, now, what):
    """after(error) for a nightly sync started at `now`: a failure as a whole is tried again later that day
    (NIGHTLY_RETRY), a sync that went through forgets any retry."""
    day = now.strftime("%Y-%m-%d")

    def after(error):
        with _retry_lock:
            r = svc.cfg().get(retry_key) or {}
            if not error:
                if r:
                    svc.save(**{retry_key: None})
                return
            tries = (r.get("tries") or 0) + 1 if r.get("day") == day else 1
            wait = NIGHTLY_RETRY[tries - 1] if tries <= len(NIGHTLY_RETRY) else None
            svc.save(**{retry_key: {"day": day, "tries": tries, "at": time.time() + wait if wait else None}})
        print(f"{what}: the nightly sync failed" + (f", tried again in {wait // 60} minutes" if wait
                                                     else ", not tried again until tomorrow"), flush=True)
    return after


# What a sync that failed on a sign-in leaves behind, in words a person can act on. The service's
# own words are no use to anybody, and they sit in the playlist's row until the next sync. So the
# rows are put into plain words as they're handed to the page, which mends the ones already kept
# as well as any new one.
#
# Two different things, which mustn't be confused (they were, for a morning, on 15 November 2026):
#   - signed out: 401/403, a revoked or expired Google token, a lapsed browser session
#   - YouTube Music's HTTP 400 "Request contains an invalid argument": NOT signed out. Since 29
#     August 2025 YouTube Music answers every request made with a Google (OAuth) sign-in from
#     an app like this with it - a change on YouTube's side, with no way round it found yet
#     (ytmusicapi issue 813, still open; its maintainer, 1 September 2026: "I don't see any path
#     forward"). Telling someone who has just signed in that they're signed out sends them
#     round in circles; saying what's actually happening sends them to what works.
_SIGNED_OUT = re.compile(r"HTTP (?:401|403)\b|\binvalid[_ ]grant\b|sign-in has lapsed", re.I)
_YTM_REFUSED = re.compile(r"HTTP 400\b.*invalid argument|invalid argument.*HTTP 400\b", re.I | re.S)


# StormAmp stopped using Google sign-ins for YouTube Music altogether on 15 November 2026 (noon,
# Brisbane time). A 400 kept from before then was YouTube Music refusing one; after it, a 400 is
# something else, and is said as no more than it is.
GOOGLE_DROPPED = 1794708000


def said_error(text, name, at=None):
    """A sync's error in words for the person, or None. `at`: when it happened."""
    if not text:
        return text
    if _SIGNED_OUT.search(str(text)):
        return f"Not signed in to {name} when this ran - sign in again, then sync."
    if name == "YouTube Music" and (_YTM_REFUSED.search(str(text)) or re.search(r"HTTP 400\b", str(text))):
        if at is not None and at >= GOOGLE_DROPPED:
            return "YouTube Music refused the request (HTTP 400)."
        return ("This sync went through a Google sign-in, which YouTube Music refuses from apps like StormAmp "
                "(it answers HTTP 400, and has since August 2025). StormAmp doesn't use Google sign-ins any "
                "more - sync again.")
    return text


def header_text(text):
    """A song's title or artist as an HTTP header value. Headers are ASCII, and titles are not
    (accents, Japanese, the en dash in half our album names), so anything else goes the way
    email has always sent it: "=?utf-8?B?<base64>?=". The app on the other end unwraps it
    (ytmclient's StormAmpServer.Unwrap)."""
    text = re.sub(r"[\r\n]+", " ", text or "")
    if text.isascii() and (text == "" or text.isprintable()):
        return text
    return "=?utf-8?B?" + base64.b64encode(text.encode("utf-8")).decode() + "?="


def _song(t, m, res, dup):
    """One song of a backed-up playlist, and where it stands with the service: "on" (in the
    copy at the last sync or check), "next" (goes on at the next sync), "review", "none"
    (not found), "unavailable" (found, but the service won't play it here), "skip" (left
    off on purpose), "dup" (in the playlist twice: the copy has it once), "new" (not
    looked up yet) or "uploading" (set by Service.songs: in the uploads going now)."""
    row = {k: t.get(k) for k in ("ratingKey", "title", "artist", "album", "duration", "albumKey", "artistKey", "albumArtist")}
    if not m or m.get("fp") != tidal.fingerprint(t):
        return {**row, "state": "new", "status": None, "id": None, "cands": [], "tidal": None}
    tid = m.get("id")
    pick = next((c for c in m.get("cands") or [] if c["id"] == tid), None) or m.get("pick") if tid else None
    row.update(status=m["status"], id=tid, cands=m.get("cands") or [], tidal=pick)
    if m["status"] not in ("auto", "manual") or not tid:
        row["state"] = m["status"]
    elif dup:
        row["state"] = "dup"
    elif tid in (res.get("unavailable") or []):
        row["state"] = "unavailable"
    elif tid in set(res.get("ids") or []):
        row["state"] = "on"
    else:
        row["state"] = "next"
    return row


class Service:
    """What Tidal and YouTube Music share. Settings: {"playlists" (Plex ids kept there),
    "nightly", "lastRun", ...and the sign-in's own}.

    One of these is one person's copies on one service: their sign-in, the playlists they
    chose, their own Plex, and the Backup that keeps the copies up. `uid` None is the owner's
    (kept in settings.json, as it always was); anyone else's is kept in ytmpeople.py, in the
    same shape, so this reads both the same way. Everyone's runs on its own: its own client,
    its own locks, its own sync."""
    key = name = setting = state_file = ""
    images = None               # the pattern its cover addresses match (passed through /img)
    people = False              # others can have their own of this service (YouTube Music can)
    people_store = "ytm_people" # (where theirs is kept: app.<this>, a ytmpeople.People)
    NAME_MAX = 0                # the most characters it takes in a playlist's name (as its client cuts them)

    def __init__(self, uid=None):
        self.uid = uid          # None: the owner's
        self.backup = None      # tidal.Backup, set by main() (or app.ytm_for for one person's)
        self.cache = {"lists": None, "at": 0, "tracks": {}}   # tracks: id -> (key, tracks)
        self.last_sync = None   # {"at", "count", "error"}: how the last sync ended (for Activity)
        # a sync, from when it's asked for to when it's done (before_sync included: Backup's
        # own running only starts after that); `preparing` is its progress meanwhile
        self.syncing, self.preparing = False, None
        self._sync_lock = threading.Lock()
        self.all_running = False    # Sync Now for all three ways at once (sync_all)
        self._down = None       # downsync.DownSync: their playlists on the service, brought back to Plex
        self._both = None       # twoway.TwoWay: playlists synced both ways
        self._find = None       # findmissing.FindMissing: a sync into Plex's missing songs, found and downloaded

    @property
    def down(self):
        """Playlists brought back from the service to Plex (downsync.py): kept beside the
        copies the other way (<their state file>-down.json), so it's whoever's this is."""
        if self._down is None and self.backup is not None:
            downsync.app = app
            root, ext = os.path.splitext(self.backup.path)
            self._down = downsync.DownSync(root + "-down" + ext, self)
        return self._down

    @property
    def find(self):
        """Find Missing Songs (findmissing.py): per playlist synced into Plex, its missing songs looked up on Tidal or
        YouTube Music and downloaded, kept beside the others (<their state file>-find.json)."""
        if self._find is None and self.backup is not None:
            findmissing.app = app
            root, ext = os.path.splitext(self.backup.path)
            self._find = findmissing.FindMissing(root + "-find" + ext, self)
        return self._find

    @property
    def both(self):
        """Playlists synced both ways (twoway.py), kept beside the others (<their state file>-both.json)."""
        if self._both is None and self.backup is not None:
            twoway.app = app
            root, ext = os.path.splitext(self.backup.path)
            self._both = twoway.TwoWay(root + "-both" + ext, self)
        return self._both

    def cfg(self):
        """Everything kept for whoever's this is: the owner's from settings.json, anyone
        else's from ytmpeople (the same shape, secrets protected the same way)."""
        if self.uid is None:
            return app.auth.settings.get(self.setting) or {}
        return getattr(app, self.people_store).record(self.uid)

    def _unanswered(self):
        """(read, write) for tidal.create_once's note of a playlist whose making went unanswered: kept with this
        person's settings for the service, so the next sync looks for it and doesn't make another."""
        return (lambda: dict(self.cfg().get("unansweredCreates") or {}),
                lambda d: self.save(unansweredCreates=d or None))

    def save(self, **changes):
        with _svc_lock:
            if self.uid is None:
                app.auth.save_setting(self.setting, {**self.cfg(), **changes})
            else:
                getattr(app, self.people_store).save(self.uid, **changes)

    def synced_plex(self):
        """The Plex playlists (ids) this person keeps in step with this service, any way: copied there, brought
        back from there (the ones ticked), or both ways."""
        ids = {str(x) for x in self.cfg().get("playlists") or []}
        if self.down is not None:
            on = set(self.down.chosen())
            ids |= {str(r["plexId"]) for sid, r in self.down.state["playlists"].items() if sid in on and r.get("plexId")}
        if self.both is not None:
            ids |= {str(x) for x in self.both.plex_ids()}
        return ids

    def name_limit(self, pid):
        """(characters, service's name) for this person's Plex playlist `pid`: see name_limit below."""
        return name_limit(pid, self.uid)

    def plex(self):
        """Whose playlists are being copied: their own Plex, not the owner's."""
        return owner_plex() if self.uid is None else app.plex_for(self.uid)

    def signed_in(self):
        raise NotImplementedError

    def connect(self):
        raise NotImplementedError

    def song_id(self, raw):
        """A song's id from a pasted link (or the id itself), or None."""
        raise NotImplementedError

    def status(self):
        machine = getattr(getattr(app, "plex", None), "machine_id", None)
        c, b = self.cfg(), self.backup
        pls = b.state["playlists"]
        return {"signedIn": self.signed_in(), "machineId": machine, "playlists": c.get("playlists") or [],
                "nightly": c.get("nightly", True), "lastRun": c.get("lastRun"),
                "running": self.syncing or b.running, "progress": b.progress or self.preparing,
                "results": self._copy_results(c, pls),
                "down": self.down.status() if self.down else None, "both": self.both.status() if self.both else None,
                "find": self._find_status(),
                "allRunning": self.all_running}

    def _copy_results(self, c, pls):
        """Each copied playlist's last sync. One of someone else's that isn't shared with them any more says whose
        ("unshared"), synced yet or not: it's off their list, so its row comes from here."""
        out = {pid: self.live_result(pls[pid]) for pid in c.get("playlists") or [] if pid in pls}
        for pid in c.get("playlists") or []:
            p = direction.paused(self, pid)
            if p and not p["shared"]:
                out[pid] = {**out.get(pid, {}), "unshared": p["from"]}
        return out

    def _find_status(self):
        try:
            return self.find.status() if self.find else None
        except Exception:       # noqa: BLE001 (the page goes on without it)
            traceback.print_exc()
            return None

    def sync_all(self, gen=None):
        """Sync Now on the service's page (2026-11-21: one list for all three ways): the copies of Plex
        playlists, then the ones brought back to Plex, then the ones synced both ways - each only if
        there are any, one after the other (they never run alongside each other), in a thread."""
        with self._sync_lock:
            if self.all_running or self.syncing or (self.backup and self.backup.running) or \
                    (self.down and self.down.running) or (self.both and self.both.running):
                raise app.ApiError(409, f"A {self.name} sync is already running")
            self.all_running = True
        # (anything going wrong before the steps start mustn't leave it set: nothing else clears it, and since
        # 27 Nov the nightly syncs wait while it is - they'd have stopped, quietly, until a restart)
        try:
            c = self.cfg()
            steps = []
            if c.get("playlists"):
                steps.append(("to " + self.name, lambda: self.sync([str(x) for x in c["playlists"]], gen),
                              lambda: self.syncing or self.backup.running))
            # (those into someone else's playlist are paused, 2026-12-20: not a step of their own)
            if self.down and [s for s in self.down.chosen() if not self.down.paused(s)]:
                steps.append((self.name + " to Plex", lambda: self.down.sync(self.down.chosen(), why="Sync Now"),
                              lambda: self.down.running))
            if self.both and [k for k in self.both.links if not self.both.paused(k)]:
                steps.append(("both ways", lambda: self.both.sync(list(self.both.links), why="Sync Now"),
                              lambda: self.both.running))
            why = next((p["why"] for p in [self.down.paused(s) for s in (self.down.chosen() if self.down else [])]
                        + [self.both.paused(k) for k in (self.both.links if self.both else [])] if p), None)
            if not steps and why:
                raise app.ApiError(403, why)
            if not steps:
                raise app.ApiError(400, "Choose how a playlist syncs first")
        except BaseException:
            self.all_running = False
            raise

        def run():
            try:
                for what, start, going in steps:
                    try:
                        start()
                    except app.ApiError as e:          # (one that can't start now: said, and the rest still run)
                        print(f"{self.name}: Sync Now, {what}: {e}", flush=True)
                        continue
                    # (a step that never ends doesn't hold the nightly syncs off for good: they skip while this is
                    # going, since 41b18f2; after SYNC_ALL_LONGEST it's said and let go, audit 2026-11-29)
                    began = time.time()
                    while going():
                        if time.time() - began > SYNC_ALL_LONGEST:
                            print(f"{self.name}: Sync Now, {what}: still going after "
                                  f"{SYNC_ALL_LONGEST // 3600} hours, not waited for any longer", flush=True)
                            return
                        time.sleep(0.5)
            finally:
                self.all_running = False
        try:
            threading.Thread(target=run, daemon=True).start()
        except BaseException:
            self.all_running = False
            raise

    def uploading(self):
        """{ratingKey: "queued" / "sending" / "processing"} of the uploads going now (YouTube Music)."""
        job = getattr(self, "upload_job", None)
        return dict(job.get("states") or {}) if job and job.get("running") else {}

    def live_result(self, res):
        """A playlist's last sync, its counts as things stand now: songs reviewed, left off or
        being uploaded since are counted where they are (not where the sync left them)."""
        out = _result(res)
        if out.get("error"):
            out["error"] = said_error(out["error"], self.name, res.get("at"))
        rks = res.get("rks")
        if rks is None:
            return out                          # (synced before its songs were kept: as the sync said)
        ms, up = self.backup.state["matches"], self.uploading()
        n = {"review": 0, "none": 0, "skip": 0, "uploading": 0}
        for rk in rks:
            st = (ms.get(rk) or {}).get("status")
            if rk in up and st in ("review", "none"):
                n["uploading"] += 1
            elif st in n:
                n[st] += 1
        return {**out, **n}

    def choose(self, body):
        rk = str(body.get("ratingKey", ""))
        raw = body.get("id")
        if raw is None:
            self.backup.choose(rk, None)
            return {"ok": True}
        sid = self.song_id(str(raw).strip())
        if not sid:
            raise app.ApiError(400, self.link_help)
        found = self.connect().tracks([sid])
        if not found:
            raise app.ApiError(404, f"{self.name} has no song with that link")
        self.backup.choose(rk, found[0]["ratingKey"], found[0])
        return {"ok": True, "track": found[0]}

    def songs(self, pid, check=False):
        """Every song of a Plex playlist, with how it stands on the service (see _song).
        `check`, or a copy last synced before this was recorded, reads the copy itself
        (only reads)."""
        b = self.backup
        with b.on_server(b._epoch):
            return self._songs(pid, check, b)

    def _songs(self, pid, check, b):
        px = direction.plex_of(self, pid)
        try:
            pl, items = px.playlist(pid), px.playlist_items(pid)
        except PlexError as e:
            raise app.ApiError(404, f"Couldn't read that playlist from Plex: {e}")
        res = b.state["playlists"].get(pid) or {}
        if res.get("tidalId") and (check or "ids" not in res) and not (self.syncing or b.running) and self.signed_in():
            try:
                td = self.connect()
                cur = td.playlist(res["tidalId"])
                ids = [x["id"] for x in td.items(res["tidalId"]) if x["type"] == "tracks"] if cur else []
            except tidal.TidalError:
                if check:
                    raise
                ids = None                      # not now: shown from what's known
            if ids is not None:
                b.checked(pid, ids, None if cur else f"The {self.name} copy is gone (deleted on {self.name}?): the next sync stops syncing it")
                res = b.state["playlists"][pid]
        if res and res.get("rks") != [t["ratingKey"] for t in items]:
            with b._lock:                       # (its songs now, for the counts kept live: live_result)
                b._fresh()
                b.state["playlists"][pid]["rks"] = [t["ratingKey"] for t in items]
            res = b.state["playlists"][pid]
        seen, songs, up = set(), [], self.uploading()
        for t in items:
            m = b.state["matches"].get(t["ratingKey"])
            tid = m.get("id") if m and m["status"] in ("auto", "manual") else None
            row = _song(t, m, res, tid in seen if tid else False)
            if t["ratingKey"] in up and row["state"] in ("review", "none", "unavailable", "new", "on", "next", "skip"):
                row.update(state="uploading", upload=up[t["ratingKey"]])
            songs.append(row)
            if tid:
                seen.add(tid)
        return {"pid": pid, "machineId": getattr(px, "machine_id", None), "title": pl["title"], "chosen": pid in (self.cfg().get("playlists") or []),
                "result": self.live_result(res) if res else None, "songs": songs}

    def lookup(self, body, px=None):
        """Look a song up again (it was wrong, or the service has it now)."""
        with self.backup.on_server(self.backup._epoch):
            if app.plex_switching() or (px is not None and px.machine_id != getattr(app.plex, "machine_id", None)):
                raise app.ApiError(409, "The Plex server changed: reopen the playlist and try again")
            pid, rk = str(body.get("pid", "")), str(body.get("ratingKey", ""))
            px = direction.plex_of(self, pid) if px is None or direction.others(self, pid) else px
            try:
                t = next((x for x in px.playlist_items(pid) if x["ratingKey"] == rk), None)
            except PlexError as e:
                raise app.ApiError(404, f"Couldn't read that playlist from Plex: {e}")
            if not t:
                raise app.ApiError(404, "That song isn't in the playlist any more")
            m = self.backup.match_for(self.connect(), t, force=True)
            self.backup.save()
            return _song(t, m, self.backup.state["playlists"].get(pid) or {}, False)

    # The owner's playlists on the service, to look at here: songs in the library play, the
    # rest link to the service. The backup copies of Plex playlists are among them, marked
    # with the Plex one's id.
    def lists(self, force=False, strict=False):
        """Their playlists on the service. Signed out: none, for a page to show (its own page
        says to sign in again); strict (a sync, which would take a playlist missing from them as
        deleted - 2026-11-15 audit), a TidalError instead."""
        if not self.signed_in():
            if strict:
                raise tidal.TidalError(f"Not signed in to {self.name}: sign in again on its page", 401)
            return []
        c = self.cache
        if force or c["lists"] is None or time.time() - c["at"] > LISTS_FOR:
            try:
                c["lists"], c["at"] = self.connect().my_playlists(), time.time()
            except tidal.TidalError as e:
                # signed out on the service's side (a lapsed or refused sign-in): no playlists to
                # show, not an error - the service's own page says to sign in again
                if not strict and (e.status in (401, 403) or _SIGNED_OUT.search(str(e))
                                   or (self.key == "ytm" and _YTM_REFUSED.search(str(e)))):
                    return []
                raise
        copies = {p.get("tidalId"): pid for pid, p in self.backup.state["playlists"].items() if p.get("tidalId")}
        # (2026-11-21: and the ones synced both ways, marked with their Plex half, so Add to Playlist
        # offers only that one - a song added to either side ends up on both anyway)
        both = self.both
        halves = {L["svcId"]: L.get("plexId") for L in (both.links.values() if both else ()) if L.get("svcId")}
        return [{**p, "copyOf": copies.get(p["id"]),
                 **({"bothWith": halves[p["id"]] or True} if p["id"] in halves else {})} for p in c["lists"]]

    def _mine(self, tid):
        p = next((x for x in self.lists() if x["id"] == tid), None) or next(
            (x for x in self.lists(force=True) if x["id"] == tid), None)
        if not p:
            raise app.ApiError(404, f"No such playlist of yours on {self.name}")
        return p

    def list(self, tid):
        """One of the owner's playlists on the service, its songs matched to the library
        ("ratingKey" of the library track) where they're surely the same; the rest marked extOnly."""
        p = self._mine(tid)
        # read again when it changes there (or, if the service doesn't say when, now and
        # then), or the library is re-read
        key = (p["modified"] or p["count"], app._lib["loadedAt"], None if p["modified"] else int(time.time() // LISTS_FOR))
        cached = self.cache["tracks"].get(tid)
        if cached and cached[0] == key:
            return {"playlist": p, "tracks": cached[1]}
        tracks = self.connect().playlist_tracks(tid)
        lib, out = app.library(), []
        # songs the backup already paired with a library track (surely or by the owner's choice)
        paired = {m["id"]: rk for rk, m in self.backup.state["matches"].items()
                  if m.get("id") and m["status"] in ("auto", "manual") and lib.get(rk)}
        for t in tracks:
            atmos = {"atmos": True} if t.get("atmos") else {}   # (Dolby Atmos only: Tidarr's player can't play it)
            atmos.update({"hasAtmos": True} if t.get("hasAtmos") else {})
            if t["ratingKey"] in paired:
                out.append({**app.public_track(lib.get(paired[t["ratingKey"]])), "svcId": t["ratingKey"], "svcAlbumId": t.get("albumId"),
                            **({"svcAtmos": True} if atmos else {})})
                continue
            m = None if t.get("unavailable") else app.in_library(lib, t)
            if m:
                out.append({**app.public_track(lib.get(m)), "svcId": t["ratingKey"], "svcAlbumId": t.get("albumId"),
                            **({"svcAtmos": True} if atmos else {})})
            else:
                out.append({"ratingKey": f"{self.key}-{t['ratingKey']}", "ext": t["ratingKey"], "extOnly": True,
                            "unavailable": bool(t.get("unavailable")), "title": t["title"], "artist": t["artist"],
                            "album": t["album"], "albumId": t.get("albumId"), "duration": t["duration"], **atmos})
        self.cache["tracks"][tid] = (key, out)
        return {"playlist": p, "tracks": out}

    def add(self, tid, body):
        """Add library songs to the end of one of the owner's own playlists on the service,
        as Add to Playlist does in Plex. Not to a copy of a Plex playlist: the next sync
        would take them off again. Each song is found as for the backup (and the match kept
        for it). If any is unsure, nothing is added yet: they come back as "choose", with
        the candidates, and the page asks again with "picks" {ratingKey: id, or null to
        leave it out}. Songs already in the playlist are skipped; it's read back to check."""
        p = self._mine(tid)
        if p["copyOf"]:
            raise app.ApiError(400, f"That's the {self.name} copy of a Plex playlist: add to the Plex playlist, "
                                f"and the songs go to {self.name} at its next sync")
        rks = list(dict.fromkeys(str(x) for x in body.get("ratingKeys") or []))
        picks = {str(k): str(v) if v else None for k, v in (body.get("picks") or {}).items()}
        if not rks:
            raise app.ApiError(400, "No songs to add")
        lib, td, b = app.library(), self.connect(), self.backup
        row = lambda t: {k: t.get(k) for k in ("ratingKey", "title", "artist", "album", "duration")}
        want, choose, none = [], [], []      # want: (library track, song id)
        try:
            for rk in rks:
                t = lib.get(rk)
                if not t:
                    raise app.ApiError(404, "A song isn't in the library any more: refresh the page")
                m = b.match_for(td, t)
                if rk in picks:
                    if not picks[rk]:
                        continue              # left out this time
                    if not any(c["id"] == picks[rk] for c in m.get("cands") or []):
                        raise app.ApiError(400, f"That isn't one of {self.name}'s songs for “{t['title']}”")
                    if picks[rk] != m.get("id") or m["status"] not in ("auto", "manual"):
                        b.choose(rk, picks[rk])  # the backup goes by the owner's choice too
                    want.append((t, picks[rk]))
                elif m["status"] in ("auto", "manual") and m.get("id"):
                    want.append((t, m["id"]))
                elif m.get("cands"):
                    choose.append({**row(t), "id": m.get("id"), "cands": m["cands"]})
                else:
                    none.append(row(t))
        finally:
            b.save()
        if choose:
            return {"choose": choose, "none": none}
        have = {x["id"] for x in td.items(tid) if x["type"] == "tracks"}
        ids, already = [], 0
        for t, i in want:
            if i in have or i in ids:
                already += 1
            else:
                ids.append(i)
        swapped = {}        # (YouTube Music can put a song in as another video of it: still added)
        unavailable = (set(td.add(tid, ids, swapped=swapped) if getattr(td, "SWAPS", False) else td.add(tid, ids))
                       if ids else set())
        after = {x["id"] for x in td.items(tid) if x["type"] == "tracks"} if ids else have
        missing = [i for i in ids if i not in unavailable and swapped.get(i, i) not in after]
        self.cache["at"] = 0                 # its count and date have changed
        self.cache["tracks"].pop(tid, None)
        title = {i: t["title"] for t, i in want}
        return {"playlist": p["name"], "added": len(ids) - len(unavailable) - len(missing), "already": already,
                "none": none, "unavailable": [title[i] for i in ids if i in unavailable],
                "verified": not missing}

    def refresh_all(self, into=None):
        """Every playlist this service syncs, read now from both sides, for a pull to refresh on its list (2026-11-22:
        the list showed each as at its last sync, so songs added on either side since didn't show till the next).
        For each, what the next sync would change: {"copies": {Plex id: ...}, "back": {service id: ...}, "both":
        {link id: ...}, "readAt"}, one that couldn't be read {"error"}. Only reads: a copy's songs are recorded as
        Check records them, nothing is synced or written to Plex or the service."""
        if not self.signed_in():
            raise app.ApiError(401, f"Not signed in to {self.name}: sign in again on its page")
        out = into if into is not None else {}
        lock = getattr(self, "_rlock", None) or threading.Lock()
        with lock:
            out.update(copies={}, back={}, both={}, readAt=time.time(), done=0, total=0, title="")
        # (Both Ways first, then the ones brought back, then the copies, smallest first: a big copy on Tidal is
        # read a page at a time - "Can't Stump The Trump" took most of 2 1/2 minutes - so the rest show meanwhile)
        # (when each of their playlists on the service last changed, all in one read: a copy, or one brought back,
        # unchanged since it was last read isn't read again - the Tidal copy of a 2000-song playlist is about 100
        # requests, most of two minutes. A service that doesn't say (YouTube Music) is read every time)
        try:
            mods = {p["id"]: p.get("modified") for p in self.lists(force=True, strict=True)}
        except Exception:               # noqa: BLE001 (not known: each is read)
            mods = {}
        jobs = []
        if self.both:
            jobs += [("both", lid, L.get("name") or "", lambda lid=lid: self._both_now(lid))
                     for lid, L in list(self.both.links.items()) if L.get("at")]
        if self.down:
            pls = self.down.state["playlists"]
            jobs += [("back", sid, (pls.get(sid) or {}).get("name") or "", lambda sid=sid: self._back_now(sid, mods))
                     for sid in self.down.chosen()]
        bp = self.backup.state["playlists"]
        copies = sorted((str(p) for p in self.cfg().get("playlists") or []), key=lambda p: (bp.get(p) or {}).get("tracks") or 0)
        jobs += [("copies", pid, (bp.get(pid) or {}).get("title") or "", lambda pid=pid: self._copy_now(pid, mods)) for pid in copies]
        with lock:
            out["total"] = len(jobs)
        for n, (where, key, title, fn) in enumerate(jobs):
            with lock:
                out.update(done=n, title=title)
            try:
                got = fn()
            except Exception as e:      # noqa: BLE001 (one that can't be read is said; the rest are still read)
                if not isinstance(e, (app.ApiError, PlexError, tidal.TidalError)):
                    traceback.print_exc()
                got = {"error": str(e)}
            with lock:
                out[where][key] = got
        with lock:
            out.update(done=len(jobs), title="")
        return out

    def refresh_start(self):
        """refresh_all in the background, for a pull on the list: its state as it goes (refresh_state), each
        playlist's there as soon as it's read, the page filling its rows in as they come. One at a time."""
        if not self.signed_in():
            raise app.ApiError(401, f"Not signed in to {self.name}: sign in again on its page")
        if getattr(self, "_rlock", None) is None:
            self._rlock = threading.Lock()
        with self._rlock:
            if (getattr(self, "refreshing", None) or {}).get("running"):
                return self.refresh_state()
            self.refreshing = {"running": True, "copies": {}, "back": {}, "both": {}, "done": 0, "total": 0, "title": ""}

        def run():
            try:
                self.refresh_all(into=self.refreshing)
            except Exception as e:      # noqa: BLE001 (said on the page)
                with self._rlock:
                    self.refreshing["error"] = str(e)
            finally:
                with self._rlock:
                    self.refreshing["running"] = False
        self._rthread = threading.Thread(target=run, daemon=True)
        self._rthread.start()
        return self.refresh_state()

    def refresh_state(self):
        lock = getattr(self, "_rlock", None)
        if lock is None:
            return {"running": False}
        with lock:
            return json.loads(json.dumps(getattr(self, "refreshing", None) or {"running": False}))

    def _copy_now(self, pid, mods=None):
        """A Plex playlist copied to the service, read now (Plex's songs, and its copy as Check reads it - unless
        the service says the copy hasn't changed since it was last read: `mods`, {its id: when it last changed})."""
        b = self.backup
        copy_read = not (self.syncing or b.running)     # (as songs(): the copy isn't read while it syncs)
        was = b.state["playlists"].get(pid) or {}
        mod = (mods or {}).get(was.get("tidalId"))
        same = bool(mod) and was.get("readMod") == mod and "ids" in was
        d = self.songs(pid, check=not same)
        if mod and not same and copy_read:
            # (when it had last changed, as read before its songs were: changed meanwhile, it's read again next time)
            with b._lock:
                b._fresh()
                if pid in b.state["playlists"]:
                    b.state["playlists"][pid]["readMod"] = mod
            b.save()
        res = b.state["playlists"].get(pid) or {}
        rows = d["songs"]
        if not res.get("tidalId"):
            return {"plex": len(rows), "svc": None}
        on = list(res.get("ids") or [])
        want = {s["id"] for s in rows if s["state"] in ("on", "next", "dup", "unavailable") and s.get("id")}
        return {"plex": len(rows), "svc": len(on), "copyRead": copy_read or same, "unchanged": same,
                "toGo": sum(1 for s in rows if s["state"] == "next"),     # (on the service at the next sync)
                "toFind": sum(1 for s in rows if s["state"] == "new"),    # (new in Plex: looked up at the next sync)
                "toCome": sum(1 for i in on if i not in want)}           # (on the copy, not in Plex: comes off)

    def _back_now(self, sid, mods=None):
        """One of theirs on the service brought back to Plex, read now (the service's songs - kept from the last read
        while the service says it hasn't changed since, `mods` - and the Plex copy)."""
        mod = (mods or {}).get(sid)
        raw = self.cache.setdefault("raw", {})
        kept = raw.get(sid)
        tracks = kept[1] if mod and kept and kept[0] == mod else None
        if tracks is None:
            tracks = self.connect().playlist_tracks(sid)
            if mod:
                raw[sid] = (mod, tracks)
        d = self.down.songs(sid, tracks=tracks)
        res = d.get("result") or {}
        rows = d["songs"]
        want = [s["lib"]["ratingKey"] for s in rows if s["state"] == "in" and s.get("lib")]
        plex = None
        if res.get("plexId"):
            try:
                plex = [t["ratingKey"] for t in direction.plex_of(self, res["plexId"]).playlist_items(res["plexId"])]
            except PlexError as e:
                if e.status != 404:
                    raise
            except (KeyError, IndexError):
                pass
        have, wset = set(plex or []), set(want)
        return {"svc": len(rows), "plex": None if plex is None else len(plex),
                "toGo": sum(1 for rk in wset if rk not in have),               # (into the Plex copy at the next sync)
                "toCome": sum(1 for rk in plex or [] if rk not in wset),       # (in the Plex copy, not on the service)
                "review": sum(1 for s in rows if s["state"] == "review"),
                "none": sum(1 for s in rows if s["state"] == "none")}

    def _both_now(self, lid):
        """A Both Ways playlist, read now: what's changed on each side since its last sync."""
        r = self.both.songs(lid, live=True)
        c = {"plexAdded": 0, "svcAdded": 0, "plexGone": 0, "svcGone": 0}
        for s in r["songs"]:
            if s.get("since") == "added":
                c["plexAdded" if s["side"] == "plex" else "svcAdded"] += 1
            elif s.get("since") == "gone":
                c["plexGone"] += s.get("from") != "service"
                c["svcGone"] += s.get("from") != "plex"
        return {**c, "at": r.get("at"), "read": r.get("read")}

    def sync_of(self, pid):
        """How a Plex playlist syncs with this service: ("both", link id, service id) | ("back", service id, service
        id) | ("copy", pid, service id or None: not copied yet) | None."""
        pid = str(pid)
        for lid, L in (self.both.links if self.both else {}).items():
            if str(L.get("plexId") or "") == pid:
                return ("both", lid, L.get("svcId"))
        if self.down:
            chosen = {str(x) for x in self.cfg().get("fromService") or []}
            for sid, d in list(self.down.state.get("playlists", {}).items()):
                if str(sid) in chosen and str((d or {}).get("plexId") or "") == pid:
                    return ("back", str(sid), str(sid))
        if pid in [str(x) for x in self.cfg().get("playlists") or []]:
            return ("copy", pid, (self.backup.state["playlists"].get(pid) or {}).get("tidalId"))
        return None

    def delete_synced(self, pid):
        """A Plex playlist being deleted on both sides (2026-12-18, the owner's ask: "an option to delete a playlist
        on both sides"): this service's half. Its playlist here is deleted, then it's no longer synced, with the
        service held meanwhile (twoway.Claim) so no sync starts in between and makes it again. One already gone from
        the service is taken as deleted. The Plex playlist itself is the caller's (app.py), once every service's
        half is done. Returns the service playlist's name, for saying so."""
        pid = str(pid)
        how = self.sync_of(pid)
        if not how:
            raise app.ApiError(400, f"It isn't synced with {self.name}: refresh the page")
        mode, ident, sid = how
        claim = twoway.Claim(self, self.both._run_lock if self.both else self._sync_lock)
        if not claim.take(lambda: direction._busy(self)):
            raise app.ApiError(409, f"A {self.name} sync is running: try again once it's done")
        try:
            if sid:
                td = self.connect()  # signed in?
                try:
                    td.delete_playlist(sid)
                except Exception as e:  # noqa: BLE001 (said, with nothing changed here)
                    if getattr(e, "status", None) != 404:
                        raise app.ApiError(502, f"Couldn't delete it on {self.name} ({e})") from None
            self._unsync(how)
        finally:
            claim.release()
        print(f"{self.name}: deleted with its Plex playlist ({mode}, {sid or 'not copied yet'})", flush=True)
        return sid

    def _unsync(self, how):
        """No longer synced (sync_of's how), nothing deleted on either side; the caller holds the service."""
        mode, ident, sid = how
        if mode == "both":
            self.both.unlink(ident, claimed=True)
        elif mode == "back":
            self.save(fromService=[x for x in self.cfg().get("fromService") or [] if str(x) != str(sid)])
            with self.down._lock:
                self.down.state["playlists"].pop(str(sid), None)
            self.down.save()
        else:
            self.save(playlists=[x for x in self.cfg().get("playlists") or [] if str(x) != str(ident)])
            with self.backup._lock:
                self.backup.state["playlists"].pop(str(ident), None)
            self.backup.save()
        self.cache["at"] = 0

    def one_side_gone(self, how, side, title=None):
        """(2026-12-18, the owner's ask: "If I delete on one side only - the sync should set itself to not synced")
        One side of a sync deleted - in Plex, or on the service - so it isn't synced any more: the other side is left as
        it is, a playlist of theirs like any other. Called by a sync that found it gone (it holds the service)."""
        self._unsync(how)
        where = "in Plex" if side == "plex" else f"on {self.name}"
        print(f"{self.name} ({self.uid or 'the owner'}): “{title or how[1]}” was deleted {where}, so it isn't synced any "
              f"more; the other side is left as it is", flush=True)

    def stop_synced(self, pid):
        """The Plex playlist deleted in StormAmp with this service not ticked: no longer synced, its copy here left as it
        is. A sync running now finds it deleted and does this itself, so it isn't waited for. True if done here."""
        how = self.sync_of(pid)
        if not how:
            return False
        claim = twoway.Claim(self, self.both._run_lock if self.both else self._sync_lock)
        if not claim.take(lambda: direction._busy(self)):
            return False
        try:
            self._unsync(how)
        finally:
            claim.release()
        print(f"{self.name} ({self.uid or 'the owner'}): Plex playlist {pid} deleted, so it isn't synced any more; its "
              f"{self.name} copy is left as it is", flush=True)
        return True

    def plex_gone(self, pid, then):
        """A Plex playlist copied to the service and since deleted in Plex (a sync found it gone: plexGone). "off": no
        longer copied, and its copy on the service is a playlist of theirs like any other. "back": that, and the
        copy brought back into Plex (To Plex), at the next sync. Refused while it's in Plex after all (2026-11-22)."""
        if then not in ("off", "back"):
            raise app.ApiError(400, "Stop syncing it, or bring it back to Plex?")
        pid = str(pid)
        res = self.backup.state["playlists"].get(pid) or {}
        if pid not in [str(x) for x in self.cfg().get("playlists") or []] or not res.get("plexGone"):
            raise app.ApiError(400, "That isn't a playlist deleted in Plex: refresh the page")
        if self.syncing or self.backup.running:
            raise app.ApiError(409, f"A {self.name} sync is running: try again once it's done")
        try:
            direction.plex_of(self, pid).playlist(pid)
            raise app.ApiError(409, "That playlist is in Plex after all: refresh the page")
        except PlexError as e:
            if e.status != 404:
                raise app.ApiError(503, "Plex isn't answering, so it can't be told the playlist is gone: try again") from None
        except (KeyError, IndexError):
            pass
        sid = res.get("tidalId")
        self.save(playlists=[x for x in self.cfg().get("playlists") or [] if str(x) != pid])
        with self.backup._lock:
            self.backup.state["playlists"].pop(pid, None)      # (its copy isn't a copy any more: listed as theirs)
        self.backup.save()
        self.cache["at"] = 0
        if then == "back" and sid:
            self.save(fromService=list(dict.fromkeys([*(str(x) for x in self.cfg().get("fromService") or []), sid])))
        print(f"{self.name}: the Plex playlist “{res.get('title') or pid}”, deleted in Plex, isn't copied any more"
              + (f"; its copy comes back into Plex at the next sync" if then == "back" and sid else ""), flush=True)
        return {"ok": True, "svcId": sid}

    def direction_preview(self, mode, ident):
        """What turning a one-way sync round would do, read now: direction.preview (2026-11-25)."""
        direction.app = app
        return direction.preview(self, mode, ident)

    def direction_turn(self, mode, ident, merge=True, origin=None):
        """A one-way sync turned round (Plex to the service <-> the service to Plex): direction.turn."""
        direction.app = app
        return direction.turn(self, mode, ident, merge=merge, origin=origin)

    def before_sync(self):
        """Anything to do (in the sync's thread) before a sync starts."""

    def sync(self, pids, gen=None, let_through=None, after=None):
        """`gen`: app.plex_generation() as it was when these playlists were read: another Plex server since, and
        they're its numbers no longer (third follow-up audit 2026-11-21). after(error): called once it's over,
        with what stopped the whole of it (None: it ran; each playlist's own trouble is on its row).
        One check-and-start for all three ways: down and both take this same _sync_lock (audit 2026-11-27 L4)."""
        epoch = getattr(self.backup, "_epoch", None)    # (the Plex server these ids are of: tidal.Backup.sync)
        switching, now = getattr(app, "plex_switching", None), getattr(app, "plex_generation", None)
        if switching and switching():
            raise app.ApiError(409, "The Plex server is being changed: try again in a moment")
        if gen is not None and now and now() != gen:
            raise app.ApiError(409, "The Plex server changed: choose the playlists again")
        with self._sync_lock:
            if self.syncing or self.backup.running:
                raise app.ApiError(409, f"A {self.name} sync is already running")
            if (self.down and self.down.running) or (self.both and self.both.running):
                raise app.ApiError(409, f"Another {self.name} sync is running: try again once it's done")
            self.syncing = True
        # (Plex playlists brought back from the service are never sent back to it)
        back = (set(self.down.plex_copies()) if self.down else set()) | (self.both.plex_ids() if self.both else set())
        pids = [p for p in pids if p not in back]

        def run():
            error = None
            try:
                self.before_sync()
                self.preparing = None
                self.backup.name_limit = self.name_limit     # (its names cut to the lowest limit, 2026-11-21)
                self.backup.plex_of = lambda pid: direction.plex_of(self, pid)
                self.backup.others = lambda pid: direction.others(self, pid)
                self.backup.after_put = getattr(self, "after_put", None)
                # (the same hold-back as the other two ways, from the person's own Settings, and what Sync Anyway
                # lets through once: 2026-11-21)
                self.backup.hold_limit = lambda n: max(downsync.HOLD_MIN, twoway.guard(n, *twoway.guard_setting(self.cfg())))
                self.backup.let_through = dict(let_through or {})
                self.backup.sync(pids, epoch) if epoch is not None else self.backup.sync(pids)
            except tidal.TidalError as e:
                print(f"{self.name} sync: {e}")
                error = str(e)
            except Exception as e:
                traceback.print_exc()
                error = f"{type(e).__name__}: {e}"
            finally:
                # (2026-12-18: a side found deleted - the Plex playlist, or its copy here - isn't synced any more, still
                # under this sync's own hold)
                for pid in pids:
                    r = self.backup.state["playlists"].get(pid) or {}
                    gone = "plex" if r.get("plexGone") else "service" if r.get("svcGone") else None
                    if gone and pid in [str(x) for x in self.cfg().get("playlists") or []]:
                        try:
                            self.one_side_gone(("copy", pid, r.get("tidalId")), gone, r.get("title"))
                        except Exception:  # noqa: BLE001 (said; the rest still ends)
                            traceback.print_exc()
                failed = [r.get("error") for pid in pids if (r := self.backup.state["playlists"].get(pid)) and r.get("error")]
                self.last_sync = {"at": time.time(), "count": len(pids), "failed": len(failed),
                                  "error": said_error(error or (failed[0] if failed else None), self.name, time.time())}
                self.preparing, self.syncing = None, False
                if after:
                    after(error)
        threading.Thread(target=run, daemon=True).start()

    def nightly(self, now):
        gen = getattr(app, "plex_generation", lambda: None)()   # (before the playlists are read: see sync)
        c = self.cfg()
        if (self.signed_in() and c.get("playlists") and c.get("nightly", True) and app.plex is not None
                and now.hour >= NIGHTLY_HOUR and nightly_due(c, "lastRun", "nightlyRetry", now)
                and not (self.syncing or self.backup.running)
                and not self.all_running):      # (not in between Sync Now's steps: the next one would find it busy)
            # (2026-11-20: the day is only kept once the sync's been taken. It was kept first, so a night
            # when one of its other syncs - from the service, or both ways - was going lost that day's)
            try:
                self.sync(list(c["playlists"]), gen, after=nightly_after(self, "nightlyRetry", now, self.name))
            except app.ApiError as e:
                if e.status != 409:
                    raise
                return                       # (another of its syncs is going: asked again in a minute)
            nightly_taken(self, "nightlyRetry", now)
            self.save(lastRun=now.strftime("%Y-%m-%d %H:%M"))
            print(f"{self.name}: nightly sync")


class TidalService(Service):
    """settings.json "tidal": {"clientId", "access"/"refresh" (DPAPI), "expires", "user", ...}.
    Sign-in is Tidal's own page (OAuth with PKCE), which sends the browser back to /tidal/callback.

    Anyone the owner allows ("tidal.sync", 2026-11-15) has their own: their own Tidal account,
    signed in through the owner's Tidal app (its client ID: one app, everyone's sign-ins), their
    own Plex playlists and their own copies. Kept in tidal-people.json, as YouTube Music's are in
    ytm-people.json."""
    key, name, setting, state_file, people = "tidal", "Tidal", "tidal", "tidal.json", True
    NAME_MAX = 250
    people_store = "tidal_people"
    images = r"https://resources\.tidal\.com/(?:images|videos)/[A-Za-z0-9/_-]+\.(?:jpg|png)"
    link_help = "Paste a Tidal track link (tidal.com/track/...) or its number"
    # sign-ins going on, everyone's: state -> (verifier, redirect, started, uid, bind). One place, so
    # Tidal's return (/tidal/callback, which carries only the state) finds whose it is
    PENDING = {}
    # Sign-ins that came back to a browser without the one that started it's bind cookie (the
    # phone or Windows app opens them in the browser), or someone else's (2026-11-15 audit: anyone
    # with the grant could start one and send its link to someone else, whose account would then
    # be theirs): signed in, nothing kept until whoever's browser it is presses Finish on a page
    # that says who started it. confirm token -> (uid, tokens, user, at)
    PARKED = {}

    def __init__(self, uid=None):
        super().__init__(uid)
        self.pending = TidalService.PENDING

    def cfg(self):
        """Theirs, with the owner's Tidal app (client ID) that everyone signs in through."""
        c = super().cfg()
        if self.uid is None:
            return c
        return {**c, "clientId": (app.auth.settings.get(self.setting) or {}).get("clientId") or ""}

    def save(self, **changes):
        if self.uid is not None:
            changes.pop("clientId", None)       # (the owner's, never kept as anyone else's)
        super().save(**changes)

    def signed_in(self):
        return bool(self.cfg().get("refresh"))

    def connect(self):
        c = self.cfg()
        if not c.get("clientId") or not c.get("refresh"):
            raise tidal.TidalError("Sign in with Tidal first (Settings > Tidal Integration)", 401)
        tokens = {"access": dpapi.unprotect(c["access"]), "refresh": dpapi.unprotect(c["refresh"]), "expires": c.get("expires", 0)}

        def keep(t):
            self.save(access=dpapi.protect(t["access"]), refresh=dpapi.protect(t["refresh"]), expires=t["expires"])
        api = tidal.Tidal(c["clientId"], tokens, keep, (c.get("user") or {}).get("country") or "US")
        api.unanswered = self._unanswered()
        return api

    def song_id(self, raw):
        raw = raw.split("?")[0]
        m = re.fullmatch(r"(\d+)", raw) or re.search(r"/track/(\d+)", raw)  # a number, or a track link
        return m.group(1) if m else None

    def status_for(self, redirect):
        c = self.cfg()
        return {**self.status(), "clientId": c.get("clientId") or "", "user": c.get("user"),
                "redirect": redirect, "scopes": tidal.SCOPES}

    def start(self, redirect):
        return self.start_bound(redirect)[0]

    def start_bound(self, redirect):
        """The service's sign-in page, and the bind value for a cookie in this browser
        (app.py: ppe_<key>_bind) that shows /<key>/callback it's the browser that started it."""
        c = self.cfg()
        if not c.get("clientId"):
            raise app.ApiError(400, f"Paste your {self.name} app's client ID first" if self.uid is None
                               else f"The owner hasn't set up {self.name} in StormAmp yet")
        now = time.time()
        for k in [k for k, v in self.pending.items() if now - v[2] > 900]:
            self.pending.pop(k, None)
        verifier, challenge = tidal.pkce()
        state, bind = secrets.token_urlsafe(24), secrets.token_urlsafe(24)
        self.pending[state] = (verifier, redirect, now, self.uid, bind)
        return self._authorize_url(c["clientId"], redirect, challenge, state), bind

    @staticmethod
    def _authorize_url(cid, redirect, challenge, state):
        return tidal.authorize_url(cid, redirect, challenge, state)

    @staticmethod
    def _exchange(cid, code, redirect, verifier):
        return tidal.exchange(cid, code, redirect, verifier)

    def _client(self, tokens):
        """A client for these tokens, not kept anywhere (to ask whose they are)."""
        return tidal.Tidal(self.cfg()["clientId"], dict(tokens), lambda t: tokens.update(t), "US")

    def _refused(self, q):
        return f"{self.name}: {q.get('error_description', q['error'])[0]}"

    @classmethod
    def _for(cls, uid):
        return (app.tidal_for(uid) if uid else app.SERVICES["tidal"])

    @classmethod
    def finish_any(cls, q, bind=None):
        """The service sent a browser back after a sign-in (only the state and a code). Finished
        as whoever started it when this browser has its bind cookie; otherwise signed in but kept
        only once Finish is pressed (parked: {"confirm", "user", "starter"} for the page that asks).
        Returns None (done), what went wrong, or that."""
        p = cls.PENDING.get(q.get("state", [""])[0])
        uid = p[3] if p else None
        return cls._for(uid).finish(q, bind)

    def finish(self, q, bind=None):
        """See finish_any. The state proves which sign-in this is (it's never shown anywhere but
        the service's page); the bind cookie, that this browser started it."""
        pending = self.pending.pop(q.get("state", [""])[0], None)
        if not pending or time.time() - pending[2] > 900 or pending[3] != self.uid:
            return f"That {self.name} sign-in has expired: try again"
        if q.get("error"):
            return self._refused(q)
        verifier, redirect = pending[0], pending[1]
        try:
            t = self._exchange(self.cfg()["clientId"], q.get("code", [""])[0], redirect, verifier)
            if not bind or not secrets.compare_digest(str(bind), str(pending[4])):
                tokens = {"access": t["access"], "refresh": t["refresh"], "expires": t["expires"]}
                user = self._client(tokens).me()
                now = time.time()
                for k in [k for k, v in self.PARKED.items() if now - v[3] > 900]:
                    self.PARKED.pop(k, None)
                token = secrets.token_urlsafe(24)
                self.PARKED[token] = (self.uid, tokens, user, now)
                return {"confirm": token, "user": (user or {}).get("name") or "", "starter": app.user_info(self.uid or app.OWNER)["name"]}
            self._keep_signin(t, None)
        except tidal.TidalError as e:
            return self._failed(e)
        except (KeyError, TypeError, ValueError) as e:   # (an answer that isn't what it should be)
            return f"{self.name} sent back something unexpected ({type(e).__name__}): try again"
        return None

    def _keep_signin(self, t, user):
        self.save(access=dpapi.protect(t["access"]), refresh=dpapi.protect(t["refresh"]) if t["refresh"] else None, expires=t["expires"])
        self.save(user=user if user is not None else self.connect().me())
        print(f"{self.name}: {self.uid or 'the owner'} signed in", flush=True)

    def _failed(self, e):
        return str(e)

    @classmethod
    def confirm(cls, token, keep=True):
        """Finish (or not) a parked sign-in: from the page that asked, in the browser it came
        back to. None, or what went wrong."""
        p = cls.PARKED.pop(str(token or ""), None)
        if not p or time.time() - p[3] > 900:
            return "That sign-in has expired: try again"
        if not keep:
            return "Not signed in: nothing was kept"
        svc = cls._for(p[0])
        try:
            svc._keep_signin(p[1], p[2])
        except tidal.TidalError as e:
            return svc._failed(e)
        return None


class SpotifyService(TidalService):
    """settings.json "spotify": {"clientId", "access"/"refresh" (DPAPI), "expires", "user", ...}
    (2026-11-15). Like Tidal's: the owner's Spotify app (its client ID) that everyone signs in
    through, Spotify's own sign-in page (OAuth with PKCE), which sends the browser back to
    /spotify/callback, and anyone the owner allows ("spotify") with their own account, playlists
    and copies (spotify-people.json). Spotify only lets 5 people use an app like this, each added
    to it in its owner's developer dashboard, and only while its owner has Premium (spotify.py).

    So anyone else may use a Spotify app of their own instead (their "clientId", 2026-11-15: the
    owner may not have Premium, and only 5 fit in one app); without one, the owner's."""
    key, name, setting, state_file, people = "spotify", "Spotify", "spotify", "spotify.json", True
    NAME_MAX = 100
    people_store = "spotify_people"
    images = (r"https://(?:i\.scdn\.co/image/[0-9a-f]{16,64}|mosaic\.scdn\.co/\d{2,4}/[0-9a-f]{16,200}"
              r"|image-cdn-(?:ak|fa)\.spotifycdn\.com/image/[0-9a-f]{16,64})")
    link_help = "Paste a Spotify song link (open.spotify.com/track/...) or its id"
    PENDING = {}                # (Spotify's own: state -> (verifier, redirect, started, uid))

    def __init__(self, uid=None):
        super().__init__(uid)
        self.pending = SpotifyService.PENDING

    def cfg(self):
        """Theirs, with the Spotify app they sign in through: their own if they've set one up
        ("ownApp"), else the owner's."""
        if self.uid is None:
            return Service.cfg(self)
        c = Service.cfg(self)
        own = c.get("clientId") or ""
        return {**c, "clientId": own or (app.auth.settings.get(self.setting) or {}).get("clientId") or "",
                "ownApp": bool(own)}

    def own_client(self):
        """Their own Spotify app's client ID, or "" (the owner's is used)."""
        return (Service.cfg(self).get("clientId") or "") if self.uid is not None else ""

    def set_own_client(self, cid):
        """Someone else's own Spotify app ("" for the owner's again). Their sign-in went through the
        app they used before, so it's gone, and so are sign-ins of theirs still on the way."""
        assert self.uid is not None
        if (cid or "") == self.own_client():
            return False
        for store in (self.PENDING, self.PARKED):
            for k in [k for k, v in list(store.items()) if v[3 if store is self.PENDING else 0] == self.uid]:
                store.pop(k, None)
        Service.save(self, clientId=cid or None, access=None, refresh=None, user=None)
        return True

    def connect(self):
        c = self.cfg()
        if not c.get("clientId") or not c.get("refresh"):
            raise tidal.TidalError("Sign in with Spotify first (the Spotify page)", 401)
        tokens = {"access": dpapi.unprotect(c["access"]), "refresh": dpapi.unprotect(c["refresh"]), "expires": c.get("expires", 0)}

        def keep(t):
            self.save(access=dpapi.protect(t["access"]), refresh=dpapi.protect(t["refresh"]), expires=t["expires"])

        def reload():                           # (as saved now: another sync may have renewed them)
            n = self.cfg()
            return {"access": dpapi.unprotect(n["access"]), "refresh": dpapi.unprotect(n["refresh"]),
                    "expires": n.get("expires", 0)} if n.get("refresh") and n.get("access") else None
        api = spotify.Spotify(c["clientId"], tokens, keep, (c.get("user") or {}).get("country") or "US", reload)
        api.unanswered = self._unanswered()
        return api

    def song_id(self, raw):
        return spotify.song_id(raw)

    def status_for(self, redirect):
        out = {**super().status_for(redirect), "scopes": spotify.SCOPES}
        if self.uid is not None:                # (whose app: theirs, and whether the owner has one)
            out.update(ownApp=bool(self.own_client()), clientId=self.own_client(),
                       ownerApp=bool((app.auth.settings.get(self.setting) or {}).get("clientId")))
        return out

    PARKED = {}                 # (Spotify's own: see TidalService.PARKED)

    @staticmethod
    def _authorize_url(cid, redirect, challenge, state):
        return spotify.authorize_url(cid, redirect, challenge, state)

    @staticmethod
    def _exchange(cid, code, redirect, verifier):
        return spotify.exchange(cid, code, redirect, verifier)

    def _client(self, tokens):
        return spotify.Spotify(self.cfg()["clientId"], dict(tokens), lambda t: tokens.update(t), "US")

    def _refused(self, q):
        why = q["error"][0]
        return "Spotify: you didn't allow StormAmp in" if why == "access_denied" else f"Spotify: {why}"

    @classmethod
    def _for(cls, uid):
        return (app.spotify_for(uid) if uid else app.SERVICES["spotify"])

    def _failed(self, e):
        if e.status == 403:                     # (signed in, but not one of the app's users: nothing kept)
            self.save(access=None, refresh=None, user=None)
        return str(e)


GOOGLE_KEYS = ("clientId", "secret", "oauth", "user", "googleLapsed")


def forget_google():
    """Throws away what was kept of the old Google sign-in for YouTube Music (2026-11-17): the
    owner's Google Cloud client (its ID and secret) and everyone's Google tokens and account.
    None of it has been used since YouTube Music started refusing Google sign-ins from StormAmp
    (August 2025), and the client and tokens tie back to the owner's Google account. At each
    start; does nothing once it's gone."""
    own = app.auth.settings.get("ytmusic") or {}
    if any(k in own for k in GOOGLE_KEYS):
        with _svc_lock:
            app.auth.save_setting("ytmusic", {k: v for k, v in own.items() if k not in GOOGLE_KEYS})
        print("YouTube Music: forgot the old Google client and sign-in (not used since August 2025)", flush=True)
    people = app.ytm_people
    for uid in (people.uids() if people else []):
        if any(k in people.record(uid) for k in GOOGLE_KEYS):
            people.save(uid, **{k: None for k in GOOGLE_KEYS})
            print(f"YouTube Music: forgot {uid}'s old Google sign-in", flush=True)


class YTMusicService(Service):
    """settings.json "ytmusic": {"session" (the sign-in window's YouTube cookies, DPAPI),
    "sessionUser", "sessionBrowser" (the browser the sign-in window was, a kind in
    ytmusic.BROWSERS: its profile is renewed from; none is Edge, from before there was a
    choice), "sessionLapsed" ({"at", "error"} while YouTube Music refuses that sign-in,
    else None), ...}. No Google sign-in or Google Cloud client: YouTube Music has refused those
    from StormAmp since August 2025, and what was kept of them is thrown away (forget_google)."""
    key, name, setting, state_file, people = "ytm", "YouTube Music", "ytmusic", "ytmusic.json", True
    NAME_MAX = 150
    # (any path and query: playlists' covers are like i9.ytimg.com/s_p/<id>/mqdefault.jpg?sqp=...&rs=...)
    images = r"https://(?:lh\d\.googleusercontent\.com|yt\d\.ggpht\.com|yt\d\.googleusercontent\.com|i\d*\.ytimg\.com)/[^\s#]+"
    link_help = "Paste a YouTube Music song link (music.youtube.com/watch?v=...) or its id"

    def __init__(self, uid=None):
        super().__init__(uid)
        self.window = None          # the sign-in window: {"state": "open"|"error", "error"}
        self.upload_job = None      # {"running", "total", "done", "title", "step", "found", "waiting", "errors"}
        self._upload_lock = threading.Lock()
        self._upload_queue = collections.deque()   # songs still to send (more are added while it runs)
        self._upload_keys = set()                  # every song sent or to send in this run
        self._api, self._api_key = None, None
        self._renew_lock, self._renew_tried = threading.Lock(), 0
        self._checked, self.checking = 0, False
        self._want_renew, self._check_lock = False, threading.Lock()   # (Renew now, asked for while a check is going)
        self.renewed = None     # the last renewal asked for on the page: {"at", "ok", "error"}
        self.renew_error = None # why the last renewal failed
        # songs the app on their own computer couldn't upload: ratingKey -> {"at", "error"},
        # kept for a week so the page can say what happened (client_failed)
        self.client_errors = {}
        # the run of uploads the app on their own computer is doing (or last did), as it reports
        # it (client_progress): the same shape as upload_job, for Activity
        self.client_job = None

    # The browser session goes stale (Google renews its cookies as they're used, and the kept
    # copy isn't; left alone, it lapsed 2 to 4 hours after a renewal): renewed from the
    # sign-in window's profile every RENEW_EVERY, used or not (keep_alive), and when YouTube
    # Music treats StormAmp as signed out (at most every RENEW_GAP; after a renewal that
    # failed, the keep-alive waits RENEW_RETRY).
    RENEW_EVERY, RENEW_GAP, RENEW_RETRY = 3600, 600, 1800
    # and before a sync, if it's older than this (a sync makes many calls, and a lapsed
    # sign-in partway through one leaves the playlist half done)
    RENEW_SYNC = 3600

    def keep_alive(self):
        """Every minute (services_nightly): renew the browser session once it's RENEW_EVERY
        old, whether or not YouTube Music is being used, so it doesn't lapse unseen. Not
        during a sync or uploads, nor with the sign-in window open."""
        c = self.cfg()
        if not c.get("session") or ytmusic.available() or self.syncing or self.backup.running or self.checking \
                or (self.window and self.window.get("state") == "open") or self._renew_lock.locked():
            return
        now = time.time()
        if now - (c.get("sessionAt") or 0) < self.RENEW_EVERY or now - self._renew_tried < self.RENEW_RETRY:
            return
        threading.Thread(target=self.renew_session, args=("keep-alive",), daemon=True).start()

    def before_sync(self):
        if self.cfg().get("session") and time.time() - (self.cfg().get("sessionAt") or 0) > self.RENEW_SYNC:
            self.preparing = {"title": "", "index": 0, "count": 1, "step": "Renewing the YouTube Music sign-in",
                              "done": 0, "total": 0}
            try:
                self.renew_session("before a sync")
            except Exception as e:      # (the sync still goes, on the sign-in there is)
                print(f"YouTube Music: couldn't renew the sign-in (before a sync): {type(e).__name__}: {e}")
        try:
            self.check_uploads()
        except Exception:               # noqa: BLE001 (never in the sync's way)
            traceback.print_exc()

    READD_GAP = 86400           # s before a greyed-out entry is taken off and put back again

    READD_TRIES = 3             # times one entry is taken off and put back before it's left greyed (until it plays again)

    def after_put(self, td, tp, title, off=None):
        """(18 Dec 2026: uploads that are there and play from Library › Uploads showed greyed out in a synced playlist.)
        After a playlist's copy is synced, YouTube Music's own view of it is read: its privacy, and the entries it
        marks as won't play. Those are said in the log, and each is taken off and put back once a day - the fix
        reported for YouTube Music greying out playlist songs (uploads among them). Put back at the end: the next
        sync puts them in their places again. Read again after, and what's still greyed is said.
        Returns the ids still greyed: the sync counts them as won't play here, so the playlist's page marks them and
        Upload Missing offers your own file of each (the first real look: 21 of YouTube Music's own Loot Goblin songs
        greyed, every upload playing).
        (audit 18 Dec: when each was tried, and how often, is kept in the service's saved state - backup.state
        "readded" - not in memory, where a restart forgot it and tried again; after READD_TRIES tries one is left
        greyed until it has played again; and `off` (a list, if given) is filled with the ids that didn't go back in
        - the add failed, or the service wouldn't take them - so the sync doesn't keep them as on the copy.)"""
        if not hasattr(td, "greyed"):
            return []
        g = td.greyed(tp)
        bad = g["entries"]
        b, key = self.backup, str(tp)
        with b._lock:
            kept = b.state.get("readded") or {}
            mine = kept.get(key) or {}
            # (one that isn't greyed any more starts afresh if it ever is again)
            tried = {i: r for i, r in mine.items() if i in {x["id"] for x in bad} and isinstance(r, dict)}
            forget = tried != mine
            if forget:
                b.state["readded"] = {**{k: v for k, v in kept.items() if k != key}, **({key: tried} if tried else {})}
        if not bad:
            if forget:
                b.save()
            return []
        now = time.time()
        # (only their own uploads: one of YouTube Music's own songs it won't play may not go back in at all, and would
        # then be gone from the playlist instead of greyed in it)
        ups = {m.get("id") for m in list(self.backup.state["matches"].values()) if (m.get("pick") or {}).get("uploaded")}
        again = [x for x in bad if x.get("itemId") and x["id"] in ups
                 and now - ((tried.get(x["id"]) or {}).get("at") or 0) > self.READD_GAP
                 and ((tried.get(x["id"]) or {}).get("n") or 0) < self.READD_TRIES]
        print(f"YouTube Music ({self.uid or 'the owner'}): “{title}” ({g.get('privacy') or 'privacy not said'}, {g['count']} songs): "
              f"YouTube Music marks {len(bad)} as won't play: {tidal.names([{'name': x['name']} for x in bad], 10)}"
              + (f"; taking {len(again)} of your uploads off and putting them back" if again
                 else f"; left (none of your uploads to put back, or put back within the last day, or {self.READD_TRIES} times already)"),
              flush=True)
        if not again:
            if forget:
                b.save()
            return [x["id"] for x in bad]
        with b._lock:
            for x in again:
                tried[x["id"]] = {"at": now, "n": ((tried.get(x["id"]) or {}).get("n") or 0) + 1}
            b.state["readded"] = {**{k: v for k, v in (b.state.get("readded") or {}).items() if k != key}, key: tried}
        b.save()                    # (kept before anything is taken off: a restart partway doesn't try again at once)
        ids = list(dict.fromkeys(x["id"] for x in again))
        try:
            td.remove(tp, again)
        except Exception:       # noqa: BLE001 (taken off in parts: some may be off already, so none is kept as on)
            if off is not None:
                off.extend(ids)
            raise
        try:
            left = list(td.add(tp, ids) or [])
        except Exception as e:  # noqa: BLE001 (said; they're off the copy until the next sync puts them in again)
            print(f"YouTube Music ({self.uid or 'the owner'}): “{title}”: taken off, but putting them back failed "
                  f"({type(e).__name__}: {e}): the next sync puts them in again", flush=True)
            left = ids
        if off is not None:
            off.extend(left)
        still = td.greyed(tp)["entries"]
        print(f"YouTube Music ({self.uid or 'the owner'}): “{title}”: put back {len(again) - len(left)}"
              + (f", {len(left)} wouldn't go back in: {', '.join(left[:10])}" if left else "")
              + (f"; still marked won't play: {len(still)} ({tidal.names([{'name': x['name']} for x in still], 10)})" if still
                 else "; none marked won't play now"), flush=True)
        return [x["id"] for x in still]

    UPLOADS_EVERY = 600         # s between two checks of the uploads songs point at
    _uploads_checked = 0

    def check_uploads(self, force=False):
        """(18 Dec 2026, the owner's "can it not check what is uploaded?": uploads picked in November showed greyed out in
        a synced playlist while the same songs played from Library › Uploads.) Each song set to one of their uploads is
        checked against the uploads list as it is now: one whose upload isn't in it any more (uploaded again since, say,
        which gives it a new id) is set to the upload that is - the same title, artist and length, as an upload just sent
        is found - so the sync puts that one in the playlists. None found: left as it is, and said. An uploads list that
        won't read, or reads as empty, changes nothing. Returns (checked, swapped, not found)."""
        b = self.backup
        picks = [(rk, m) for rk, m in list(b.state["matches"].items())
                 if m.get("status") == "manual" and m.get("id") and (m.get("pick") or {}).get("uploaded")]
        if not picks or (not force and time.time() - self._uploads_checked < self.UPLOADS_EVERY):
            return None
        self._uploads_checked = time.time()
        try:
            api = self.connect()
            mine = api.uploaded_songs()
        except Exception as e:  # noqa: BLE001 (not signed in for uploads, or not read: nothing changed)
            print(f"YouTube Music: the uploads list couldn't be read to check the songs set to them "
                  f"({type(e).__name__}: {e}): left as they are", flush=True)
            return None
        if not mine:
            return None
        if getattr(api, "uploads_short", False):
            # (audit 18 Dec: only the newest uploads could be read - ytmusic's `limit` ways - so an older one that
            # isn't among them isn't gone: nothing changed, as for a list that won't read)
            print(f"YouTube Music: only the newest {len(mine)} uploads could be read, so the songs set to uploads "
                  f"weren't checked: left as they are", flush=True)
            return None
        ids = {c["ratingKey"] for c in mine}
        by_id = {c["ratingKey"]: c for c in mine}
        swapped, lost = [], []
        for rk, m in picks:
            if m["id"] in ids:
                continue
            px = m.get("plex") or {}
            t = {"ratingKey": rk, "title": px.get("title") or m["pick"].get("title") or "",
                 "artist": px.get("artist") or m["pick"].get("artist") or "", "album": px.get("album") or "",
                 "duration": px.get("duration") or 0}
            hit = sent_upload(t, None, mine)
            # (audit 18 Dec: sent_upload also takes the one upload with that title and length whoever it's by, fair
            # for a file sent a minute ago, not here: "Intro" by one band was set to another artist's "Intro". The
            # artist has to agree too: Plex's, or the one the old upload was shown by - the file's own tags, which
            # an upload made again still has - or the usual artist-and-title match)
            if hit and hit["id"] != m["id"]:
                names = {norm(a) for a in (px.get("artist"), m["pick"].get("artist")) if a and norm(a)}
                if norm(hit.get("artist") or "") not in names and \
                        tidal.choose(t, [by_id[hit["id"]]] if hit["id"] in by_id else [])["status"] != "auto":
                    hit = None
            if hit and hit["id"] != m["id"]:
                with b._lock:
                    # (audit 18 Dec: what it pointed at before is kept, as tidal.Backup.choose does, so the hold
                    # sees a swap - its_swaps - and not a song taken off the copy)
                    m["was"] = [x for x in m.get("was") or [] if x != m["id"]][-4:] + [m["id"]]
                    m.update(id=hit["id"], pick=hit, at=time.time())
                swapped.append(t["title"])
            else:
                lost.append(t["title"])
        if swapped:
            b.save()
        print(f"YouTube Music ({self.uid or 'the owner'}): checked {len(picks)} song(s) set to uploads against "
              f"{len(mine)} upload(s): {len(picks) - len(swapped) - len(lost)} still there"
              + (f", {len(swapped)} set to their upload as it is now: {tidal.names([{'name': n} for n in swapped], 10)}" if swapped else "")
              + (f", {len(lost)} whose upload isn't there any more (left as they are): {tidal.names([{'name': n} for n in lost], 10)}" if lost else ""),
              flush=True)
        return len(picks), swapped, lost

    def renew_session(self, why):
        """Renew the web session: its headers, or None.

        Asking YouTube Music for its page hands back the cookies Google rotates, which is the
        whole of what a browser sitting on the page renews (tools/dev/ytm_renew_diff.py). That
        works for anybody, wherever they signed in, with no browser on this PC. If the session
        has gone past renewing, the owner's sign-in window can still rescue it from its own
        profile, which is signed in in its own right - so that stays, for the owner."""
        with self._renew_lock:
            c = self.cfg()
            self.renew_error = None
            if not c.get("session") or time.time() - self._renew_tried < self.RENEW_GAP:
                self.renew_error = "There's no sign-in to renew" if not c.get("session") else "It was tried a moment ago"
                return None
            self._renew_tried = time.time()
            old = dpapi.unprotect(c["session"])
            cookie = None
            try:
                cookie = ytmusic.renew_fetch(old)
            except tidal.TidalError as e:
                self.renew_error = str(e)
                print(f"YouTube Music: couldn't ask for the page to renew the sign-in ({why}): {e}")
            if cookie:
                try:
                    who = ytmusic.YTMusic(session=ytmusic.session_headers(cookie)).session_me()
                except (tidal.TidalError, OSError):
                    cookie = None               # (renewed cookies that still aren't signed in: rescue below)
            # (Linux with no browser installed, the Docker image: there's no sign-in window to rescue the owner's)
            alone = self.uid is None and os.name != "nt" and ytmusic.pick_browser()[0] is None
            if not cookie and (self.uid is not None or alone):
                self.renew_error = ("YouTube Music treats the sign-in as lapsed: copy a new one from your browser" if alone else "YouTube Music treats the sign-in as lapsed: sign in to YouTube Music again "
                                    "in the StormAmp app")
                print(f"YouTube Music: the sign-in has lapsed ({why})")
                self.save(sessionLapsed=time.time())
                return None
            if cookie:
                self.save(session=dpapi.protect(cookie), sessionUser=who, sessionAt=time.time(), sessionLapsed=None)
                self.cache["at"] = 0
                print(f"YouTube Music: renewed the sign-in ({why}; from the page)")
                return ytmusic.session_headers(cookie)
            # the owner only: their sign-in window's profile is signed in in its own right
            try:
                win = ytmusic.BrowserSignIn(os.path.join(app.DATA, "cache"), c.get("sessionBrowser") or "edge")
                cookie = win.renew()
                if not cookie:
                    self.renew_error = (f"{win.name} isn't on the StormAmp PC any more: sign in again (the sign-in window uses another browser)"
                                        if not win.edge else "The sign-in window is open on the StormAmp PC: close it, then try again")
                    print(f"YouTube Music: couldn't renew the sign-in ({why}): the sign-in window is open")
                    return None
                who = ytmusic.YTMusic(session=ytmusic.session_headers(cookie)).session_me()
            except (tidal.TidalError, OSError) as e:
                self.renew_error = (f"YouTube Music still treats it as signed out ({e}): sign in again in the sign-in window on the StormAmp PC"
                                    if getattr(e, "status", None) in (401, 403) else str(e))
                print(f"YouTube Music: couldn't renew the sign-in ({why}): {e}")
                return None
            self.save(session=dpapi.protect(cookie), sessionUser=who, sessionAt=time.time(), sessionLapsed=None)
            self.cache["at"] = 0
            print(f"YouTube Music: renewed the sign-in ({why}; {'new cookies' if cookie != old else 'cookies unchanged'})")
            return ytmusic.session_headers(cookie)

    def take_session(self, cookie, authuser=None, pageid=None):
        """A web session signed in in a StormAmp app: checked, then kept (uploads need one).
        The cookies themselves are never printed, logged or sent back.
        authuser, pageid: which of the browser's accounts it's for, from the request it was copied
        out of. Not known (only a cookie line): the first that's signed in."""
        if self.own_pc():
            # they chose to upload from their own computer, so this server holds no sign-in for
            # them. Taking one here would quietly undo that choice
            raise app.ApiError(409, "You chose to upload from your own computer, so StormAmp keeps no "
                                    "YouTube Music sign-in for you. Change that under Uploads first.")
        cookie = (cookie or "").strip()
        if len(cookie) < 20 or "=" not in cookie:
            raise app.ApiError(400, "That isn't a YouTube Music sign-in")
        if (why := ytmusic.available()):
            raise tidal.TidalError(why, 400)
        cookie = ytmusic.only_needed(cookie)        # (nothing of their browsing is kept, only the sign-in)
        missing = [n for n in ("SAPISID", "__Secure-3PAPISID") if n not in ytmusic.cookies_of(cookie)]
        if missing:
            raise app.ApiError(400, "That sign-in is missing what YouTube Music needs "
                                    f"({', '.join(missing)}): sign in to YouTube Music again in the app")
        known = re.fullmatch(r"\d{1,2}", str(authuser)) is not None
        plain, who = cookie, None
        try:
            for n in ([authuser] if known else range(4)):
                cookie = ytmusic.for_account(plain, n, pageid if known else None)
                try:
                    who = ytmusic.YTMusic(session=ytmusic.session_headers(cookie)).session_me()
                    break
                except tidal.TidalError as e:
                    if e.status != 401:
                        raise
                    if not known and n < 3:
                        continue
                    # (names only, never values: what a refusal can be worked out from)
                    names = ytmusic.cookies_of(plain)
                    gone = [x for x in ("SID", "HSID", "SSID", "LOGIN_INFO", "__Secure-3PSID", "__Secure-3PSIDTS") if x not in names]
                    print(f"YouTube Music: a handed-over sign-in was treated as signed out (account {authuser if known else 'not given'}"
                          f"{', a channel' if known and pageid else ''}; not in it: {', '.join(gone) or 'nothing'})", flush=True)
                    raise app.ApiError(400, "YouTube Music treated that sign-in as signed out. In the browser, reload "
                                            "music.youtube.com, check your picture is at the top right, then copy a new "
                                            f"browse? row.{' (Not in what was copied: ' + ', '.join(gone) + '.)' if gone else ''}") from None
        except tidal.TidalError as e:
            raise app.ApiError(400, f"YouTube Music didn't take that sign-in: {e}") from None
        except app.ApiError:
            raise
        except Exception as e:       # (ytmusicapi has its own complaints about a cookie)
            raise app.ApiError(400, f"YouTube Music didn't take that sign-in ({type(e).__name__})") from None
        if not who:
            raise app.ApiError(400, "That sign-in isn't signed in to YouTube Music")
        self.save(session=dpapi.protect(cookie), sessionUser=who, sessionAt=time.time(),
                  sessionLapsed=None, sessionBrowser=None)
        self.cache["at"] = 0
        self._api_key = None
        print(f"YouTube Music: a sign-in for uploads arrived from an app ({self.uid or 'the owner'})")
        return self.status_for()

    def signed_in(self):
        c = self.cfg()
        if self.own_pc():
            # their session is on their own computer, and syncing goes through the StormAmp app
            # there (ytmrelay): signed in, for anything this server does, while that's open. (A
            # Google sign-in doesn't count: YouTube Music has refused those since August 2025.)
            return ytmusic.available() is None and self.relay().online()
        # (only a YouTube session: YouTube Music has refused a Google sign-in from StormAmp
        # since August 2025, so one kept from before counts for nothing)
        return ytmusic.available() is None and bool(c.get("session"))

    def relay(self):
        """The app on their computer, which their YouTube Music calls go through (ytmrelay)."""
        return ytmrelay.relay_for(self.uid)

    def connect(self):
        if (why := ytmusic.available()):
            raise tidal.TidalError(why, 400)
        c = self.cfg()
        if self.own_pc():
            # nothing of their sign-in is here: every call goes through the app on their computer
            r = self.relay()
            if not r.online():
                raise tidal.TidalError("The StormAmp app on your computer isn't open, and syncing goes through it. "
                                       "Open it (signed in to YouTube Music), then sync again.", 503)
            if self._api_key != ("relay", id(r)):
                self._api, self._api_key = ytmusic.YTMusic(relay=r, on_auth=self._auth_seen), ("relay", id(r))
                self._api.unanswered = self._unanswered()
            return self._api
        if not c.get("session"):
            raise tidal.TidalError("Choose where your YouTube sign-in is kept, and sign in there (YouTube Music page)", 401)
        key = c.get("session")
        if key != self._api_key:    # one client while the sign-in stays the same
            # the YouTube session only: a Google sign-in is never used (YouTube Music refuses
            # one from StormAmp, HTTP 400, since August 2025)
            session = ytmusic.session_headers(dpapi.unprotect(c["session"]))
            self._api, self._api_key = ytmusic.YTMusic(session, renew=lambda: self.renew_session("signed out"),
                                                       on_auth=self._auth_seen), key
            self._api.unanswered = self._unanswered()
        if c.get("session") and time.time() - (c.get("sessionAt") or 0) > self.RENEW_EVERY \
                and time.time() - self._renew_tried > self.RENEW_GAP and not self._renew_lock.locked() \
                and not (self.syncing or self.backup.running):
            threading.Thread(target=self.renew_session, args=("due",), daemon=True).start()   # (in the background)
        return self._api

    # Whether YouTube Music takes each sign-in, as last seen (kept, so the page says so
    # whatever was last asked): a sign-in it has refused shows as signed out, with why,
    # until a call with it works again (a renewal, or signing in again).
    def _auth_seen(self, kind, err, name=None):
        key, what = "sessionLapsed", "sign-in window's session"
        was = self.cfg().get(key)
        if err is None and was and kind == "session" and name not in (None, "get_account_info"):
            return      # (a lapsing session still answers some calls: only its account menu, a renewal or signing in again says it's back)
        if err is None:
            if was:
                self.save(**{key: None})
                print(f"YouTube Music: the {what} works again")
        elif not was:
            detail = re.sub(r"\s+", " ", str(err))[:160]
            self.save(**{key: {"at": time.time(), "error": detail}})
            print(f"YouTube Music: YouTube Music refused the {what}: {detail}")

    def browsers(self, c):
        """For the page: the browser a sign-in window would be ("window", and "why" when it
        isn't the default one), and the one the kept sign-in is renewed with ("session")."""
        try:
            kind, why = ytmusic.pick_browser()
        except Exception as e:          # (never in the way of the page)
            kind, why = None, f"Couldn't tell which browser to use: {e}"
        has = c.get("sessionBrowser") or ("edge" if c.get("session") else None)
        name = lambda k: ytmusic.BROWSERS[k]["name"] if k in ytmusic.BROWSERS else None
        return {"window": name(kind), "why": why, "session": name(has) if c.get("session") else None,
                "moved": bool(c.get("session")) and kind is not None and has != kind}

    CHECK_EVERY = 600       # s: the page checks the sign-ins (in the background) at most this often

    def check(self, force=False, renew=False):
        """In the background: renew the browser session if it has lapsed (or `renew`: asked
        for on the page), then try each sign-in on its own, so the YouTube Music page shows
        what's so. False if it couldn't start (one going already, or a sync)."""
        c = self.cfg()
        if ytmusic.available() or self.syncing or self.backup.running:
            return False
        if self.own_pc():
            if not self.relay().online():   # (their sign-in is in the app on their computer, and that's closed)
                return False
        elif not c.get("session"):
            return False
        with self._check_lock:
            if self.checking:               # (one going: a renewal asked for now is done once it's through)
                if renew:
                    self._want_renew, self.renewed = True, None
                return renew
            if not force and time.time() - self._checked < self.CHECK_EVERY:
                return False
            self._checked, self.checking, self._want_renew = time.time(), True, renew
            if renew:
                self.renewed = None

        def run():
            asked = False
            try:
                while True:
                    asked, self._want_renew = self._want_renew, False
                    if asked or self.cfg().get("sessionLapsed"):
                        self._renew_tried = 0           # (now, whenever it was last tried)
                        ok = self.renew_session("asked for" if asked else "checking") is not None
                        if asked:
                            self.renewed = {"at": time.time(), "ok": ok, "error": None if ok else self.renew_error}
                    self.connect().check()
                    with self._check_lock:
                        if not self._want_renew:
                            self.checking = False
                            return
            except Exception as e:
                print(f"YouTube Music: checking the sign-ins failed: {type(e).__name__}: {e}")
                if (asked or self._want_renew) and not self.renewed:
                    self.renewed = {"at": time.time(), "ok": False, "error": f"{type(e).__name__}: {e}"}
            finally:
                with self._check_lock:
                    self.checking, self._want_renew = False, False
        threading.Thread(target=run, daemon=True).start()
        return True

    def song_id(self, raw):
        m = (re.search(r"[?&]v=([A-Za-z0-9_-]{11})", raw) or re.search(r"youtu\.be/([A-Za-z0-9_-]{11})", raw)
             or re.fullmatch(r"([A-Za-z0-9_-]{11})", raw))
        return m.group(1) if m else None

    def status_for(self, redirect=None):
        c = self.cfg()
        self.check()
        lapsed = lambda k: {"at": time.strftime("%Y-%m-%d %H:%M", time.localtime(c[k]["at"])), "error": c[k].get("error")} if c.get(k) else None
        return {**self.status(), "missing": ytmusic.available(), "plainHttp": app.ytm_plain_http(),
                # (no browser or no screen for one, as in Docker: the sign-in window can't open there)
                "noWindow": os.name != "nt" and (ytmusic.pick_browser()[0] is None or
                                                 not (os.environ.get("DISPLAY") or os.environ.get("WAYLAND_DISPLAY"))),
                # ("uploads" is what the page's upload buttons hang off, so it also goes false
                #  the moment the owner takes someone's permission away, session or no session:
                #  a button that only answers 403 is worse than no button)
                "uploads": bool(c.get("session")) and self.may_upload(), "sessionUser": c.get("sessionUser"),
                "session": bool(c.get("session")), "mayUpload": self.may_upload(),
                "browser": self.browsers(c),
                "sessionLapsed": lapsed("sessionLapsed") if c.get("session") else None, "checking": self.checking,
                "renewing": self._renew_lock.locked() or (self.checking and self._want_renew),
                "renewed": self.renewed,
                "window": self.window, "upload": self.upload_job,
                # which way they do uploads, and what the app on their own computer last ran into
                "uploadWay": self.upload_way(),
                # the app on their computer, which syncing goes through when that's their way
                "relay": self.relay().state() if self.own_pc() else None,
                "pendingHere": len(self.client_pending()["songs"]) if self.own_pc() else None,
                "clientErrors": sorted(({"ratingKey": rk, **v} for rk, v in self.client_errors.items()),
                                       key=lambda e: -e["at"])[:20] if self.own_pc() else []}

    def window_start(self):
        """Open the sign-in window on this PC; keep its session once the owner has signed in
        and closed it."""
        if (why := ytmusic.available()):
            raise app.ApiError(400, why)
        if self.window and self.window["state"] == "open":
            raise app.ApiError(409, "The sign-in window is already open on the StormAmp PC")
        w = self.window = {"state": "open", "error": None}
        win = ytmusic.BrowserSignIn(os.path.join(app.DATA, "cache"))      # (the default browser, if it can be)
        w["browser"] = win.name
        try:
            win.open()
        except tidal.TidalError as e:
            self.window = None
            raise app.ApiError(e.status or 400, str(e))

        def wait():
            try:
                until = time.time() + 1800
                while time.time() < until:
                    time.sleep(2)
                    cookie = win.cookie()
                    if cookie:
                        who = ytmusic.YTMusic(session=ytmusic.session_headers(cookie)).session_me()
                        self.save(session=dpapi.protect(cookie), sessionUser=who, sessionAt=time.time(), sessionLapsed=None,
                                  sessionBrowser=win.kind)
                        self.cache["at"] = 0
                        self.window = None
                        return
                raise tidal.TidalError("The sign-in window was open for 30 minutes, so it was closed: try again, and close it once you've signed in")
            except (tidal.TidalError, OSError) as e:
                w.update(state="error", error=str(e))
            finally:
                win.close()
        threading.Thread(target=wait, daemon=True).start()

    # ---- which way uploads work for this person
    # Google only takes uploads from a signed-in YouTube web session, and a server that uploads
    # for you has to hold that sign-in while it does. So each person chooses, and the choice is
    # kept as "uploadWay":
    #   "none"    they don't upload. Nothing is kept, nothing runs
    #   "server"  they hand a session over (POST /api/ytm/session): StormAmp uploads for them,
    #             nightly and all, and holds their sign-in while it does
    #   "pc"      a StormAmp app on their own computer uploads (ytmclient/): the sign-in never
    #             reaches this server, and this server neither keeps one nor uploads for them
    # A record from before the choice existed has no uploadWay: a session kept means they chose
    # "server" back when that was the only way, and nothing kept means they hadn't chosen.
    WAYS = ("none", "server", "pc")

    def upload_way(self):
        """Which way this person does uploads ("" if they haven't chosen)."""
        c = self.cfg()
        return c.get("uploadWay") or ("server" if c.get("session") else "")

    def set_way(self, way):
        """Record the choice. Anything but "server" forgets whatever sign-in this server holds
        for them: it has no business keeping one it isn't allowed to use."""
        if way not in self.WAYS:
            raise app.ApiError(400, "That isn't one of the ways uploads can work")
        changes = {"uploadWay": way}
        if way != "server":
            changes.update(session=None, sessionUser=None, sessionLapsed=None, sessionBrowser=None)
            self.window = None
            self._api_key = None
            self.cache["at"] = 0
        self.save(**changes)
        said = {"none": "off", "server": "done by StormAmp", "pc": "done on their own computer"}[way]
        print(f"YouTube Music: uploads for {self.uid or 'the owner'} are now {said}", flush=True)
        return self.status_for()

    def may_upload(self):
        """Is this person allowed to upload at all? The owner always; anyone else while the
        owner lets them (the "ytm.upload" grant, which can be taken away again)."""
        return self.uid is None or app.may(self.uid, "ytm.upload")

    def own_pc(self):
        """Do they upload from their own computer? Then this server must not keep a sign-in for
        them, and must not upload on their behalf."""
        return self.upload_way() == "pc"

    def delete_synced(self, pid):
        # (the app on their own computer won't delete a playlist, by design: ytmclient/Relay.cs)
        if self.own_pc():
            raise app.ApiError(409, "Your YouTube Music syncs through the app on your computer, which never deletes a "
                                    "playlist: delete it on YouTube Music yourself")
        return super().delete_synced(pid)

    # ---- uploads done on their own computer (the app there does them: ytmclient/)
    CLIENT_MOST = 500          # how many songs are handed over at once (a first sync can be huge)

    def client_pending(self):
        """What the app on their computer should upload: the songs in the playlists they're
        copying that YouTube Music hasn't got, or has but won't play here - which is what the
        page's Upload Missing offers. Read from what StormAmp already knows, so it needs neither
        Plex nor YouTube Music, and nothing of their sign-in."""
        ms, pls = self.backup.state["matches"], self.backup.state["playlists"]
        going, lib = self.uploading(), app.library()
        songs, seen = [], set()
        for pid in self.cfg().get("playlists") or []:
            res = pls.get(pid) or {}
            unavailable = set(res.get("unavailable") or [])
            for rk in res.get("rks") or []:
                if rk in seen or rk in going or len(songs) >= self.CLIENT_MOST:
                    continue
                m = ms.get(rk)
                if not m:
                    continue
                if m["status"] == "none":
                    pass                        # YouTube Music hasn't it
                elif m["status"] in ("auto", "manual") and m.get("id") in unavailable:
                    pass                        # it has it, but won't play it here
                else:
                    continue
                seen.add(rk)
                p, t = m.get("plex") or {}, lib.get(rk) if lib else None
                songs.append({"ratingKey": rk,
                              "title": (t or p).get("title") or "", "artist": (t or p).get("artist") or "",
                              "album": (t or p).get("album") or "", "duration": int((t or p).get("duration") or 0)})
        for rk in self.cfg().get("uploadWanted") or []:
            if rk in seen or rk in going or len(songs) >= self.CLIENT_MOST:
                continue
            m = ms.get(rk)
            if not m or (m.get("pick") or {}).get("uploaded") or any(
                    c.get("uploaded") and c["id"] == m.get("id") for c in m.get("cands") or []):
                continue                        # (using an upload already)
            seen.add(rk)
            p, t = m.get("plex") or {}, lib.get(rk) if lib else None
            songs.append({"ratingKey": rk,
                          "title": (t or p).get("title") or "", "artist": (t or p).get("artist") or "",
                          "album": (t or p).get("album") or "", "duration": int((t or p).get("duration") or 0)})
        return {"way": self.upload_way(), "songs": songs}

    def client_ask(self, rks):
        """Upload from somewhere other than their computer (a phone): the app on their computer
        is asked to upload these songs (ratingKeys), or every song waiting (None), and collects
        the request the next time it asks for work. A song YouTube Music has is added to what's
        waiting first, as Upload My Version does in the app."""
        if not self.own_pc():
            raise app.ApiError(409, "Your uploads aren't done On This Computer")
        r = self.relay()
        if not r.online():
            raise app.ApiError(409, "The StormAmp app on your computer isn't open, and the uploading is done "
                                    "there. Open it (signed in to YouTube Music), then try again.")
        if not r.takes_uploads:
            raise app.ApiError(409, "The StormAmp app on your computer is too old to upload when asked from "
                                    "here. Update it (Settings in the app), or upload from the app itself.")
        if rks is not None:
            rks = [str(x) for x in rks if str(x).isdigit()][:500]
            if not rks:
                raise app.ApiError(400, "No songs to upload")
            for rk in rks:
                self.client_want({"ratingKey": rk})
        r.ask_upload(rks)
        return {"ok": True}

    def client_want(self, body):
        """Upload My Version on one song, from their own computer: it's added to what the app
        there is asked to upload, even though YouTube Music has a version of it (kept until it's
        paired up)."""
        rk = str(body.get("ratingKey", ""))
        if not self.backup.state["matches"].get(rk):
            raise app.ApiError(404, "That song hasn't been looked up on YouTube Music yet")
        lib = app.library()
        if not (lib and lib.get(rk)):
            raise app.ApiError(404, "That song isn't in the library")
        wanted = [x for x in self.cfg().get("uploadWanted") or [] if x != rk][-199:]
        self.save(uploadWanted=wanted + [rk])
        return {"ok": True}

    def client_file(self, rk):
        """(path, temporary?, headers) of the file for one song, ready to upload: a format
        YouTube Music takes (converted if it has to be), under 300 MB, named safely. The very
        file this server would have sent itself. The headers carry its name and the file's own
        title and artist, which is what YouTube Music will show the upload by."""
        rk = str(rk)
        lib = app.library()
        t = lib.get(rk) if lib else None
        if not t:
            raise app.ApiError(404, "That song isn't in the library")
        if rk not in {s["ratingKey"] for s in self.client_pending()["songs"]}:
            # only the songs it was asked to upload: this isn't a way to read the music library
            raise app.ApiError(403, "That song isn't one of the ones waiting to be uploaded")
        path, temp = upload_file(t)
        tags = file_tags(path)
        return path, temp, {"X-Upload-Name": header_text(os.path.basename(path)),
                            "X-Upload-Title": header_text(tags.get("title") or ""),
                            "X-Upload-Artist": header_text(tags.get("artist") or "")}

    def client_done(self, body):
        """The app on their computer uploaded a song, and says which of their uploads could be
        it. StormAmp picks which one it actually is - the same matching it uses for its own
        uploads - and uses that for the playlist copy. {"paired": True} once it has; False means
        YouTube Music hasn't finished processing it, so the app should ask again in a while."""
        rk = str(body.get("ratingKey", ""))
        if not self.backup.state["matches"].get(rk):
            raise app.ApiError(404, "That song hasn't been looked up on YouTube Music yet")
        lib = app.library()
        t = lib.get(rk) if lib else None
        if not t:
            raise app.ApiError(404, "That song isn't in the library")
        sent = body.get("sent") or {}
        tags = {k: str(sent.get(k))[:300] for k in ("title", "artist") if sent.get(k)}
        mine = []
        for row in (body.get("uploads") or [])[:50]:
            vid = str((row or {}).get("id") or "")
            if not re.fullmatch(r"[A-Za-z0-9_-]{6,40}", vid):
                continue                        # (whatever came, only a YouTube id is used)
            artist = str(row.get("artist") or "")[:300]
            # the same shape as an upload read from YouTube Music here (ytmusic._song), because
            # the matching below is the very same code
            mine.append({"ratingKey": vid, "title": str(row.get("title") or "")[:300],
                         "artist": artist, "albumArtist": artist, "album": str(row.get("album") or "")[:300],
                         "albumType": None, "file": "",
                         "duration": max(0, min(int(row.get("duration") or 0), 24 * 3600 * 1000)),
                         "explicit": False, "uploaded": True})
        seen_log = []
        pick = sent_upload(t, None, mine, None, seen_log, tags) if mine else None
        who = self.uid or "the owner"
        if not pick:
            print(f"YouTube Music: {who} uploaded {t['title']} from their own computer; not paired up yet "
                  f"(uploads offered: {seen_log or 'none'})", flush=True)
            return {"paired": False}
        self.backup.choose(rk, pick["id"], pick)
        self.client_errors.pop(rk, None)
        if rk in (self.cfg().get("uploadWanted") or []):
            self.save(uploadWanted=[x for x in self.cfg().get("uploadWanted") or [] if x != rk])
        print(f"YouTube Music: {who} uploaded {t['title']} from their own computer, and it's been used "
              f"for the playlist copy", flush=True)
        return {"paired": True, "upload": pick}

    CLIENT_QUIET = 10 * 60     # a run the app stops reporting on for this long: taken as ended

    def client_progress(self, body):
        """How a run of uploads in the app on their computer is going, as it reports it: kept
        so Activity can show it like the server's own uploads. Nothing in it is acted on."""
        def n(k):
            try:
                return max(0, min(int(body.get(k) or 0), 100000))
            except (TypeError, ValueError):
                return 0
        now, running = time.time(), bool(body.get("running"))
        was = self.client_job or {}
        job = {"running": running, "total": n("total"), "done": n("done"), "found": n("found"),
               "waiting": n("waiting"), "step": str(body.get("step") or "")[:200],
               "title": str(body.get("title") or "")[:300],
               "errors": [str(e)[:300] for e in (body.get("errors") or [])[:100]],
               "reportedAt": now,
               "startedAt": was.get("startedAt") if was.get("running") else now}
        if not running:
            job["endedAt"] = now
        self.client_job = job
        return {"ok": True}

    def client_job_now(self):
        """client_job, with a run the app went quiet on (closed mid-run) shown as ended."""
        j = self.client_job
        if j and j["running"] and time.time() - j["reportedAt"] > self.CLIENT_QUIET:
            j = self.client_job = {**j, "running": False, "endedAt": j["reportedAt"],
                                   "step": "The app stopped reporting (closed?)"}
        return j

    def client_failed(self, body):
        """A song the app on their computer couldn't upload. Nothing about the song is changed -
        it stays as it was, to try again - but the reason is kept for a week so the page can say
        what happened instead of leaving it looking as though nothing did."""
        rk = str(body.get("ratingKey", ""))
        why = str(body.get("error") or "")[:300]
        if not self.backup.state["matches"].get(rk):
            raise app.ApiError(404, "That song hasn't been looked up on YouTube Music yet")
        now = time.time()
        self.client_errors[rk] = {"at": now, "error": why}
        for old in [k for k, v in self.client_errors.items() if now - v["at"] > 7 * 86400]:
            self.client_errors.pop(old, None)
        print(f"YouTube Music: {self.uid or 'the owner'} couldn't upload {rk} from their own computer: {why}", flush=True)
        return {"ok": True}

    # ---- uploads
    UPLOAD_WAIT = 20 * 60      # how long each upload is watched for, once sent
    UPLOAD_CHECK = 20          # seconds between looks for the ones being processed

    def upload(self, rks):
        """Upload these library songs (in the background), then, once YouTube Music has
        processed each, use the upload for it (as if the owner had picked it). While uploads
        are going, these are added to the end of them. Returns how many were added: songs
        already sent or waiting to be, in this run, aren't added twice."""
        way = self.upload_way()
        if way == "pc":
            # their sign-in is on their own computer and never comes here: this server couldn't
            # upload for them even if it wanted to, and mustn't pretend it's going to
            raise app.ApiError(409, "Your uploads happen in the StormAmp app on your own computer. "
                                    "Open it and press Upload Waiting Songs there.")
        if way == "none":
            raise app.ApiError(409, "You have YouTube Music uploads turned off. Choose a way to upload "
                                    "under Uploads first.")
        y = self.connect()
        if not y.session:
            raise app.ApiError(400, "Uploads need the sign-in window first (Sign in for uploads)")
        lib = app.library()
        tracks = [lib.get(rk) for rk in dict.fromkeys(str(x) for x in rks) if lib.get(rk)]
        if not tracks:
            raise app.ApiError(400, "No songs to upload")
        with self._upload_lock:
            job = self.upload_job
            if job and job["running"]:
                new = [t for t in tracks if t["ratingKey"] not in self._upload_keys]
                self._upload_keys.update(t["ratingKey"] for t in new)
                self._upload_queue.extend(new)
                job["total"] += len(new)
                job["states"] = {**job["states"], **{t["ratingKey"]: "queued" for t in new}}
                return len(new)
            # (states: each song's, until it's paired, fails or isn't watched for any more. A new
            # dict each change, so the status being sent meanwhile never sees one half-changed)
            job = self.upload_job = {"running": True, "total": len(tracks), "done": 0, "title": "", "step": "Uploading",
                                     "found": 0, "waiting": 0, "errors": [],
                                     "states": {t["ratingKey"]: "queued" for t in tracks}}
            self._upload_queue = collections.deque(tracks)
            self._upload_keys = {t["ratingKey"] for t in tracks}
        threading.Thread(target=self._upload_run, args=(y, job), daemon=True).start()
        return len(tracks)

    def _upload_run(self, y, job):
        UploadRun(self, y, job).run()


class UploadRun:
    """One run of YouTube Music uploads (YTMusicService.upload): each song in turn either used
    (it's uploaded already) or sent, then the sent ones watched for until YouTube Music has
    processed them (or for UPLOAD_WAIT). Split out of one long function on 2026-11-09."""

    def __init__(self, svc, y, job):
        self.svc, self.y, self.job = svc, y, job
        self.pending = []       # [(track, when it was sent)]: being processed by YouTube Music
        self.listing = {"at": 0, "songs": [], "fails": 0}
        self.searched = {}      # ratingKey -> when its upload was last searched for
        self.lengths = {}       # videoId -> length in ms (once YouTube Music says)
        self.sent_tags = {}     # ratingKey -> the sent file's own title and artist (YouTube Music shows those)

    def run(self):
        svc, job = self.svc, self.job
        try:
            while True:
                with svc._upload_lock:
                    t = svc._upload_queue.popleft() if svc._upload_queue else None
                    if t is None and not self.pending:
                        job.update(running=False, title="", endedAt=time.time(), states={})   # (songs added after this start a new run)
                        return
                if t is not None:                               # songs to send go first
                    self.send(t)
                    job["done"] += 1
                    continue
                self.watch()
        except Exception as e:
            job["errors"].append(str(e))
            if not (isinstance(e, tidal.TidalError) and e.status == 401):
                traceback.print_exc()
            else:
                print(f"YouTube Music: {e}", flush=True)
            with svc._upload_lock:
                job.update(running=False, endedAt=time.time(), states={})
        finally:
            svc.backup.save()

    def send(self, t):
        """One song: its upload used if it's there already (an earlier run, say: not a second
        copy), else its file sent, and then watched for."""
        job = self.job
        job.update(step="Uploading", title=t["title"])
        self.state(t, "sending")
        try:
            pick = self.look(t)
        except tidal.TidalError as e:
            self.signed_out(e)
            pick = None
        if pick:
            self.use(t, pick)
            return
        try:
            path, temp = upload_file(t)
            self.sent_tags[t["ratingKey"]] = file_tags(path)
            try:
                self.y.upload(path)
            finally:
                if temp:
                    remove_upload_copy(path, t["ratingKey"])
            self.pending.append((t, time.time()))
            self.state(t, "processing")
        except tidal.TidalError as e:
            self.signed_out(e)
            if e.status == 409:     # already there (still processing, say): watched for as if sent now
                self.pending.append((t, time.time()))
                self.state(t, "processing")
            else:
                job["errors"].append(f"{t['title']}: {e}")
                self.state(t)
        except (PlexError, OSError) as e:
            job["errors"].append(f"{t['title']}: {e}")
            self.state(t)

    def watch(self):
        """A while's wait (cut short by more songs to send), then a look for each sent song's
        upload: used once it's there; after UPLOAD_WAIT, no longer watched for."""
        svc, job, listing = self.svc, self.job, self.listing
        job.update(step="Waiting for YouTube Music to process the uploads", title="")
        for _ in range(svc.UPLOAD_CHECK):
            if svc._upload_queue:
                break
            time.sleep(1)
        if svc._upload_queue:
            return
        if not listing["fails"]:
            listing["at"] = 0                          # (a fresh list for each look)
        for item in list(self.pending):
            t, sent = item
            seen_log = []
            try:
                # (searched at most every 2 minutes; every minute while the list won't read)
                pick = self.look(t, seen_log, 60 if listing["fails"] else 120)
            except tidal.TidalError as e:
                self.signed_out(e)
                pick = None
            if pick:
                self.pending.remove(item)
                self.use(t, pick)
            elif time.time() - sent > svc.UPLOAD_WAIT:
                self.pending.remove(item)                   # still processing: Look again later
                self.state(t)
                job["waiting"] += 1
                print(f"YouTube Music: gave up watching for the upload of {t['title']} / {t['artist']} / "
                      f"{(t.get('duration') or 0) // 1000}s; uploads found: {seen_log or 'none'}", flush=True)

    def use(self, t, pick):
        """The song's upload found: used for it, as if the owner had picked it."""
        self.svc.backup.match_for(self.y, t)            # (a match must exist to choose)
        self.svc.backup.choose(t["ratingKey"], pick["id"], pick)
        self.state(t)
        self.job["found"] += 1

    def state(self, t, s=None):                 # a song's state in the uploads (None: out of them)
        new = dict(self.job["states"])
        if s:
            new[t["ratingKey"]] = s
        else:
            new.pop(t["ratingKey"], None)
        self.job["states"] = new

    def mine(self):         # the owner's uploads, read again now and then
        # (one that won't read is tried less and less often: each try costs seconds)
        listing = self.listing
        if time.time() - listing["at"] > (15 if not listing["fails"] else min(600, 60 * 2 ** listing["fails"])):
            try:
                listing["songs"], listing["fails"] = self.y.uploaded_songs(), 0
            except tidal.TidalError as e:
                listing["songs"] = []
                listing["fails"] += 1
                if e.status == 401:
                    raise
            listing["at"] = time.time()
        return listing["songs"]

    def length(self, vid):
        if vid not in self.lengths:
            ms = self.y.length(vid)
            if not ms:
                return 0                            # (not known yet: asked again later)
            self.lengths[vid] = ms
        return self.lengths[vid]

    def look(self, t, seen_log=None, every=0):
        """The song's upload, if it's there. The uploads list (one request for all of
        them) is read each time; the searches (two to four requests a song) at most every
        `every` seconds, so a long wait for many songs doesn't flood YouTube Music."""
        songs = self.mine()
        search = time.time() - self.searched.get(t["ratingKey"], 0) >= every
        if search:
            self.searched[t["ratingKey"]] = time.time()
        tags = self.sent_tags.get(t["ratingKey"]) or file_tags(t.get("file"))
        return sent_upload(t, self.y.find_upload if search else None, songs, self.length, seen_log, tags)

    def signed_out(self, e):
        if e.status == 401:     # (renewing it was tried already): every song left would fail the same way
            job = self.job
            left = job["total"] - job["done"] + len(self.pending)   # (not sent, or sent and not paired yet)
            raise tidal.TidalError(f"YouTube Music signed StormAmp out, so the uploads stopped"
                                   f"{f' ({left} songs not done)' if left else ''}: Sign in for uploads again, "
                                   f"then press Upload missing", 401) from None


def upload_file(t):
    """(path, temporary?) of a track's file to upload to YouTube Music: the original if
    YouTube Music takes its format (from disk, or fetched from Plex if Plex is on another
    machine), else Plex's MP3 conversion, tagged so YouTube Music knows what it is."""
    rk = t["ratingKey"]
    container, codec, path, part = app.plex.media(rk)
    ext = os.path.splitext(path or "")[1].lower().lstrip(".")
    base = os.path.join(app.DATA, "cache", "uploads")
    os.makedirs(base, exist_ok=True)
    # (a folder of this upload's own, <song>-<random>, removed with what's in it afterwards: the
    # same song uploaded for two people at once, or fetched by a PC app meanwhile, never shares a
    # file, audit 2026-11-17)
    own = []

    def folder():
        if not own:
            own.append(tempfile.mkdtemp(prefix=f"{rk}-", dir=base))
        return own[0]
    if ext in ytmusic.UPLOAD_TYPES:
        if path and os.path.isfile(path):
            if os.path.getsize(path) < ytmusic.UPLOAD_LIMIT:
                name = upload_name(path)
                if name == os.path.basename(path):
                    return path, False
                # a name YouTube Music would refuse or garble: sent as a copy named safely
                tmp = os.path.join(folder(), name)
                shutil.copyfile(path, tmp)
                return tmp, True
        elif app.plex_config():
            tmp = os.path.join(folder(), f"{rk}.{ext}")
            size = 0
            with app.plex.open_part(part) as r, open(tmp, "wb") as f:
                while chunk := r.read(256 * 1024):
                    size += len(chunk)
                    f.write(chunk)
            if size < ytmusic.UPLOAD_LIMIT:
                return tmp, True
            os.remove(tmp)
    kept = converted.get(app.CONVERTED, rk, part, lambda: app.plex.transcode_mp3(rk, f"ppe-up-{rk}-{time.time():.0f}"),
                         (t.get("duration") or 0) / 1000)
    tmp = os.path.join(folder(), f"{rk}.mp3")
    with open(kept, "rb") as src, open(tmp, "wb") as f:
        f.write(id3(t))
        d = src.read()
        if d[:3] == b"ID3":                     # Plex's own tag, if any: ours instead
            d = d[10 + ((d[6] << 21) | (d[7] << 14) | (d[8] << 7) | d[9]):]
        f.write(d)
    return tmp, True


_tags_seen = {}             # (path, modified) -> file_tags


def file_tags(path):
    """A file's own title and artist tags ({} if it has none, or they can't be read): what
    YouTube Music shows an upload by."""
    try:
        key = (path, os.path.getmtime(path)) if path else None
    except OSError:
        return {}
    if not key:
        return {}
    if key not in _tags_seen:
        out, ff = {}, mvmove.tool("ffprobe")
        if ff:
            try:
                r = subprocess.run([ff, "-v", "error", "-show_entries", "format_tags:stream_tags", "-of", "default=nw=1", path],
                                   capture_output=True, timeout=30, creationflags=getattr(subprocess, "CREATE_NO_WINDOW", 0))
                for line in r.stdout.decode("utf-8", "replace").splitlines():
                    k, _, v = line.partition("=")
                    k = k.lower().removeprefix("tag:")
                    if k in ("title", "artist") and v.strip():
                        out.setdefault(k, v.strip())
            except (OSError, subprocess.SubprocessError):
                pass
        _tags_seen[key] = out
    return _tags_seen[key]


def sent_upload(t, find_upload, mine=(), length=None, seen_log=None, tags=None):
    """The upload of a song just sent, among the owner's uploads, as a choice for it
    ({"id", "title", ..., "uploaded"}), or None if it isn't there (yet). YouTube Music shows an
    upload by the file's own tags, which can differ from Plex's (an album Plex has as by
    "David Rippy & Stephen Rippy" tagged "Ensemble Studios"), so besides the usual match by
    artist and title it looks by the title alone, and takes the one upload with that title and
    length (within 3 s): this song's, as it was just sent. `mine`: all the owner's uploads
    (uploaded_songs), which have their lengths and don't wait on the search to catch up.
    `find_upload` None: the list only, no searches.
    `tags`: the sent file's own title and artist, which YouTube Music shows it by (Plex may
    have others: "Basura! Basura!" by Stephen Rippy is "Roi-r! / Basura! Basura!" by Ensemble
    Studios in the file). It's looked for by those too, and, as YouTube Music often gives an
    upload no length, the one upload with the file's own title and artist is it."""
    cands, seen = [], set()
    title = core(t.get("title") or "")
    tags = tags or {}
    own = {**t, "title": tags.get("title") or t.get("title") or "", "artist": tags.get("artist") or t.get("artist") or ""}
    if core(own["title"]) == title and norm(own["artist"]) == norm(t.get("artist") or ""):
        own = None                              # (the file says what Plex says)
    titles = {title} | ({core(own["title"])} if own else set())
    queries = dict.fromkeys([tidal.query_for(t), title] + ([tidal.query_for(own), core(own["title"])] if own else [])) \
        if find_upload else ()                  # (None: no searching this time)
    for c in [c for q in queries if q for c in find_upload(q)] + \
            [c for c in mine if core(c["title"]) in titles]:
        if c["ratingKey"] not in seen:
            seen.add(c["ratingKey"])
            cands.append(c)
    if seen_log is not None:
        seen_log[:] = [f"{c['title']} / {c['artist']} / {c['duration'] // 1000}s" for c in cands[:8]]
    for x in (t, own):
        if x:
            hit = tidal.choose(x, cands)
            if hit["status"] == "auto" and hit["id"]:
                return next(c for c in hit["cands"] if c["id"] == hit["id"])
    titled = [c for c in cands if core(c["title"]) in titles]
    for c in titled:
        if not c["duration"] and length:            # (a search result without its length: asked for it)
            try:
                c["duration"] = length(c["ratingKey"])
            except tidal.TidalError:
                pass
    same = [c for c in titled if abs(c["duration"] - (t.get("duration") or 0)) <= 3000]
    if len(same) != 1 and own:
        # the one upload with the file's own title and artist (its length unknown, or right)
        same = [c for c in titled if core(c["title"]) == core(own["title"]) and norm(c["artist"]) == norm(own["artist"])
                and (not c["duration"] or abs(c["duration"] - (t.get("duration") or 0)) <= 3000)]
    if len(same) != 1:
        return None
    c = same[0]
    return {"id": c["ratingKey"], **{k: c.get(k) for k in ("title", "artist", "album", "duration", "explicit")}, "uploaded": True}


def remove_upload_copy(path, rk):
    """Delete a file made only to be uploaded (and a renamed copy's own folder, whatever an
    earlier run left in it). Never fails: the upload itself is what counts."""
    folder = os.path.dirname(path)
    try:
        name = os.path.basename(folder)
        # (<song>-<random>: one upload's own folder; <song> alone: one an older version left)
        if name == rk or (name.startswith(f"{rk}-") and
                          os.path.normpath(os.path.dirname(folder)) == os.path.normpath(os.path.join(app.DATA, "cache", "uploads"))):
            shutil.rmtree(folder, ignore_errors=True)
        else:
            os.remove(path)
    except OSError as e:
        print(f"YouTube Music: couldn't delete {path} after uploading it: {e}", flush=True)


def upload_name(path):
    """The file name to upload a file under. The upload library refuses an extension that
    isn't lower case (".MP3"), and sends the name unencoded in a form, so "&", "+", "%", "#",
    "=" and ";" would cut it short or change it: those become words or spaces."""
    stem, ext = os.path.splitext(os.path.basename(path))
    stem = re.sub(r"\s+", " ", re.sub(r"[+%#=;]", " ", stem.replace("&", " and "))).strip() or "track"
    return stem + ext.lower()


def id3(t):
    """An ID3v2.3 tag with the track's title, artist, album and number."""
    def frame(fid, text):
        data = b"\x01" + "\ufeff".encode("utf-16-le") + str(text).encode("utf-16-le")
        return fid.encode() + struct.pack(">I", len(data)) + b"\0\0" + data
    body = b"".join(frame(f, v) for f, v in (("TIT2", t.get("title")), ("TPE1", t.get("artist")),
                                             ("TPE2", t.get("albumArtist")), ("TALB", t.get("album")),
                                             ("TRCK", t.get("track"))) if v)
    n = len(body)
    return b"ID3\x03\x00\x00" + bytes([(n >> 21) & 127, (n >> 14) & 127, (n >> 7) & 127, n & 127]) + body


SERVICES = {s.key: s for s in (TidalService(), YTMusicService(), SpotifyService())}


def name_limit(pid, uid=None):
    """(characters, service's name): the most characters a name can have for the Plex playlist `pid` (someone's own,
    `uid`; None: the owner's), from the services that keep it in step - copies there, brought back from there, or
    both ways. Lowest wins (Tidal 250, YouTube Music 150, Spotify 100), so it's the same name everywhere
    (2026-11-21). None: no service keeps it in step."""
    uid = uid or app.OWNER
    best = None
    for svc in (app.tidal_for(uid), app.ytm_for(uid), app.spotify_for(uid)):
        try:
            on = svc.NAME_MAX and str(pid) in svc.synced_plex()
        except Exception as e:      # (one service's files unreadable: the others still count)
            print(f"{svc.name}: couldn't tell which playlists it keeps in step ({e})", flush=True)
            continue
        if on and (best is None or svc.NAME_MAX < best[0]):
            best = (svc.NAME_MAX, svc.name)
    return best
