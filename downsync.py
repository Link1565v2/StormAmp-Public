"""Bringing playlists back to Plex (2026-11-15): a playlist on Tidal or YouTube Music, copied to a
Plex playlist of its own and kept in step. The reverse of tidal.Backup, which keeps copies of
Plex playlists on the services.

For these the service is the master: songs added, removed or moved there are done in the Plex
copy at each sync (every night, and Sync Now), and songs put in the Plex copy by hand are taken
off again. Its name follows the service playlist's. The copy is a new Plex playlist, never one
that was there already; it's made once at least one of its songs is in the library.

As strict as the copies the other way:
- Only songs surely in the library go in: the ones the copies the other way already paired with
  a library track (surely, or by the person's own choice), or the library's matcher's sure
  ("exact"/"high") ones (app.in_library). An unsure one (? to review) and one not in the library
  (✗) are left out, and listed. A person can choose the library song for one, leave one off, or
  have it looked up again; their choice is kept for that service song, for every playlist.
- Songs not in the library can be downloaded (those allowed to): Tidal's with Tidarr, YouTube Music's own
  version with yt-dlp (app.sync_download, 2026-11-30; only ✗ ones, never one to review). The copy picks
  them up at the next sync once they're in the library - by itself, without waiting for the
  night, if the downloads were asked for from here ("waiting").
- Plex hides a song in a playlist twice, so a song twice on the service is in the copy once (=).
- Each write goes through app.apply_changes: a snapshot of the Plex copy first, the fewest
  removes, adds and moves, then the whole playlist read back. One that doesn't read back as it
  should is an error, and the next sync tries again.
- The service's copies of Plex playlists (tidal.Backup's) are never brought back, and these Plex
  copies are never sent the other way: a playlist going round in a circle.

Kept in <the service's state file>-down.json (each person's own, beside their tidal.Backup's):
{"playlists": {service playlist id: {"plexId", "name", "at", "error", "count", "in", "review",
"none", "unavailable", "skip", "dupe", "missing": [Tidal ids not in the library], "verified",
"libAt", "waiting", "getting": [service ids sent to download, not in the library yet]}}, "picks": {service song
id: library ratingKey, or None (left off)}, "fetched": {YouTube Music id: the tags yt-dlp files it with, "at"}}.
"""
import hashlib
import jsonstore
import json
import os
import threading
import time
import traceback

from plex import PlexError
from tidal import DESCRIPTION

app = None                  # app.py (set by musicservices, as it's set itself)
WAIT_FOR = 2 * 86400        # s a playlist waits for its downloads to arrive, at most
HOLD_MIN = 3                # songs a sync must take out of a Plex copy at least before it's held back
NOTE = "Kept in step with {name} by StormAmp: songs changed here are put back at its next sync."


class DownSync:
    def __init__(self, path, svc):
        self.path, self.svc = path, svc
        self._lock = threading.RLock()       # the state, as it's written
        self._own_lock = threading.Lock()   # (one sync at a time: see _run_lock)
        self.running = False
        self.progress = None                # {"title", "index", "count"} while one runs
        self.last = None                    # {"at", "count", "failed", "error"}: how the last one ended (Activity)
        self.seen = {}                      # service playlist id -> {"name", "rows"}: how its songs stood at its last sync
                                            # (Find Missing Songs, findmissing.py, looks for the ✗ ones)
        self.state = self._read()

    # ------------------------------------------------------------ the state
    def _read(self):
        s = jsonstore.load(self.path, {})     # (damaged: kept aside, the copy before used, audit 2026-11-20)
        s.setdefault("playlists", {})
        s.setdefault("picks", {})
        return s

    def save(self):
        with self._lock:
            # (in one go, not written out piece by piece as it's walked: another thread changing the
            # state meanwhile stopped the save, and the sync with it, audit 2026-11-17)
            jsonstore.save(self.path, None, text=jsonstore.dumps(self.state))

    def forget_plex(self, why):
        """Which Plex playlist each was copied to, and the library songs chosen, let go (another Plex server: its playlist numbers are other playlists there, audit 2026-11-20; the old file is kept as <file>.<why>): the new
        server gets copies of its own at the next sync."""
        with self._lock:
            jsonstore.set_aside(self.path, why)
            self._epoch += 1
            # Detach the old worker's result objects before accepting choices for the new machine.
            self.state["playlists"] = {sid: {k: v for k, v in r.items() if k not in ("plexId", "held")}
                                       for sid, r in self.state["playlists"].items()}
            active = (self.progress or {}).get("sid")
            if active in self.state["playlists"]:
                self.state["playlists"][active].update(error="The Plex server changed during this sync: sync again", verified=False)
            self.state["picks"] = {}
            jsonstore.reset(self.path, self.save)

    _epoch = _run_epoch = 0

    def _fresh(self):
        if self._stale():
            raise app.ApiError(409, "The Plex server changed during this sync: sync again")

    def _stale(self):
        """The Plex server changed since this sync began (forget_plex): what it's doing is for the old one."""
        return self._epoch != self._run_epoch

    def plex_copies(self):
        """{Plex playlist id: service playlist id} of the copies made here (never sent back)."""
        import direction
        on = set(self.chosen())
        # (not one Not Synced that went into someone else's playlist: nothing of it is synced there now, nor can be)
        return {r["plexId"]: sid for sid, r in self.state["playlists"].items()
                if r.get("plexId") and (sid in on or not direction.others(self.svc, r["plexId"]))}

    def paused(self, sid):
        """Why this one doesn't run: it goes into someone else's playlist (direction.paused). None: it runs."""
        import direction
        return direction.paused(self.svc, (self.state["playlists"].get(str(sid)) or {}).get("plexId"))

    def forget_others(self, sid):
        """One that isn't synced (or is being turned off) and went into someone else's playlist: that playlist is let go,
        so synced again it makes one of the person's own, rather than being refused for good."""
        import direction
        with self._lock:
            if direction.others(self.svc, (self.state["playlists"].get(str(sid)) or {}).get("plexId")):
                self.state["playlists"].pop(str(sid))
                self.save()

    # ------------------------------------------------------------ one song
    def _paired(self, lib):
        """Service song id -> library ratingKey, as the copies the other way paired them."""
        b = self.svc.backup
        return {m["id"]: rk for rk, m in (b.state["matches"].items() if b else [])
                if m.get("id") and m.get("status") in ("auto", "manual") and lib.get(rk)}

    def match(self, t, lib, paired):
        """How a service song stands: {"state": "in"|"review"|"none"|"unavailable"|"skip",
        "rk" (in), "how" (in: "manual"/"paired"/"auto"), "cands" (review: ratingKeys)}."""
        sid = t["ratingKey"]
        picks = self.state["picks"]
        if sid in picks:
            rk = picks[sid]
            if rk is None:
                return {"state": "skip"}
            if lib.get(rk):
                return {"state": "in", "rk": rk, "how": "manual"}
            # (their choice has left the library: as if never chosen)
        if t.get("unavailable") or not sid:
            return {"state": "unavailable"}
        rk = paired.get(sid)
        if rk:
            return {"state": "in", "rk": rk, "how": "paired"}
        if not t.get("title"):
            return {"state": "none"}
        rk = app.in_library(lib, t)
        if rk:
            return {"state": "in", "rk": rk, "how": "auto"}
        # (downloaded from here: the file is tagged as it was asked for, which may not be word for word the
        # playlist's entry - an album-less YouTube Music song is filed under its own title. The same strict
        # matcher, on those tags, 2026-11-30)
        got = (self.state.get("fetched") or {}).get(sid)
        rk = got and app.in_library(lib, {k: got.get(k) for k in ("title", "artist", "album", "duration")})
        if rk:
            return {"state": "in", "rk": rk, "how": "auto"}
        m = lib.match({k: t.get(k) for k in ("title", "artist", "album", "duration")})
        cands = [c["ratingKey"] for c in (m or {}).get("candidates") or [] if lib.get(c["ratingKey"])]
        if m and m.get("ratingKey") and m["status"] in ("review", "high", "exact") and m["ratingKey"] not in cands:
            cands.insert(0, m["ratingKey"])
        return {"state": "review", "cands": cands[:6]} if cands else {"state": "none"}

    def _rows(self, tracks, lib):
        """Each service song with how it stands; a song in twice is "dupe" after the first."""
        paired, seen, out = self._paired(lib), set(), []
        for t in tracks:
            m = self.match(t, lib, paired)
            if m["state"] == "in":
                if m["rk"] in seen:
                    m = {"state": "dupe", "rk": m["rk"]}
                seen.add(m["rk"])
            out.append((t, m))
        return out

    # ------------------------------------------------------------ choosing
    def choose(self, body):
        """{"id": service song id, "ratingKey": library song | null (leave it off) | "auto" (look again)}."""
        sid = str(body.get("id") or "")
        if not sid or len(sid) > 64:
            raise app.ApiError(400, "Which song?")
        rk = body.get("ratingKey")
        if rk == "auto":
            self.state["picks"].pop(sid, None)
        elif rk is None:
            self.state["picks"][sid] = None
        else:
            rk = str(rk)
            if not app.sync_library(self.svc.uid).get(rk):
                raise app.ApiError(404, "That song isn't in the library")
            self.state["picks"][sid] = rk
        self.save()
        return {"ok": True}

    def wait_for_downloads(self, sid, ids=None):
        """Songs were sent to Tidarr (or yt-dlp) from here: sync again once the library has them. ids: the service
        songs asked for, kept as "getting" until a sync finds them in the library (the page's count)."""
        r = self.state["playlists"].get(sid)
        if r is None:
            raise app.ApiError(404, "That playlist isn't brought back to Plex")
        r["waiting"] = time.time()
        if ids:
            r["getting"] = list(dict.fromkeys([*(r.get("getting") or []), *[str(x) for x in ids]]))[-500:]
        self.save()
        return {"ok": True}

    FETCHED_FOR = 60 * 86400        # s the tags a song was downloaded with are kept

    def note_fetched(self, songs):
        """YouTube Music songs sent to yt-dlp from a sync's page: {service id: the tags they're filed with}, for
        match() (the same strict matcher, on what the file will say). Kept 60 days, 3000 at most."""
        now = time.time()
        with self._lock:
            f = {k: v for k, v in (self.state.get("fetched") or {}).items()
                 if isinstance(v, dict) and now - (v.get("at") or 0) < self.FETCHED_FOR}
            for sid, t in songs.items():
                f.pop(str(sid), None)
                f[str(sid)] = {**{k: t.get(k) for k in ("title", "artist", "album", "duration")}, "at": now}
            self.state["fetched"] = dict(list(f.items())[-3000:])
        self.save()

    # ------------------------------------------------------------ what the page shows
    def songs(self, sid, tracks=None):
        """One service playlist's songs, each with how it stands (for the page: what's in the
        Plex copy, what's left out and why, the library songs it might be)."""
        p = self.svc._mine(sid)
        if p.get("copyOf"):
            raise app.ApiError(400, f"That's the {self.svc.name} copy of a Plex playlist")
        lib = app.sync_library(self.svc.uid)
        if tracks is None:              # (or as read just now: a pull on the list, Service._back_now)
            tracks = self.svc.connect().playlist_tracks(sid)
        brief = lambda t: {k: t.get(k) for k in ("ratingKey", "title", "artist", "album", "duration")}
        out = []
        for t, m in self._rows(tracks, lib):
            row = {"id": t["ratingKey"], "title": t.get("title") or "", "artist": t.get("artist") or "",
                   "album": t.get("album") or "", "duration": t.get("duration") or 0, "albumId": t.get("albumId"),
                   "state": m["state"], "how": m.get("how"), "picked": t["ratingKey"] in self.state["picks"]}
            if m.get("rk"):
                row["lib"] = brief(lib.get(m["rk"]))
            if m.get("cands"):
                row["cands"] = [brief(lib.get(rk)) for rk in m["cands"]]
            out.append(row)
        res = self.state["playlists"].get(sid)
        return {"id": sid, "name": p["name"], "chosen": sid in self.chosen(), "result": res, "songs": out}

    def chosen(self):
        return [str(x) for x in self.svc.cfg().get("fromService") or []]

    def status(self):
        c = self.svc.cfg()
        return {"playlists": self.chosen(), "nightly": c.get("fromNightly", True), "lastRun": c.get("fromLastRun"),
                "running": self.running, "progress": self.progress, "results": {sid: {**r, **({"paused": p} if (p := self.paused(sid)) else {})}
                                                                                 for sid, r in list(self.state["playlists"].items())},
                "plexCopies": sorted(self.plex_copies())}

    # ------------------------------------------------------------ syncing
    @property
    def _run_lock(self):
        """The service's own sync lock, the one its copies to the service and Both Ways take too: so
        checking that none of the three is going and starting this one is one step, and a sync asked
        for and a nightly one in the same instant can't both start (audit 2026-11-27 L4). (A stand-in
        service with none, in the checks: one of its own.)"""
        return getattr(self.svc, "_sync_lock", None) or self._own_lock

    def sync(self, sids, why="asked", force=False, after=None):
        """Bring these back now (in a thread of its own). force: do what a held-back sync was held
        back from (Sync Anyway). after(error): called once it's over, with what stopped the whole of
        it (None: it ran; each playlist's own trouble is in its result)."""
        svc = self.svc
        if getattr(app, "plex_switching", lambda: False)():
            raise app.ApiError(409, "The Plex server is being changed: try again in a moment")
        go = [s for s in sids if not self.paused(s)]
        if sids and not go:
            raise app.ApiError(403, self.paused(sids[0])["why"])
        sids = go
        with self._run_lock:
            if self.running:
                raise app.ApiError(409, f"Playlists are already being brought back from {svc.name}")
            if svc.syncing or (svc.backup and svc.backup.running) or (getattr(svc, "both", None) and svc.both.running):
                raise app.ApiError(409, f"A {svc.name} sync is running: try again once it's done")
            self.running = True
            epoch = self._epoch     # (which Plex server it was asked for: taken as it's let in, not once it starts)
        self.progress = {"title": "", "index": 0, "count": len(sids)}

        def run():
            error, failed = None, 0
            try:
                svc.before_sync()
                failed = self._sync(sids, force, epoch)
            except Exception as e:      # noqa: BLE001 (an error in the sync is shown, not raised)
                if not isinstance(e, (app.ApiError, PlexError)) and type(e).__name__ != "TidalError":
                    traceback.print_exc()
                error = str(e)
            finally:
                self.last = {"at": time.time(), "count": len(sids), "failed": failed, "error": error}
                self.progress, self.running = None, False
                self._find_after(sids, why)
                try:
                    print(f"{svc.name} -> Plex ({svc.uid or 'the owner'}, {why}): {len(sids)} playlist(s)"
                          + (f", {failed} with an error" if failed else "") + (f": {error}" if error else ""), flush=True)
                finally:
                    # (whatever the log line does - a name the console can't write, a log that's closed - whoever
                    # waits is told: a change of direction waiting on this held the service busy until a restart,
                    # review 2026-11-27)
                    if after:
                        after(error)
        threading.Thread(target=run, daemon=True).start()

    def _find_after(self, sids, why):
        """Find Missing Songs (findmissing.py), for each of these that has it on: once the sync is over."""
        try:
            f = getattr(self.svc, "find", None)
            if f is not None:
                f.after_sync("from", [s for s in sids if s in self.seen], why)
        except Exception:   # noqa: BLE001 (never in the way of the sync's own ending)
            traceback.print_exc()

    def _sync(self, sids, force=False, epoch=None):
        svc = self.svc
        self._run_epoch = self._epoch if epoch is None else epoch
        td, lib, px = svc.connect(), app.sync_library(svc.uid), svc.plex()
        lists = {p["id"]: p for p in svc.lists(force=True, strict=True)}   # (signed out: an error, not "gone")
        failed = 0
        for n, sid in enumerate(sids):
            with self._lock:
                if self._stale():       # (said, not passed off as a sync that went through)
                    raise app.ApiError(409, "The Plex server changed: nothing more was synced")
                res = self.state["playlists"].setdefault(sid, {})
            p = lists.get(sid)
            self.progress = {"sid": sid, "title": (p or {}).get("name") or "", "index": n, "count": len(sids)}
            # (audit 18 Dec: how its songs stood at an EARLIER sync isn't this one's. A sync that fails before it reads
            # them left the old rows, and Find Missing Songs then downloaded a song taken off the playlist since:
            # now it has none, so _find_after leaves it out, and a look asked for by hand reads it afresh)
            self.seen.pop(sid, None)
            try:
                self._one(sid, p, td, lib, px, res, force)
            except Exception as e:      # noqa: BLE001 (one playlist going wrong doesn't stop the rest)
                if not isinstance(e, (app.ApiError, PlexError)) and type(e).__name__ != "TidalError":
                    traceback.print_exc()
                res.update(at=time.time(), error=str(e), verified=False)
            gone = res.pop("gone", None)
            if gone:                    # (one side deleted: not synced any more, under this sync's own hold)
                try:
                    svc.one_side_gone(("back", sid, sid), gone, (p or {}).get("name") or res.get("name"))
                except Exception:       # noqa: BLE001 (said; the rest still go)
                    traceback.print_exc()
                continue
            if self._stale():
                failed += 1
                break
            if res.get("error"):
                failed += 1
            self.save()
        return failed

    def _one(self, sid, p, td, lib, px, res, force=False):
        name = self.svc.name
        now = time.time()
        # (Sync Anyway: only what this one was held back from, as it was shown - `force` is that held note from the
        # page, or True for the one kept here. A sync that would now take out more than that, or from a copy
        # that's changed size, is held again with the new numbers, follow-up audit 2026-11-20)
        # (only ever the note the page sent: with none - an older page - it's held again, never let through on
        # whatever is held here by now, third follow-up audit 2026-11-21)
        seen = force if isinstance(force, dict) else None
        res.pop("held", None)
        if p is None:
            # (2026-12-18, the owner's ask: deleted on one side only, it isn't synced any more. Not listed isn't enough:
            # the service is asked for it itself, and only its own "no such playlist" is deleted)
            if td.playlist(sid) is None:
                res.update(at=now, error=None, gone="service")
                return
            res.update(at=now, error=f"The {name} playlist wasn't among yours just now: left as it is till the next sync")
            return
        if p.get("copyOf"):
            res.update(at=now, error=f"That's the {name} copy of a Plex playlist: it isn't brought back")
            return
        # (audit 2026-12-11: never into a Plex playlist another of the person's services writes now - Both Ways with
        # it, or brought in from it. Such a circle, ticked before the routes refused it, undid songs at every sync,
        # nightly included: now that playlist is skipped, said on it, until it's changed on one side. Only the
        # person's OTHER services are asked (direction.written_elsewhere), so this service's own Both Ways, a turn
        # round, or a restart can't be refused here)
        import direction
        direction.app = direction.app or app
        if res.get("plexId"):
            direction.refuse_into(self.svc, res["plexId"])       # (never into someone else's playlist, 2026-12-20)
            direction.refuse_rewriter(self.svc, sid, p.get("name"), pid=str(res["plexId"]))
        tracks = td.playlist_tracks(sid)
        if not tracks and (p.get("count") or 0) > 0:
            # (the service's own list says it has songs, but reading them gave none: a fault there, never
            # "every song taken off", audit 2026-11-20)
            res.update(at=now, error=f"{name} gave no songs for this playlist though it lists {p['count']}: "
                                     "its Plex copy is left as it is, and the next sync tries again", verified=False)
            return
        rows = self._rows(tracks, lib)
        # (songs the owner deleted from the library since the last sync come off the service's playlist as well, once:
        # the owner's choice, 19 Dec 2026 - deleted.py. One that can't be taken off is left, and said there)
        gone = app.deleted_due(self.svc, sid, rows) if hasattr(app, "deleted_due") else []
        ids = {i for _, i in gone if i}
        if gone:
            error = None
            try:
                if ids:
                    drop = [x for x in td.items(sid) if x["id"] in ids]
                    self._fresh()
                    if drop:
                        td.remove(sid, drop)
                    left = [x["id"] for x in td.items(sid) if x["id"] in ids]
                    if left:
                        time.sleep(self.svc.backup.READBACK_PAUSE if self.svc.backup else 5)
                        left = [x["id"] for x in td.items(sid) if x["id"] in ids]
                    if left:
                        raise app.ApiError(502, f"{name} still lists {'it' if len(left) == 1 else 'them'}")
                    tracks = [t for t in tracks if t["ratingKey"] not in ids]
                    rows = [(t, m) for t, m in rows if t["ratingKey"] not in ids]
                    print(f"{name} -> Plex: took {len(ids)} song(s) deleted from the library off '{p.get('name')}'", flush=True)
            except Exception as e:  # noqa: BLE001 (the sync itself carries on: they stay there, not in the library)
                error = e
                print(f"{name} -> Plex: couldn't take {len(ids)} deleted song(s) off '{p.get('name')}': {e}", flush=True)
            app.deleted_done(self.svc, sid, gone, error)
        self.seen[sid] = {"name": p.get("name") or "", "at": now,
                          "rows": [{"sid": t["ratingKey"], **{k: t.get(k) for k in ("title", "artist", "album", "duration")},
                                    "state": m["state"]} for t, m in rows]}
        want = [m["rk"] for _, m in rows if m["state"] == "in"]
        n = {s: sum(1 for _, m in rows if m["state"] == s) for s in ("in", "review", "none", "unavailable", "skip", "dupe")}
        title = (p.get("name") or "").strip() or f"From {name}"
        summary = NOTE.format(name=name)
        # (not the note a copy of a Plex playlist is given there: one copied from Plex until its direction was
        # changed, direction.py 2026-11-25)
        if (p.get("description") or "").strip() and p["description"].strip() != DESCRIPTION:
            summary = p["description"].strip()[:5000] + "\n\n" + summary
        pid, info = res.get("plexId"), None
        # (no longer than the services keeping the Plex copy in step take: the lowest limit wins, 2026-11-21)
        cap = getattr(self.svc, "name_limit", None) and pid and self.svc.name_limit(pid)
        most = cap[0] if cap else getattr(self.svc, "NAME_MAX", 0)
        if most and len(title) > most:
            title = title[:most].rstrip()        # (as tidal.fit_name)
        if pid:
            try:
                info = px.playlist(pid)
            except PlexError as e:
                if e.status != 404:
                    raise               # (Plex not answering isn't the copy gone: it'd be made twice)
            except (KeyError, IndexError):
                # (audit 18 Dec: Plex answered, with no playlist in the answer. A deleted one is a 404; this isn't
                # known to be that, so it's "couldn't read" this time and the sync is left as it is)
                raise PlexError("Plex answered without the playlist in its answer: left as it is till the next sync") from None
            if info is None:
                # (its Plex copy deleted: not made again, it isn't synced any more - 2026-12-18, as above)
                res.update(at=now, error=None, gone="plex")
                return
            if info and info.get("smart"):
                info = None
        base = {"name": title, "count": len(rows), **n,
                "missing": [t["ratingKey"] for t, m in rows if m["state"] == "none"][:500],
                "libAt": app._lib.get("loadedAt")}
        if info is None:
            if not want:                # (Plex can't make an empty playlist: once one of its songs is in)
                res.update(plexId=None, at=now, error=None, verified=True, **base)
                return
            self._fresh()
            r = app.apply_changes({"playlistId": None, "title": title, "desired": [{"ratingKey": rk} for rk in want]}, px)
            pid = r["playlistId"]
            if self._stale():
                raise app.ApiError(409, "The Plex server changed during this sync: sync again")
            res["plexId"] = pid             # (kept before anything else can go wrong: never made twice)
            self.save()
            print(f"{name} -> Plex ({self.svc.uid or 'the owner'}): made '{title}' ({len(want)} songs)", flush=True)
            verified = r["verified"]
            info = px.playlist(pid)
        else:
            live = px.playlist_items(pid)
            verified = True
            # (the same guard as Both Ways', from the person's own Settings: a copy about to lose that many
            # songs at once is held back until they say Sync Anyway; a service answering with too few
            # songs, or a library half read, would otherwise empty it, audit 2026-11-20)
            left = {}
            for rk in want:
                left[rk] = left.get(rk, 0) + 1
            lose, gone = 0, []
            for t in live:
                if left.get(t["ratingKey"], 0) > 0:
                    left[t["ratingKey"]] -= 1
                else:
                    lose += 1
                    gone.append(t["ratingKey"])
            # (what the copy holds and exactly which songs would go: Sync Anyway is for these and no others, second
            # follow-up audit 2026-11-20 - the same number of other songs isn't what was agreed to)
            sig = hashlib.sha256(json.dumps([[t["ratingKey"] for t in live], sorted(gone)]).encode()).hexdigest()[:32]
            import twoway
            # (Both Ways' limit, but at least HOLD_MIN songs: one taken off a playlist of three isn't held; all of
            # it going always is)
            limit = max(HOLD_MIN, twoway.guard(len(live), *twoway.guard_setting(self.svc.cfg())))
            forced = bool(seen) and seen.get("sig") == sig
            if live and (lose >= limit or (lose and not want)) and not forced:
                res.update(at=now, held={"lose": lose, "of": len(live), "limit": limit, "sig": sig}, verified=False, **base,
                           error=f"Held back: this sync would take {lose} of the {len(live)} songs out of the Plex "
                                 f"copy. Check the playlist on {name}, then press Sync Anyway if that's right")
                return
            if [t["ratingKey"] for t in live] != want or info["title"] != title:
                free = {}
                for t in live:
                    free.setdefault(t["ratingKey"], []).append(t["itemId"])
                desired = [{"itemId": free[rk].pop(0) if free.get(rk) else None, "ratingKey": rk} for rk in want]
                self._fresh()
                direction.refuse_into(self.svc, pid)        # (again as it's written: reading it all can take minutes)
                r = app.apply_changes({"playlistId": pid, "title": title, "desired": desired,
                                       "expected": [t["itemId"] for t in live]}, px, self._folder())
                verified = r["verified"]
        if (info.get("summary") or "") != summary:
            self._fresh()
            direction.refuse_into(self.svc, pid)
            px.set_summary(pid, summary)
            verified = verified and (px.playlist(pid).get("summary") or "") == summary
        if res.get("waiting") and (not n["none"] or now - res["waiting"] > WAIT_FOR):
            res.pop("waiting", None)
        # (the downloads asked for that the library hasn't got yet: still not in it, still on the playlist)
        still = {t["ratingKey"] for t, m in rows if m["state"] == "none"}
        res["getting"] = [x for x in res.get("getting") or [] if x in still] if res.get("waiting") else []
        if not res["getting"]:
            res.pop("getting", None)
        res.update(plexId=pid, at=now, verified=verified, **base,
                   error=None if verified else "Plex took it, but reading it back didn't match: the next sync tries again")

    def _folder(self):
        return app.snapshot_dir(self.svc.uid or app.OWNER)

    # ------------------------------------------------------------ by itself
    def tick(self, now):
        """Every minute: the nightly one (after NIGHTLY_HOUR, once a day), and the playlists
        waiting for downloads once the library has been read again."""
        svc, c = self.svc, self.svc.cfg()
        sids = [s for s in self.chosen() if not self.paused(s)]
        if not sids or self.running or not svc.signed_in() or app.plex is None:
            return
        if getattr(svc, "all_running", False):
            return                      # (Sync Now is going through its steps: not in between them, 2026-11-27)
        if svc.syncing or (svc.backup and svc.backup.running) or (getattr(svc, "both", None) and svc.both.running):
            return                      # (after the sync the other way)
        from musicservices import NIGHTLY_HOUR, nightly_after, nightly_due, nightly_taken
        if c.get("fromNightly", True) and now.hour >= NIGHTLY_HOUR and nightly_due(c, "fromLastRun", "fromRetry", now):
            # (the day is kept only once the sync's been taken: one turned away as busy is tried again
            # next minute, not left until tomorrow, audit 2026-11-20; one taken that then fails as a
            # whole is tried again later that day, audit 2026-11-27)
            try:
                self.sync(sids, "nightly", after=nightly_after(svc, "fromRetry", now, f"{svc.name} -> Plex"))
            except app.ApiError as e:
                if e.status == 409:
                    return
                raise
            nightly_taken(svc, "fromRetry", now)
            svc.save(fromLastRun=now.strftime("%Y-%m-%d %H:%M"))
            return
        lib_at = app._lib.get("loadedAt")
        waiting = [sid for sid in sids if (r := self.state["playlists"].get(sid)) and r.get("waiting")
                   and lib_at and lib_at != r.get("libAt")]
        if waiting:
            self.sync(waiting, "downloads arrived")
