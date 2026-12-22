"""Playlist backups: each night, every music playlist of the owner and of whoever they've
allowed ("backups" in Settings > People) is saved as a CSV and an M3U file,
always in the same columns, names and encoding, into
<the CSV folder>\\<person>\\ and <the M3U folder>\\<person>\\.

    CSV: playlist_order,metadata_id,title,metadata_type,duration_ms,file_path
    M3U: #EXTM3U, then #EXTINF:-1,<title> - <album artist> and the file's path, per song
    name: yy-mm-dd_HHMMss_<playlist name>.csv / .m3u   (Windows' ANSI code page, CRLF)

Nothing is ever deleted: each night adds a dated copy, as before. Plex's own playlists
(All Music, Recently Added and so on) and empty ones are left out; a song with no file
(not in the library any more) is left out of the files, as before.
"""
import jsonstore
import json
import os
import re
import threading
import time
import traceback
from datetime import datetime

HOUR = 4                    # the nightly run: after 4 am, or at start-up if missed
# Anyone whose nightly backup failed (the folder not there, Plex not answering) is tried again later the same day,
# after these waits, then not until tomorrow: as the nightly syncs (musicservices.NIGHTLY_RETRY), audit 2026-11-27.
# Kept as state["retry"] = {"day", "tries", "at", "uids"}: only theirs, so no one else gets a second copy.
RETRY = (1800, 3600, 7200)
STAMP = "%y-%m-%d_%H%M%S"   # (yy-mm-dd_HHMMss)
# The files are in Windows' ANSI code page, which turns what it can't write into
# the nearest it can (‑ to -, Ł to L) and the rest into "?": "mbcs" is that same conversion.
ENCODING = "mbcs" if os.name == "nt" else "cp1252"
# Plex's own playlists: compared letters and digits only, any case
IGNORE = {"allmusic", "tracks", "fresh", "recentlyadded", "recentlyplayed", "ondeck",
          "continuewatching", "unwatched", "discover", "recommended"}


def sanitise(s):
    """Letters and digits only."""
    return re.sub(r"[^A-Za-z0-9]", "", s or "")


def file_part(s):
    """A playlist's name in a file name: no \\ / ? * : " < > |
    or #, no line breaks, runs of spaces made one; also no control characters or a
    trailing dot or space (Windows won't have them)."""
    s = re.sub(r'[\\/?*:"<>|#\r\n]', "", s or "")
    s = re.sub(r"[\x00-\x1f]", "", s)
    s = re.sub(r" {2,}", " ", s).strip(" .")
    return s or "Playlist"


def folder_part(name, uid):
    """A person's folder: their name, made safe for Windows (their id if nothing's left)."""
    s = re.sub(r'[\\/?*:"<>|\x00-\x1f]', "", name or "").strip(" .")
    return s or re.sub(r"[^\w-]", "-", uid)


_BREAKS = re.compile("[\r\n\x0b\x0c\x1c\x1d\x1e\x85\u2028\u2029]+")   # (all str.splitlines breaks at)


def _write(path, data):
    jsonstore.save(path, data, indent=1)


class BackupError(Exception):
    def __init__(self, msg, status=400):
        super().__init__(msg)
        self.status = status


class Backups:
    """cfg(): {"csv", "m3u", "on"}; people(): [(uid, name)], whose playlists are backed up
    (the owner first); plex_of(uid): the Plex server acting as them."""

    def __init__(self, path, cfg, people, plex_of):
        self.path, self.cfg, self.people, self.plex_of = path, cfg, people, plex_of
        self._lock = threading.Lock()
        self.state = jsonstore.load(path, {})   # (damaged: kept aside, the copy before used, audit 2026-11-20)
        self.state.setdefault("people", {})
        self.job = None             # {"started", "uids", "done": [uid], "now": uid} while one runs

    def _save(self):
        _write(self.path, self.state)

    # ------------------------------------------------------------ the files
    def _dirs(self, name, uid):
        c = self.cfg()
        if not c.get("csv") or not c.get("m3u"):
            raise BackupError("Choose the CSV and M3U folders first (Settings › Playlist Backups)")
        sub = folder_part(name, uid)
        return os.path.join(c["csv"], sub), os.path.join(c["m3u"], sub)

    @staticmethod
    def _save_file(path, lines):
        tmp = path + ".tmp"
        with open(tmp, "w", encoding=ENCODING, errors="replace", newline="\r\n") as f:
            f.write("\n".join(lines) + "\n")
        os.replace(tmp, path)

    def backup_person(self, uid, name, only=None):
        """One person's playlists, now: {"playlists", "songs", "skipped", "failed": [{"id", "title", "error"}]}. One
        playlist that can't be backed up (Plex failing on it, a file that can't be written) is listed in "failed" and
        the rest are still backed up; only when none could be is it an error (audit 2026-12-11, item 34).
        only: just these playlist ids (a retry of the ones that failed)."""
        csv_dir, m3u_dir = self._dirs(name, uid)
        for d in (csv_dir, m3u_dir):
            os.makedirs(d, exist_ok=True)
        px = self.plex_of(uid)
        lists = [p for p in px.playlists() if sanitise(p["title"]).lower() not in IGNORE]
        if only is not None:
            only = {str(x) for x in only}
            lists = [p for p in lists if str(p["id"]) in only]
        done = songs = skipped = 0
        used, failed, first_error = set(), [], None
        for p in lists:
            try:
                n = self._backup_list(px, p, csv_dir, m3u_dir, used)
            except Exception as e:      # noqa: BLE001  (one playlist going wrong doesn't stop the others)
                first_error = first_error or e
                msg = f"{e.strerror}: {e.filename}" if isinstance(e, OSError) and e.filename else str(e) or repr(e)
                failed.append({"id": str(p["id"]), "title": p.get("title") or "", "error": msg})
                print(f"Playlist backups: {name}: {p.get('title')!r} couldn't be backed up: {msg}", flush=True)
                if not isinstance(e, (BackupError, OSError)) and e.__class__.__name__ != "PlexError":
                    traceback.print_exc()
                continue
            if n is None:
                skipped += 1        # (empty: no file, as before)
                continue
            done += 1
            songs += n
        if failed and not done:
            raise first_error       # (none at all: the person's backup failed, and is tried again later as before)
        return {"playlists": done, "songs": songs, "skipped": skipped, "failed": failed, "csv": csv_dir, "m3u": m3u_dir}

    def _backup_list(self, px, p, csv_dir, m3u_dir, used):
        """One playlist's two files: how many songs (None: none with a file, so no files)."""
        items = [t for t in px.playlist_items(p["id"]) if t.get("file")]
        if not items:
            return None
        base = datetime.now().strftime(STAMP) + "_" + file_part(p["title"])
        # (two playlists of the same name, the same second: the second "(2)", never written over)
        first, n = base, 2
        while base in used or os.path.exists(os.path.join(csv_dir, base + ".csv")) or os.path.exists(os.path.join(m3u_dir, base + ".m3u")):
            base, n = f"{first} ({n})", n + 1
        used.add(base)
        rows = ["playlist_order,metadata_id,title,metadata_type,duration_ms,file_path"]
        m3u = ["#EXTM3U"]
        for t in items:
            order = "" if str(t.get("itemId", "")).startswith("smart-") else str(t.get("itemId", ""))
            # (a line break in a title or path would start a row of its own: made a space - and the others some
            # readers take as one: form feed, U+0085, U+2028/2029 and so on. Review 2026-12-11 item 4)
            title = _BREAKS.sub(" ", t.get("title") or "")
            file = _BREAKS.sub(" ", t["file"])
            rows.append(",".join([order, str(t["ratingKey"]), title.replace(",", ""), "track",
                                  str(t.get("duration") or 0), file.replace(",", "")]))
            who = _BREAKS.sub(" ", t.get("albumArtist") or "")
            m3u.append(f"#EXTINF:-1,{title}" + (f" - {who}" if who else ""))
            m3u.append(file)
        self._save_file(os.path.join(csv_dir, base + ".csv"), rows)
        self._save_file(os.path.join(m3u_dir, base + ".m3u"), m3u)
        return len(items)

    # ------------------------------------------------------------ running
    def run(self, uids=None, retry=False):
        """Back up these people (None: everyone allowed) in the background. False if one's going.
        retry: the nightly run's again for those it failed for (counts as the night's)."""
        who = [(u, n) for u, n in self.people() if uids is None or u in uids]
        if not who:
            raise BackupError("No one to back up", 404)
        with self._lock:
            if self.job:
                return False
            self.job = {"started": time.time(), "uids": [u for u, _ in who], "done": [], "now": None}
            # (a retry belongs to the night it's of, whenever it ends: the day in its record)
            of = ((self.state.get("retry") or {}).get("day") or datetime.now().strftime("%Y-%m-%d")) if retry else None
        # (the night it's of is the day it began: one begun before midnight and ended after marked the new day
        # done, and that day's run wasn't made, 2026-11-27)
        began = datetime.now().strftime("%Y-%m-%d")
        threading.Thread(target=self._run, args=(who, uids is None or retry, of, began), daemon=True).start()
        return True

    def _run(self, who, nightly, retry_of=None, began=None):
        failed = []
        # (playlists to try again, by person: those that failed when the rest of the person's were backed up. A retry
        # does just those, so the others aren't copied twice; a person not here is tried whole, as before. Review
        # 2026-12-11 item 5: a Plex hiccup part way through left the rest unbacked-up till the next night)
        partial = {}
        with self._lock:
            only_of = dict((self.state.get("retry") or {}).get("lists") or {}) if retry_of else {}
        try:
            for uid, name in who:
                with self._lock:
                    self.job["now"] = uid
                rec = {"at": time.time(), "name": name}
                only = only_of.get(uid)
                try:
                    rec.update(ok=True, **self.backup_person(uid, name, only))
                    print(f"Playlist backups: {name}: {rec['playlists']} playlists ({rec['songs']} songs)"
                          + (" (those that failed before)" if only is not None else ""), flush=True)
                    if only is not None:
                        # (the night's record, with these added: the others were backed up earlier that night)
                        with self._lock:
                            before = self.state["people"].get(uid) or {}
                        for k in ("playlists", "songs", "skipped"):
                            rec[k] += before.get(k) or 0
                    if rec["failed"]:
                        # (some backed up, one or more not: said where the owner looks (Settings › Playlist
                        # Backups), shown as a failure, and those are tried again later (just those: the others'
                        # files aren't made a second time). Audit 2026-12-11, item 34)
                        bad = rec["failed"]
                        failed.append(uid)
                        partial[uid] = [x["id"] for x in bad]
                        rec.update(ok=False, error=f"{rec['playlists']} playlist{'' if rec['playlists'] == 1 else 's'} "
                                   f"backed up ({rec['songs']} songs), but not "
                                   + ", ".join(f"“{x['title']}”" for x in bad[:3])
                                   + (f" and {len(bad) - 3} more" if len(bad) > 3 else "")
                                   + f": {bad[0]['error']}")
                except Exception as e:  # (one person going wrong doesn't stop the others)
                    msg = str(e) if isinstance(e, (BackupError, OSError)) or e.__class__.__name__ == "PlexError" else repr(e)
                    if isinstance(e, OSError) and e.filename:
                        msg = f"{e.strerror}: {e.filename}"
                    elif getattr(e, "status", None) in (401, 403):
                        msg = "Plex refused their access (it may have ended: they'd sign in to StormAmp again)"
                    rec.update(ok=False, error=msg)
                    failed.append(uid)
                    if only is not None:
                        partial[uid] = list(only)       # (still just those next time)
                    print(f"Playlist backups: {name}: failed: {msg}", flush=True)
                    if not isinstance(e, (BackupError, OSError)):
                        traceback.print_exc()
                with self._lock:
                    self.state["people"][uid] = rec
                    self.job["done"].append(uid)
                    self._save()
        finally:
            with self._lock:
                try:
                    if nightly and retry_of:
                        # (a retry never marks the night done: one that ended after midnight marked the new day,
                        # and that day's run wasn't made for anyone - review 2026-11-27)
                        self._retry_after(retry_of, failed, partial)
                        self._save()
                    elif nightly:
                        day = began or datetime.now().strftime("%Y-%m-%d")
                        self.state["lastRun"] = day
                        self._retry_after(day, failed, partial)
                        self._save()
                finally:                # (2026-11-20: even if that couldn't be written, or no backup ran again until a restart)
                    self.job = None

    def _retry_after(self, day, failed, partial=None):
        """(Under the lock.) The night's run is over: those it failed for are tried again later (RETRY); for those in
        `partial` ({uid: [playlist id]}), just those playlists."""
        r = self.state.get("retry") or {}
        if not failed:
            self.state.pop("retry", None)
            return
        tries = (r.get("tries") or 0) + 1 if r.get("day") == day else 1
        wait = RETRY[tries - 1] if tries <= len(RETRY) else None
        self.state["retry"] = {"day": day, "tries": tries, "at": time.time() + wait if wait else None, "uids": failed}
        if partial:
            self.state["retry"]["lists"] = {u: v for u, v in partial.items() if u in failed}
        print(f"Playlist backups: {len(failed)} failed" + (f", tried again in {wait // 60} minutes" if wait
                                                            else ", not tried again until tomorrow"), flush=True)

    def nightly(self, now):
        c = self.cfg()
        if not (c.get("on") and c.get("csv") and c.get("m3u") and now.hour >= HOUR) or self.job:
            return
        today = now.strftime("%Y-%m-%d")
        if self.state.get("lastRun") != today:
            try:
                self.run()
            except BackupError:
                self.state["lastRun"] = today   # (no one: nothing to do today)
            return
        r = self.state.get("retry") or {}
        if r.get("day") == today and r.get("at") is not None and now.timestamp() >= r["at"]:
            try:
                self.run(r.get("uids") or [], retry=True)
            except BackupError:                 # (none of them backed up any more)
                with self._lock:
                    self.state.pop("retry", None)
                    self._save()

    def watch(self):
        while True:
            time.sleep(60)
            try:
                self.nightly(datetime.now())
            except Exception:
                traceback.print_exc()

    def view(self):
        """For the owner: who's backed up, and how each last went."""
        with self._lock:
            job = dict(self.job) if self.job else None
            ppl = self.state["people"]
            return {"job": job, "lastRun": self.state.get("lastRun"),
                    "people": [{"uid": u, "name": n, "folder": folder_part(n, u), "last": ppl.get(u)}
                               for u, n in self.people()]}
