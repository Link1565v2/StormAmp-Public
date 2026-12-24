"""Find Missing Songs (2026-12-18): for a sync into Plex - a playlist brought back from a service ("from:<service
playlist id>", downsync.py) or one synced both ways ("both:<link id>", twoway.py) - the songs the library hasn't got
are looked for on Tidal or YouTube Music after each sync, so they can come into Plex and go in the playlist at a
later sync, in their places. Any service: Spotify's songs especially, which can't be downloaded from Spotify itself.

What downloads by itself (the user's rule, 18 Dec 2026: "exact would be a tidal song in a tidal playlist being
downloaded from tidal"): only the playlist's OWN song from its own service - a Tidal playlist's song with Tidarr,
a YouTube Music playlist's song (that same video) with yt-dlp. Everything found on another service - every
Spotify song, a Tidal song found on YouTube Music - is only offered ("found", with Download on the page:
download_found) and goes nowhere until the person presses it.

Each playlist has its own choice (the service's cfg "findMissing": {"from:<id>" | "both:<id>": source}), Off unless
the person turns it on:
- "tidal": looked up on Tidal and downloaded with Tidarr (needs tidal.download, Tidarr set up, and the owner signed
  in to Tidal for the lookups; a Tidal playlist's own songs need no lookup);
- "ytm": looked up on YouTube Music and downloaded with yt-dlp (needs ytm.download and yt-dlp; a YouTube Music
  playlist's own songs need no lookup);
- "tidal-ytm": Tidal first, then YouTube Music for what Tidal hasn't got.
Only for those allowed to download (Settings › People): nobody is given a grant here. Asked again at every run,
so a grant taken away stops it.

As strict as the syncs: only a song the sync's own matcher says is ✗ not in the library is looked for (never one
to review). On another service only a sure match is offered - artist, title, album and length, as the copies to
Tidal match songs (tidal.choose: "auto"); one only maybe found is listed (unsure), with no Download. One whose found
version is in the library under its other tags is never downloaded.

No downloads twice: a song sent already and still on its way is skipped, and one not found or unsure is looked
for again only after AGAIN_AFTER (a service may add it). One sent but never arrived is tried again after
QUEUED_FOR. Tidarr and yt-dlp also leave out what they have queued or downloaded before.

Kept in <the service's state file>-find.json: {"songs": {service song id: {"result": "queued" | "found" |
"notfound" | "unsure" | "arrived" | "inlibrary", "src", "id", "tags" (found), "at", "key"}}, "runs": {key: the last
run's summary}}.
"""
import threading
import time
import traceback

import jsonstore

app = None                  # app.py (set by musicservices, as it's set itself)
SOURCES = {"tidal": ("tidal",), "ytm": ("ytm",), "tidal-ytm": ("tidal", "ytm")}
NAMES = {"tidal": "Tidal", "ytm": "YouTube Music"}
TOOLS = {"tidal": "Tidarr", "ytm": "yt-dlp"}
MOST = 40                   # songs looked up for one playlist in one run (the rest at its next sync)
AGAIN_AFTER = 7 * 86400     # s before a song not found (or only maybe) is looked for again
QUEUED_FOR = 3 * 86400      # s before a song sent to download that never came is tried again
KEEP_SONGS = 5000           # songs remembered at most
SHOW_SONGS = 100            # songs listed in a run's summary, at most
BUSY_WAIT = 1800            # s a run waits for a sync of this service to finish before it writes


def own(src, svc_key):
    """The playlist's own service: its songs are downloaded as they are, by themselves (the only ones that are)."""
    return src == svc_key and src in ("tidal", "ytm")


def key_ok(key):
    if not isinstance(key, str) or ":" not in key:
        return False
    where, _, pid = key.partition(":")
    return where in ("from", "both") and 0 < len(pid) <= 64 and all(c.isalnum() or c in "_-" for c in pid)


class FindMissing:
    def __init__(self, path, svc):
        self.path, self.svc = path, svc
        self._lock = threading.RLock()      # the state
        self._run_lock = threading.Lock()   # one run at a time
        self.pending = []                   # keys asked for while one runs
        self.running = False
        self.progress = None                # {"title", "index", "count", "done", "total"} while one runs
        self.last = None                    # how the last run ended (Activity)
        s = jsonstore.load(path, {})
        s.setdefault("songs", {})
        s.setdefault("runs", {})
        self.state = s

    @property
    def uid(self):
        return self.svc.uid or app.OWNER

    def save(self):
        with self._lock:
            jsonstore.save(self.path, None, text=jsonstore.dumps(self.state))

    # ------------------------------------------------------------ the choices
    def settings(self):
        c = self.svc.cfg().get("findMissing")
        return {k: v for k, v in (c or {}).items() if key_ok(k) and v in SOURCES} if isinstance(c, dict) else {}

    def sources(self):
        """{"tidal": bool, "ytm": bool}: what this person may find and download with now."""
        return app.find_sources(self.uid, self.svc)

    def choices(self):
        """The sources this person may choose, in the page's order."""
        ok = self.sources()
        return [s for s in ("tidal-ytm", "tidal", "ytm") if all(ok.get(x) for x in SOURCES[s])]

    def _exists(self, key):
        where, _, pid = key.partition(":")
        if where == "from":
            return pid in self.svc.down.chosen()
        return pid in self.svc.both.links

    def _paused(self, key):
        """Why nothing is looked for or downloaded for this one: its sync into someone else's playlist is paused."""
        where, _, pid = key.partition(":")
        p = (self.svc.down if where == "from" else self.svc.both).paused(pid)
        return p["why"] if p else None

    def set(self, key, source):
        """Turn it on for one playlist with a source, or off (source None)."""
        if not key_ok(key):
            raise app.ApiError(400, "Which playlist?")
        if source is not None and source not in SOURCES:
            raise app.ApiError(400, "Find them where?")
        if source is not None:
            if source not in self.choices():
                raise app.ApiError(403, "The owner hasn't let you download from there (Settings › People)")
            if not self._exists(key):
                raise app.ApiError(400, "Sync that playlist into Plex first")
            if self._paused(key):
                raise app.ApiError(403, self._paused(key))
        c = dict(self.settings())
        if source is None:
            c.pop(key, None)
        else:
            c[key] = source
        self.svc.save(findMissing=c)
        return self.status()

    def status(self):
        st = self.settings()
        return {"settings": st, "choices": self.choices(), "running": self.running, "progress": self.progress,
                "runs": {k: v for k, v in self.state["runs"].items() if k in st or (v or {}).get("at", 0) > time.time() - 86400}}

    # ------------------------------------------------------------ running
    def after_sync(self, where, ids, why="sync"):
        """A sync into Plex has just run for these: look for their missing songs, for each that has it on."""
        st = self.settings()
        keys = [f"{where}:{i}" for i in ids if f"{where}:{i}" in st]
        if keys:
            self.start(keys, why)

    def start(self, keys, why="asked"):
        """Look now (in a thread of its own); one asked for while a run is going is done after it."""
        with self._run_lock:
            for k in keys:
                if k not in self.pending:
                    self.pending.append(k)
            if self.running:
                return {"started": False, "queued": True}
            self.running = True
        threading.Thread(target=self._loop, args=(why,), daemon=True).start()
        return {"started": True}

    def _loop(self, why):
        done, total = [], {}
        error = None
        try:
            while True:
                with self._run_lock:
                    if not self.pending:
                        break
                    key = self.pending.pop(0)
                try:
                    s = self.run_one(key)
                    done.append(key)
                    for k in ("found", "queued", "notFound", "unsure", "added", "inLibrary", "deleted"):
                        total[k] = total.get(k, 0) + (s.get(k) or 0)
                    if s.get("error"):
                        error = s["error"]
                except Exception as e:      # noqa: BLE001 (one playlist going wrong doesn't stop the rest)
                    traceback.print_exc()
                    error = str(e)
        finally:
            with self._run_lock:
                self.running, self.progress = False, None
            self.last = {"at": time.time(), "count": len(done), "error": error, **total}
            who = "" if self.uid == app.OWNER else f" for {self.uid}"
            print(f"{self.svc.name} find missing{who} ({why}): {len(done)} playlist(s), "
                  + ", ".join(f"{v} {k}" for k, v in total.items() if v) + (f": {error}" if error else ""), flush=True)

    def _busy(self):
        s = self.svc
        return bool(getattr(s, "all_running", False) or s.syncing or (s.backup and s.backup.running) or (s.down and s.down.running)
                    or (getattr(s, "both", None) and s.both.running))

    def _wait_quiet(self):
        """Until no sync of this service runs (one that's just finished is still ending as this starts)."""
        end = time.time() + BUSY_WAIT
        while self._busy() and time.time() < end:
            time.sleep(1)
        return not self._busy()

    def _missing(self, where, pid):
        """(title, [{sid, title, artist, album, duration}] ✗ not in the library, {sids in Plex now})."""
        lib = app.sync_library(self.svc.uid)
        if where == "from":
            seen = getattr(self.svc.down, "seen", {}).get(pid)
            if seen is None:                    # (nothing from a sync since the start: read now)
                d = self.svc.down.songs(pid)
                seen = {"name": d["name"], "rows": [{"sid": s["id"], **{k: s.get(k) for k in ("title", "artist", "album", "duration")},
                                                     "state": s["state"]} for s in d["songs"]]}
            miss = [r for r in seen["rows"] if r["state"] == "none"]
            have = {r["sid"] for r in seen["rows"] if r["state"] in ("in", "dupe")}
            return seen.get("name") or "", miss, have
        L = self.svc.both._get(pid)
        paired = self.svc.down._paired(lib)
        # (only on the service at the last sync, and still not in the library by the matcher now)
        miss = [{"sid": s["sid"], **{k: s.get(k) for k in ("title", "artist", "album", "duration")}}
                for s in L.get("svcOnly") or [] if s.get("sid") and s.get("why") == "none"
                and self.svc.down.match({"ratingKey": s["sid"], **{k: s.get(k) for k in ("title", "artist", "album", "duration")}},
                                        lib, paired)["state"] == "none"]
        have = {p[1] for p in L.get("base") or [] if isinstance(p, list) and len(p) == 2 and p[0] and p[1]}
        return L.get("name") or "", miss, have

    def run_one(self, key):
        """Look for one playlist's missing songs, and send the sure ones to download: its summary."""
        now = time.time()
        where, _, pid = key.partition(":")
        source = self.settings().get(key)
        sv = self.svc
        summary = {"at": now, "source": source, "looked": 0, "found": 0, "queued": 0, "already": 0, "notFound": 0,
                   "unsure": 0, "inLibrary": 0, "onTheWay": 0, "left": 0, "added": 0, "errors": 0, "error": None, "own": 0,
                   "found_on": {}, "deleted": 0, "songs": []}
        if not source:
            return summary
        if not self._exists(key):
            summary["error"] = "That playlist isn't synced into Plex any more"
            return self._keep(key, summary)
        if self._paused(key):
            summary["error"] = self._paused(key)
            return self._keep(key, summary)
        ok = self.sources()
        use = [s for s in SOURCES[source] if ok.get(s)]
        if not use:
            summary["error"] = ("The owner hasn't let you download from "
                                + " or ".join(NAMES[s] for s in SOURCES[source]) + " (Settings › People), so nothing was looked for")
            return self._keep(key, summary)
        name, miss, have = self._missing(where, pid)
        self.progress = {"title": name, "index": 0, "count": 1, "done": 0, "total": len(miss)}
        songs = self.state["songs"]
        # (sent before, and in Plex now: downloaded and added)
        for sid in have:
            r = songs.get(sid)
            if r and r.get("result") == "queued" and r.get("key") == key:
                r.update(result="arrived", arrivedAt=now)
                summary["added"] += 1
        rec = (sv.down.state["playlists"].get(pid) if where == "from" else sv.both.links.get(pid)) or {}
        getting = set(rec.get("getting") or [])
        lib = app.sync_library(self.svc.uid)
        batch = {"tidal": [], "ytm": []}
        shown = summary["songs"]
        for n, s in enumerate(miss):
            self.progress["done"] = n
            sid = s["sid"]
            brief = {"sid": sid, "title": s.get("title") or "", "artist": s.get("artist") or ""}
            # (deleted from the library by the owner: never downloaded again by itself, 19 Dec 2026 - deleted.py)
            if hasattr(app, "deleted_blocks") and app.deleted_blocks(sv.key, sid, s):
                summary["deleted"] += 1
                shown.append({**brief, "result": "deleted"})
                continue
            r = songs.get(sid) or {}
            res = r.get("result")
            if sid in getting or (res == "queued" and now - (r.get("at") or 0) < QUEUED_FOR):
                summary["onTheWay"] += 1
                shown.append({**brief, "result": "queued", "src": r.get("src")})
                continue
            if res in ("notfound", "unsure") and now - (r.get("at") or 0) < AGAIN_AFTER:
                summary["notFound" if res == "notfound" else "unsure"] += 1
                shown.append({**brief, "result": res, "at": r.get("at")})
                continue
            # (audit 18 Dec: whichever playlist it was found for - the record's "key" is only the last one that looked.
            # A song missing from two playlists was looked up again by each at every sync, and see download_found)
            # (...but not when this playlist looks on its own service first and the other playlist didn't: its own song
            # still downloads by itself, as before - the review of this fix)
            if res == "found" and r.get("src") in use and now - (r.get("at") or 0) < AGAIN_AFTER \
                    and not any(own(x, sv.key) and app.find_id_ok(x, sid) for x in use[:use.index(r["src"])]):
                summary["found"] += 1           # (still offered: not looked up again)
                summary["found_on"][r["src"]] = summary["found_on"].get(r["src"], 0) + 1
                shown.append({**brief, "result": "found", "src": r["src"], "as": r.get("tags")})
                continue
            if summary["looked"] >= MOST:
                summary["left"] += 1
                continue
            summary["looked"] += 1
            hit, unsure, failed = None, False, None
            for src in use:
                if own(src, sv.key):    # (the service's own song: no lookup)
                    if app.find_id_ok(src, sid):
                        hit = {"src": src, "id": sid, "tags": {k: s.get(k) for k in ("title", "artist", "album", "duration")}}
                        break
                    continue
                try:
                    f = app.find_missing_on(src, s)
                except app.ApiError as e:
                    failed = str(e)
                    continue
                if f.get("status") == "auto" and f.get("id"):
                    hit = {"src": src, "id": str(f["id"]), "tags": f.get("tags") or {}}
                    break
                unsure = unsure or f.get("status") == "review"
            if hit and hit["tags"].get("title") and app.in_library(lib, hit["tags"]):
                # (the version found is in the library under its own tags: never downloaded again. Not put in either:
                # that's for the person to choose, as one to review)
                songs[sid] = {"result": "inlibrary", "src": hit["src"], "id": hit["id"], "at": now, "key": key}
                summary["inLibrary"] += 1
                shown.append({**brief, "result": "inlibrary", "src": hit["src"]})
                continue
            if hit and own(hit["src"], sv.key):     # (its own song from its own service: downloaded by itself)
                summary["own"] += 1
                batch[hit["src"]].append({**hit, "sid": sid, "brief": brief})
                continue
            if hit:                                 # (on another service: offered, never downloaded by itself)
                songs[sid] = {"result": "found", "src": hit["src"], "id": hit["id"], "tags": hit["tags"], "at": now, "key": key}
                summary["found"] += 1
                summary["found_on"][hit["src"]] = summary["found_on"].get(hit["src"], 0) + 1
                shown.append({**brief, "result": "found", "src": hit["src"], "as": hit["tags"]})
                continue
            if failed and not unsure:
                summary["errors"] += 1          # (looked for again next time: not taken for "not found")
                summary["error"] = failed
                shown.append({**brief, "result": "error"})
                continue
            res = "unsure" if unsure else "notfound"
            songs[sid] = {"result": res, "at": now, "key": key}
            summary["notFound" if res == "notfound" else "unsure"] += 1
            shown.append({**brief, "result": res, "at": now})
        if batch["tidal"] or batch["ytm"]:
            # (written once no sync of this service runs: never alongside one)
            if not self._wait_quiet():
                summary["error"] = f"A {sv.name} sync was still running: its songs are sent at the next one"
                return self._keep(key, summary)
            self._send(key, where, pid, batch, summary, now)
        self.progress["done"] = len(miss)
        return self._keep(key, summary)

    def _send(self, key, where, pid, batch, summary, now):
        sv, songs, shown = self.svc, self.state["songs"], summary["songs"]
        sent, fetched = [], {}
        for src in ("tidal", "ytm"):
            hits = batch[src]
            if not hits:
                continue
            try:
                r = app.find_download(src, [h["id"] for h in hits] if src == "tidal" else
                                      [{"id": h["id"], **{k: h["tags"].get(k) for k in ("title", "artist", "album", "duration")}}
                                       for h in hits], self.uid)
            except app.ApiError as e:
                summary["error"] = f"{TOOLS[src]}: {e}"
                for h in hits:
                    shown.append({**h["brief"], "result": "error", "src": src})
                continue
            summary["queued"] += r.get("queued") or 0
            summary["already"] += r.get("already") or 0
            skip = set(r.get("skip") or ())      # (downloaded before, or refused: not coming)
            for h in hits:
                if h["id"] in skip:
                    shown.append({**h["brief"], "result": "before", "src": src})
                    continue
                songs[h["sid"]] = {"result": "queued", "src": src, "id": h["id"], "at": now, "key": key}
                shown.append({**h["brief"], "result": "queued", "src": src})
                sent.append(h["sid"])
                t = h["tags"]
                # (the tags the file is filed with: the sync's same strict matcher looks for those too. yt-dlp files an
                # album-less song under its own title)
                if not (src == "tidal" and own(src, sv.key)):
                    fetched[h["sid"]] = {**t, "album": t.get("album") or (t.get("title") if src == "ytm" else "")}
        if fetched:
            sv.down.note_fetched(fetched)
        if sent:
            try:
                (sv.down if where == "from" else sv.both).wait_for_downloads(pid, sent)
            except app.ApiError:
                pass                # (no longer synced: it goes in once it is)

    def download_found(self, key, sids):
        """Download songs found on another service (offered, never downloaded by themselves), as the person presses
        Download: {"queued", "already", "skipped"}. Each is checked again first: still offered, in this playlist and
        still ✗ not in the library by the sync's matcher, from a service they may still download from."""
        if not key_ok(key) or not self._exists(key):
            raise app.ApiError(400, "That playlist isn't synced into Plex any more")
        if self._paused(key):
            raise app.ApiError(403, self._paused(key))
        if not isinstance(sids, list) or not sids or len(sids) > 200 or not all(isinstance(x, str) for x in sids):
            raise app.ApiError(400, "Which songs?")
        if self._busy():
            raise app.ApiError(409, f"A {self.svc.name} sync is running: try again once it's done")
        where, _, pid = key.partition(":")
        ok, songs, now = self.sources(), self.state["songs"], time.time()
        _, miss, _ = self._missing(where, pid)
        still = {s["sid"]: s for s in miss}
        batch, skipped = {"tidal": [], "ytm": []}, 0
        for sid in dict.fromkeys(sids):
            r = songs.get(sid) or {}
            # (audit 18 Dec: not asked which playlist it was found for: one missing from two playlists is offered on
            # both, and Download did nothing on the one that hadn't looked last. Still missing from THIS one: `still`)
            if r.get("result") != "found" or not r.get("id") or not isinstance(r.get("tags"), dict) \
                    or not ok.get(r.get("src")) or sid not in still \
                    or r.get("src") not in SOURCES.get(self.settings().get(key), ()):   # (a source this playlist looks on)
                skipped += 1
                continue
            if r["tags"].get("title") and app.in_library(app.sync_library(self.svc.uid), r["tags"]):
                skipped += 1            # (its version is in the library by now: never downloaded again)
                continue
            s = still[sid]
            batch[r["src"]].append({"src": r["src"], "id": r["id"], "tags": r["tags"], "sid": sid,
                                    "brief": {"sid": sid, "title": s.get("title") or "", "artist": s.get("artist") or ""}})
        if not batch["tidal"] and not batch["ytm"]:
            return {"queued": 0, "already": 0, "skipped": skipped}
        if hasattr(app, "deleted_allow"):       # (asked for by hand: one deleted from the library may come back)
            app.deleted_allow(self.svc.key, [still[h["sid"]] for b in batch.values() for h in b])
        out = {"queued": 0, "already": 0, "songs": [], "error": None}
        self._send(key, where, pid, batch, out, now)
        with self._lock:                # (the playlist's last run says so too)
            run = self.state["runs"].get(key)
            if run:
                done = {x["sid"]: x for x in out["songs"]}
                run["songs"] = [{**x, **done[x["sid"]]} if x.get("sid") in done else x for x in run.get("songs") or []]
                for x in out["songs"]:
                    if x["result"] == "queued" and run.get("found"):
                        run["found"] -= 1
                        run["onTheWay"] = (run.get("onTheWay") or 0) + 1
                run["queued"] = (run.get("queued") or 0) + out["queued"]
        self.save()
        who = "" if self.uid == app.OWNER else f" for {self.uid}"
        print(f"{self.svc.name} find missing{who}: {sum(len(b) for b in batch.values())} found song(s) sent to download"
              + (f": {out['error']}" if out["error"] else ""), flush=True)
        if out["error"] and not out["queued"]:
            raise app.ApiError(502, out["error"])
        return {"queued": out["queued"], "already": out["already"], "skipped": skipped}

    def _keep(self, key, summary):
        summary["songs"] = summary["songs"][:SHOW_SONGS]
        with self._lock:
            was = self.state["runs"].get(key) or {}
            summary["addedAll"] = (was.get("addedAll") or 0) + summary["added"]
            self.state["runs"][key] = summary
            s = self.state["songs"]
            if len(s) > KEEP_SONGS:
                self.state["songs"] = dict(sorted(s.items(), key=lambda kv: kv[1].get("at") or 0)[-KEEP_SONGS:])
        self.save()
        return summary
