"""Tidal songs added to a Plex playlist (2026-11-28). StormAmp's playlists are Plex playlists, and Plex
can only hold songs in its library, so a Tidal song not in the library can't go in one straight away.
Adding one asks Tidarr to download it, and the song waits here, beside the playlist, at the place it
was put. Once Plex has it (the library read again, and the song surely matched, as Tidal's "you have it"
mark matches: app.in_library), it goes into the Plex playlist at that place, with the same checked
write as Apply (app.apply_changes: a snapshot first, read back after).

Why this is safe for the syncs: nothing waiting here is ever in Plex, and the syncs (the copies to the
services, the ones brought back, Both Ways) only read Plex, so they never see a waiting song: it can't
be taken for an addition or a removal, and it can't count against Both Ways' guard. When it arrives, it
is an ordinary Plex song added to the playlist, as if the person had added it themselves.

- No repeats: a song already in the playlist when it arrives (by the time it's matched, that's the same
  library song) isn't added again; the waiting one is just let go.
- Where it goes: after the song it was put after ("after": a library ratingKey, or "t:<Tidal id>" of
  another waiting one, followed back once that one is in, or on to its own place while it's still
  waiting). If that song has gone from the playlist, at the place it was put ("index"), or the end.
- Not to a playlist brought back from a service (downsync.py: the service is its master, so a song added
  in Plex would come off again at its next sync): the person is told to add it on the service instead.
- One shared with them to change ("edit" or "full"): written as its owner, the snapshot in theirs, as
  Apply does. Read only, or no longer shared: it waits with the reason, and isn't written (looked at again
  every HOLD, so it goes in soon after the share is put right). One added through a share that has ended is
  let go only when the playlist itself has gone, or its owner has (the server no longer shared with them at
  all, by plex.tv's own list: nobody is left who could see it; a sign-in that has merely ended keeps it, and it
  goes in once they sign in again); till then its owner sees it waiting, and can remove it.
- A download that goes wrong (audit 2026-11-30, 7): Tidarr's queue is looked at every LOOK while a Tidal song
  waits. One Tidarr says failed shows why ("dlError") and is asked for again after RETRY, app.TidarrGot.ASKS
  times in all (counted there, in its file: across restarts, and whoever asked). That is the only download ever
  asked for again by itself. One that has gone from Tidarr's list with nothing seen of how it went, and still
  isn't in the library after AGAIN, only says so: it may be downloaded and not matched, and a second copy is the
  owner's disk and a doubled song, so a person asks again (Download Again), not this.
- Its playlist deleted: its waiting songs are dropped, when the playlist's owner's Plex says it's gone (looked
  at every LOOK: gone_playlists), or at once when it's deleted here. Whoever added a waiting song can always
  remove it ("uid"), as can anyone who can change the playlist.
- One that hasn't come in after WAIT is marked late, never dropped: the page offers Remove. It's still
  looked for each time the library is read again.

YouTube Music songs (2026-11-28, app.ytm_wait_add) wait here the same way, downloaded with yt-dlp (ytdl.py)
instead of Tidarr: their "tid" is "y:<videoId>" (so a "t:" anchor to one is "t:y:<videoId>"), and they're
matched in the library as the Tidal ones are, by the title, artist, album and length they're tagged with.

Kept in tidal-waiting.json: {"items": [{"id", "uid", "pid", "tid", "title", "artist", "album",
"duration", "after", "index", "at", "error", "dlError", "asked"}], "got": {"<pid>:<tid>": ratingKey},
"names": {uid: [their Plex names]}} ("got": where the ones that came in went, for "t:" anchors; the last 500.
"names": who a playlist's owner is, kept from before their sign-in here ended: see _plex_as).
"""
import secrets
import threading
import time

import jsonstore

app = None                  # app.py (set by it)
WAIT = 2 * 86400            # s until a song not in yet is marked late
HOLD = 600                  # s before one that wasn't theirs to change (a share read-only, or ended) is looked at again
MOST = 200                  # waiting songs in one playlist, at most
LOOK = 300                  # s between looks at Tidarr's queue, while a Tidal song waits
RETRY = 1800                # s before a download Tidarr says failed is asked for again
AGAIN = 6 * 3600            # s before one gone from Tidarr's list, the song still not in the library, says it hasn't arrived


class TidalWait:
    def __init__(self, path):
        self.path = path
        self.lock = threading.RLock()
        self.state = jsonstore.load(path, {})
        self.state.setdefault("items", [])
        self.state.setdefault("got", {})
        self.seen = None        # the library read the last look was for
        self.held = {}          # waiting id -> when it was last found not theirs to change (looked at again after HOLD)
        self.looked = 0         # when Tidarr's queue was last looked at for the waiting songs
        self.gone = {}          # playlist id -> when its owner's Plex first said it isn't there (gone_playlists)

    def save(self):
        with self.lock:
            got = self.state["got"]
            if len(got) > 500:
                self.state["got"] = dict(list(got.items())[-500:])
            jsonstore.save(self.path, None, text=jsonstore.dumps(self.state))

    @property
    def items(self):
        return self.state["items"]

    def for_playlist(self, pid):
        with self.lock:
            return [dict(x) for x in self.items if x["pid"] == str(pid)]

    def add(self, uid, pid, t, after, index):
        """Keep this Tidal song (t: {"id", "title", "artist", "album", "duration"}) waiting for playlist pid."""
        pid, tid = str(pid), str(t["id"])
        with self.lock:
            mine = [x for x in self.items if x["pid"] == pid]
            if any(x["tid"] == tid for x in mine):
                raise app.ApiError(409, f"“{t['title']}” is already waiting to go in this playlist")
            if len(mine) >= MOST:
                raise app.ApiError(400, f"This playlist already has {MOST} Tidal songs waiting to download")
            x = {"id": secrets.token_hex(6), "uid": uid, "pid": pid, "tid": tid,
                 **{k: t.get(k) for k in ("title", "artist", "album", "duration")},
                 "after": after, "index": index, "at": time.time(), "error": None}
            # (someone else's, shared with them: if that ends, it isn't theirs to add to. And False, said outright,
            # for one that wasn't: their own playlist. One kept before this was said has no "shared" at all, and
            # whose playlist it is isn't known from it: see gone_playlists)
            x["shared"] = (app.shares.owner(pid) or True) if app.shares.mode(pid, uid) else False
            self.items.append(x)
            self.save()
            return dict(x)

    def remove(self, wid, pid):
        with self.lock:
            before = len(self.items)
            self.state["items"] = [x for x in self.items if not (x["id"] == wid and x["pid"] == str(pid))]
            if len(self.items) == before:
                raise app.ApiError(404, "That song isn't waiting any more: it may have just gone in")
            self.save()

    def drop_playlist(self, pid):
        with self.lock:
            self.state["items"] = [x for x in self.items if x["pid"] != str(pid)]
            self.save()

    def forget_plex(self, why):
        """Another Plex server: its playlist numbers are other playlists there (the old file kept as <file>.<why>)."""
        with self.lock:
            jsonstore.set_aside(self.path, why)
            self.state = {"items": [], "got": {}}
            self.save()

    # ------------------------------------------------------------ where it goes
    def anchor(self, x, rks):
        """The library ratingKey it goes after (None: at the start), or ("index", n) when its song has gone."""
        seen = set()
        while True:
            a = x.get("after")
            if a is None:
                return None
            a = str(a)
            if a.startswith("t:"):
                got = self.state["got"].get(f"{x['pid']}:{a[2:]}")
                if got and got in rks:
                    return got
                prev = next((y for y in self.items if y["pid"] == x["pid"] and y["tid"] == a[2:]), None)
                if prev and prev["id"] not in seen:
                    seen.add(prev["id"])
                    x = prev                    # (still waiting itself: where that one goes)
                    continue
                return ("index", x.get("index"))
            return a if a in rks else ("index", x.get("index"))

    @staticmethod
    def place(rks, anchor):
        """Where in the playlist's songs (rks) it goes."""
        if anchor is None:
            return 0
        if isinstance(anchor, tuple):
            n = anchor[1]
            return len(rks) if not isinstance(n, int) or n < 0 else min(n, len(rks))
        return rks.index(anchor) + 1

    # ------------------------------------------------------------ by itself
    def tick(self, force=False):
        """Each minute: once the library has been read again, put in the ones that have come in."""
        lib_at = app._lib.get("loadedAt")
        with self.lock:             # (ones that have left, whichever way, aren't kept track of any more)
            here = {x["id"] for x in self.items}
            for wid in [w for w in self.held if w not in here]:
                del self.held[wid]
        if not self.items or app.plex is None or not lib_at:
            return
        late = False
        now = time.time()
        with self.lock:
            for x in self.items:
                if now - x["at"] > WAIT and not x.get("late"):
                    x["late"] = True
                    late = True
        if late:
            self.save()
        if now - self.looked >= LOOK:
            self.looked = now
            try:
                self.gone_playlists()
                self.downloads(now)
            except Exception as e:      # (never stops the ones that have arrived going in)
                print(f"Tidal songs waiting: couldn't look at their downloads ({e})", flush=True)
        # (the library not read again since the last look: nothing new to find, unless one that wasn't theirs
        # to change is due another look. A held one doesn't count as unfinished: it kept the whole library being
        # gone over every minute for as long as it waited, audit 2026-11-30, 16)
        due = any(now - at >= HOLD for at in self.held.values())
        if lib_at == self.seen and not force and not due:
            return
        try:
            lib = app.library()
        except app.ApiError:
            return
        busy = False
        for x in list(self.items):
            rk = app.tidal_in_library(lib, x)
            if not rk:
                self.held.pop(x["id"], None)    # (no longer a song the library has: nothing to hold)
                continue
            if not force and now - self.held.get(x["id"], 0) < HOLD:
                continue            # (not theirs to change a moment ago: asked again once HOLD is up, not every minute)
            try:
                if not self._put(x, rk):
                    busy = True
            except Exception as e:     # (one going wrong: the others still go in, and it's tried again)
                with self.lock:
                    if x.get("error") != str(e)[:300]:     # (said once, not written and logged again every minute)
                        print(f"Tidal songs waiting: couldn't put {x.get('title')!r} in playlist {x['pid']} ({e})", flush=True)
                        x["error"] = str(e)[:300]
                        self.save()
                # (not theirs to change, as it's shared now: looked at again after HOLD, not every minute, and not
                # only when the library is next read - the share may be put right long before that)
                if isinstance(e, app.ApiError) and e.status == 403:
                    self.held[x["id"]] = now
                else:
                    busy = True
        if not busy:
            self.seen = lib_at

    def downloads(self, now=None):
        """How Tidarr is getting on with the Tidal songs waiting (see the top of this file): why one failed is
        kept with it for the page, and one that failed, or vanished from Tidarr's list, is asked for again."""
        now = time.time() if now is None else now
        mine = [x for x in list(self.items) if not str(x["tid"]).startswith("y:")]
        if not mine or not app.tidarr_cfg().get("key"):
            return
        try:
            q = app.tidarr_client().queue(timeout=5)    # (not long: the minute's other work waits behind this)
            lib = app.library()
        except Exception:               # (Tidarr or the library not answering: looked at again in LOOK)
            return
        app.tidarr_got.saw(q)
        most = app.TidarrGot.ASKS
        changed = False
        for x in mine:
            tid = x["tid"]
            st = (q.get(tid) or {}).get("state")
            rec = app.tidarr_got.of(tid) or {}      # (read afresh for each: the one before may just have asked for it)
            asks = app.tidarr_got.asks(tid)         # (every ask ever sent for it, answered or not: TidarrGot.count)
            said, ask = None, False
            if app.tidal_in_library(lib, x) or (st and st not in ("error", "finished")):
                pass                    # (here already, or on its way)
            elif st == "error" or (not st and rec.get("failed")):
                # the only one ever asked for again by itself: Tidarr said that download failed, so there's no
                # copy of it to double. tidarr_download counts the asks (TidarrGot, kept in its file: across
                # restarts, and whoever asked) and leaves it out as a repeat once there have been ASKS
                if asks >= most:
                    said = (f"Couldn't download it: Tidarr's download has failed {asks} times, so it isn't tried again by "
                            "itself. Download Again on the song's Tidal page asks once more")
                else:
                    said = "Couldn't download it: Tidarr's download failed. It's tried again soon"
                    ask = now - max(x.get("asked") or 0, rec.get("at") or x["at"]) >= RETRY
            elif st == "finished" or rec.get("done"):
                pass                    # (downloaded: Plex hasn't read it in yet. Not downloaded twice)
            elif now - (rec.get("at") or x["at"]) >= AGAIN:
                # Gone from Tidarr's list with nothing seen of how it went (or kept from before that was noted).
                # It may well be downloaded, under a name the library's song isn't matched by, so it is NOT
                # asked for again here: the first try did, every AGAIN, and for every such song as soon as it
                # was installed (its review, 30 Nov). It says so, and a person decides.
                said = ("The download hasn't arrived, and Tidarr doesn't list it any more. If the song isn't in "
                        "the library, Download Again on its Tidal page asks for it once more")
            if ask and app.may(x["uid"], "tidal.download"):
                try:
                    dl = app.tidarr_download([{"kind": "track", "id": tid}], by=x["uid"])
                    if dl.get("queued"):
                        print(f"Tidal songs waiting: {x.get('title')!r} failed in Tidarr, asked for again ({asks + 1} of {most})", flush=True)
                except app.ApiError as e:
                    print(f"Tidal songs waiting: couldn't ask Tidarr for {x.get('title')!r} again ({e})", flush=True)
                with self.lock:         # (when it was last tried from here, so a Tidarr that refuses isn't asked every LOOK)
                    x["asked"] = now
                changed = True
            if x.get("dlError") != said:
                with self.lock:
                    x["dlError"] = said
                changed = True
        if changed:
            self.save()

    def gone_playlists(self):
        """Drop the songs waiting for a playlist that has been deleted: its owner's Plex says it isn't there (a
        404; anything else, Plex not answering or its owner not reachable, keeps them). Without this one whose
        download never arrived waited for a playlist nobody could open, so nobody could remove it.

        Only on solid ground, since this takes away every song waiting for the playlist, its owner's too:
        - whose playlist it is must be KNOWN: kept with the song when it was added through a share ("shared": their
          id); or the share's own record, while it's shared with the adder; or the adder, when the song says
          outright that it was added to a playlist of their own ("shared": False). A song from before that was
          said has no "shared" at all: it may have been added through a share since ended, and then the adder's
          own Plex has no such playlist, which read as "gone" and dropped a playlist that was there (second
          review, 30 Nov). Not known: never dropped by this.
        - and that Plex must have said so twice, at looks at least HOLD apart, with nothing else in between."""
        owners, now = {}, time.time()
        for x in list(self.items):
            if isinstance(x.get("shared"), str):
                owner = x["shared"]
            elif app.shares.mode(x["pid"], x["uid"]):
                owner = app.shares.owner(x["pid"])
            else:
                owner = x["uid"] if x.get("shared") is False else None
            if owner:
                owners.setdefault(x["pid"], owner)
        self.gone = {pid: at for pid, at in self.gone.items() if pid in owners}
        for pid, owner in owners.items():
            try:
                px = self._plex_as(None, owner)
                if px is None:
                    continue
                px.playlist(pid)
                self.gone.pop(pid, None)        # (it's there)
            except app.PlexError as e:
                if e.status != 404:
                    self.gone.pop(pid, None)    # (not answering: says nothing either way, and the count starts again)
                elif now - self.gone.setdefault(pid, now) >= HOLD:
                    print(f"Tidal songs waiting: playlist {pid} has gone, so the songs waiting for it are let go", flush=True)
                    self.drop_playlist(pid)
                    self.gone.pop(pid, None)
            except Exception:
                self.gone.pop(pid, None)

    def _plex_as(self, x, owner):
        """app.plex_for(owner), for putting x in their playlist (x None: only to look at it). When it says their
        access has ended (a 401): x is let go (None is handed back) only if this server is no longer shared with
        them at all, by plex.tv's own list of who it's shared with (app.person_gone) - then their playlists can't
        be reached again, and nobody is left who could see the song waiting or remove it (audit 2026-11-30, 16).
        Anything less keeps it, looked at again each HOLD: plex_for says the same 401 for a sign-in that couldn't
        be read just now, and for a music library added that isn't shared with them yet, and it signs them out
        here either way - so who they are is kept here (state "names") before asking, to know them by in
        plex.tv's list afterwards. The first try let go on any 401 (its review, 30 Nov)."""
        known = self.state.setdefault("names", {})
        if owner != app.OWNER and not known.get(owner):
            names = sorted(app._names_of(app.users.username(owner), app.users.name(owner)))
            if names:
                with self.lock:
                    known[owner] = names
                    self.save()
        try:
            return app.plex_for(owner)
        except app.ApiError as e:
            if e.status != 401:
                raise
        if not app.person_gone(owner, known.get(owner)):
            raise app.ApiError(403, "The playlist's owner isn't signed in to StormAmp just now: it goes in once they are")
        if x is not None:
            print(f"Tidal songs waiting: this server isn't shared with {owner} any more, so {x.get('title')!r} "
                  f"(waiting for their playlist {x['pid']}) is let go", flush=True)
            with self.lock:
                self.state["items"] = [y for y in self.items if y["id"] != x["id"]]
                self.save()
        return None

    def _put(self, x, rk):
        """Put it in its playlist now. False: not now (a sync is going), try again next minute."""
        uid, pid = x["uid"], x["pid"]
        mode = app.shares.mode(pid, uid)
        if mode == "read":
            raise app.ApiError(403, "It's shared with you to listen to now, not to change")
        if not mode and x.get("shared"):
            # (it was let go without a word: with no share it was looked for among the adder's own playlists, and
            # "not found" there was taken for a playlist deleted, audit 2026-11-29. Now it waits, saying why, where
            # the playlist's owner can see and remove it, and goes in if it's shared with them again; let go only
            # once the playlist itself has gone, by its owner's Plex saying so - never for the share being off, or
            # sharing being unreadable for a while)
            gone = False
            if isinstance(x["shared"], str):
                try:
                    theirs = self._plex_as(x, x["shared"])
                    if theirs is None:      # (the server no longer shared with its owner at all: let go)
                        return True
                    theirs.playlist(pid)
                except app.PlexError as e:
                    gone = e.status == 404
                except Exception:
                    pass
            if gone:
                print(f"Tidal songs waiting: playlist {pid} has gone, so {x.get('title')!r} is let go", flush=True)
                with self.lock:
                    self.state["items"] = [y for y in self.items if y["id"] != x["id"]]
                    self.save()
                return True
            raise app.ApiError(403, "This playlist isn't shared with you any more")
        owner = app.shares.owner(pid) if mode else uid
        if app.syncing_for(owner):
            return False
        if app.brought_back(pid, owner):
            raise app.ApiError(400, f"This playlist is brought back from {app.brought_back(pid, owner)} now: add the song there")
        px = self._plex_as(x, owner)
        if px is None:
            return True
        try:
            info = px.playlist(pid)
        except app.PlexError as e:
            if e.status == 404:
                print(f"Tidal songs waiting: playlist {pid} has gone, so {x.get('title')!r} is let go", flush=True)
                with self.lock:
                    self.state["items"] = [y for y in self.items if y["id"] != x["id"]]
                    self.save()
                return True
            raise
        live = px.playlist_items(pid)
        rks = [str(t["ratingKey"]) for t in live]
        if rk in rks:                   # (already in it: once only)
            print(f"Tidal songs waiting: {x.get('title')!r} is already in {info['title']!r}", flush=True)
        else:
            at = self.place(rks, self.anchor(x, set(rks)))
            desired = [{"itemId": t["itemId"], "ratingKey": t["ratingKey"]} for t in live]
            desired.insert(at, {"ratingKey": rk})
            r = app.apply_changes({"playlistId": pid, "title": info["title"], "desired": desired,
                                   "expected": [t["itemId"] for t in live]}, px, app.snapshot_dir(owner))
            if not r.get("verified"):
                raise app.ApiError(502, "Plex took it, but reading it back didn't match: tried again later")
            print(f"Tidal songs waiting: {x.get('title')!r} is in {info['title']!r} now (song {at + 1})", flush=True)
        with self.lock:
            self.state["got"][f"{pid}:{x['tid']}"] = rk
            self.state["items"] = [y for y in self.items if y["id"] != x["id"]]
            self.save()
        app.PL_SONGS.pop(pid, None)
        return True
