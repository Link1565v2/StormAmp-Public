"""Pay Back on Tidal (5 Dec 2026, the owner's, off until they turn it on): while the owner listens to a
library song in StormAmp, the same song plays on Tidal at the same time, muted, in a hidden Tidal web
player on the StormAmp PC. That is a real Tidal play, from the owner's own paid account, for a real
listen, so the artist is paid for songs downloaded with Tidarr and played from the library.

Who does what:
- The server (this) hears every play, pause and stop from the owner's players (/api/timeline, about
  every 10 s while playing) and turns them into one order: which Tidal song, and playing, paused or
  stopped. The Tidal song is the one the Tidal sync matched to the library song (tidal.Backup's
  matches: only a sure one, "auto" or the owner's own "manual"), looked up with the owner's Tidal
  sign-in the first time it's played.
- The helper (windows/TidalMirror, StormAmpTidal.exe, started by the tray app while the owner is
  signed in to the PC) asks for the order (a long poll), plays it in its hidden, muted WebView2
  window, and says how it went. It only ever talks to this server, on this PC, with the key in
  tidalmirror.key (the data folder, which only the owner's account can read).

Rules, so it only ever stands for a real listen:
- Only the owner's plays (it's the owner's Tidal), only songs with a sure Tidal match, only while a
  player is online and reporting. A play that stops reporting (closed, offline, out of range) counts
  as stopped after STALE seconds. Plays kept offline and sent later are never played back.
- It follows the player: a pause pauses it, a stop or a skip stops it, the next song replaces it.
  Two players at once: the one that started last is followed (another's ongoing song never takes it back).
- Tidal plays in one place at a time: when it stops this one to play on another device, this holds off
  (Mirror.hold) until the owner's Resume After time has passed (from the next StormAmp song), or they press
  Resume.

Stand-ins (the owner's choice, off unless they turn it on): a song with no sure Tidal match (none found,
or one waiting in Review) plays one of the same artist's songs instead: one from the same album if
Tidal has that album, else a different one of the artist's popular songs each time (StandIns). Only
when Tidal has exactly one artist of that name, so the wrong artist is never paid. A song the owner
left off Tidal (Skip) gets none.

Seen on Last.fm (the owner's choice, off until they give their Last.fm username): each play is checked against
the plays Tidal sends to their Last.fm (lastfmcheck.py), so they can see the plays really reached Tidal.
"""
import json
import os
import random
import re
import secrets
import threading
import time

from matcher import norm
import lastfmcheck
import tidal

STALE = 40         # s with no report from a playing player: taken as stopped (players report every 10 s)
HELPER_GONE = 70    # s with no word from the helper: shown as not running (it polls every POLL_WAIT s)
POLL_WAIT = 25      # s a poll waits for a new order before answering with the same one
RECENT = 30         # plays Settings shows
SUPPORTED = os.name == "nt"     # (its Tidal player, windows/TidalMirror, is a Windows program: never on a Linux server)
PLAYS_KEEP = 14 * 86400   # s the plays are kept (tidalmirror-plays.json), for Seen on Last.fm and its count
PLAYS_MOST = 3000
WEEK = 7 * 86400    # s of plays the Last.fm count covers, and that are checked
CHECK_EVERY = 120   # s between Last.fm checks (only while Settings is open, or Check Now)
# Live Check (7 Dec 2026, the owner's choice: "make sure Tidal is actually playing"): the helper says every BEAT s
# what Tidal's page is really doing; a play that isn't going on Tidal is tried once more, then the owner is told.
BEAT = 10           # s between the helper's beats (Program.cs Watch)
START_GRACE = 45    # s after a song starts (or plays again) before Tidal is expected to be playing it (the helper may
#                     reload the song's page once when Tidal didn't draw it: up to about 35 s)
LIVE_GRACE = 30     # s of Tidal not playing it, or its time not moving, before that's trouble
FINISH_NEAR = 20    # s from the song's end that Tidal's clock (beats are 10 s apart) must reach for "Finished" to be so
NOTIFY_GAP = 600    # s between "Not playing on Tidal" notifications
SIGNOUT_GAP = 86400  # s between "Signed out of Tidal" ones (once a day)
ADDRS_MOST = 40     # addresses Tidal's page sent to, kept to show (to find the one that reports plays)
COUNTS = 30         # s of a song on Tidal before a stream generally counts
# Tidal's page reporting its plays: what its sends to Tidal are called. Tidal doesn't publish this; these are the
# names its web player has used for its play events (an event batch, playback reports). A guess until a real play
# shows the addresses (Settings lists the ones seen)
REPORT_PATH = re.compile(r"/(event-batch|events?|report\w*|playback[\w-]*|play-?logs?|streams?)(/|$)", re.I)
LASTFM_USER = re.compile(r"[A-Za-z][A-Za-z0-9_-]{1,14}")   # (Last.fm's own rule for usernames)
KEEP = 6 * 3600     # s a stand-in lookup (an artist, an album's songs, the top songs) is kept before asking again


def _main_names(track):
    """The names to look the library song's artist up by on Tidal: the whole credit, the album artist, then the
    first name of a credit with guests ("A feat. B", "A, B"). (Not split at "&" or "and": "Florence & the Machine"
    must never become an artist called Florence.)"""
    whole = (track.get("artist") or "").strip()
    first = re.split(r"\s*(?:,|;|\bfeat\.?|\bft\.?|\bfeaturing\b)\s*", whole, maxsplit=1, flags=re.I)[0].strip()
    return [n for n in dict.fromkeys([whole, (track.get("albumArtist") or "").strip(), first])
            if n and norm(n) not in ("various artists", "various", "va", "unknown artist")]


class StandIns:
    """One of the same artist's songs on Tidal, for a library song with no sure Tidal match: a song from the same
    album if Tidal has it, else the artist's popular songs in turn (a different one each time). Only when Tidal has
    exactly one artist by that name."""

    def __init__(self, clock=time.time, rng=None):
        self._now = clock
        self._rng = rng or random.Random()
        self._lock = threading.Lock()
        self._kept = {}         # key -> (when, value)
        self._turn = {}         # artist id -> the next of their top songs

    def _cached(self, key, get):
        with self._lock:
            hit = self._kept.get(key)
            if hit and self._now() - hit[0] < KEEP:
                return hit[1]
        val = get()
        with self._lock:
            if len(self._kept) > 2000:
                self._kept.clear()
            self._kept[key] = (self._now(), val)
        return val

    def _artist(self, td, track):
        """(Tidal artist id, the name found) or (None, why not)."""
        for name in _main_names(track):
            ids = self._cached(("artist", norm(name)), lambda: sorted(
                {a["id"] for a in td.search_artists(name) if norm(a.get("name")) == norm(name)}))
            if len(ids) == 1:
                return ids[0], name
            if len(ids) > 1:
                return None, f"Tidal has more than one artist called {name}, so no stand-in"
        return None, "Tidal hasn't got this artist, so no stand-in"

    def pick(self, td, track):
        """(a Tidal track by the same artist, None) or (None, why not)."""
        aid, name = self._artist(td, track)
        if not aid:
            return None, name
        ok = lambda c: c.get("artistId") == aid and not c.get("atmos")     # (theirs, and in stereo)
        album = tidal.album_core(track.get("album") or "")
        if album:
            songs = self._cached(("album", aid, album), lambda: [
                c for c in td.tracks(td.search(f"{name} {track.get('album')}", limit=20))
                if tidal.album_core(c.get("album") or "") == album])
            songs = [c for c in songs if ok(c)]
            if songs:
                return self._rng.choice(songs), None
        top = [c for c in self._cached(("top", aid), lambda: td.top_tracks(aid)) if ok(c)]
        if not top:
            return None, f"Tidal has no songs by {name} to stand in"
        with self._lock:
            n = self._turn.get(aid)
            n = self._rng.randrange(len(top)) if n is None else n % len(top)
            self._turn[aid] = n + 1
        return top[n], None


RESUME_AFTER = 120  # min after Tidal was taken by another device before it's taken back (the owner can change it)
RESUME_MAX = 1440   # min; 0 = only when Resume is pressed
QUIET = 25         # s with no play report from the followed player before its Play On status is followed instead


def _same_device(a, b):
    """The same player: a page's play reports name its device ("abc123"), its Play On status the device and the tab
    ("abc123.4")."""
    return bool(a) and bool(b) and str(a).split(".", 1)[0] == str(b).split(".", 1)[0]


def _minutes(v):
    """The Resume After setting as whole minutes, 0 to RESUME_MAX (ValueError if it isn't a number)."""
    if isinstance(v, bool):
        raise ValueError("not a number")
    try:
        return max(0, min(RESUME_MAX, int(float(v))))
    except OverflowError:
        raise ValueError("not a number of minutes")


def _secs(ms):
    """A song's length in whole seconds (from Plex's milliseconds), or None."""
    return round(ms / 1000) if isinstance(ms, (int, float)) and not isinstance(ms, bool) and 0 < ms < 86400000 else None


def _seen_time(v):
    """A play's `seen` is the time of its Last.fm play (not False, "short" or None)."""
    return isinstance(v, int) and not isinstance(v, bool)


def _three(r):
    """resolve()'s answer as (tid, why, stand-in title)."""
    return (tuple(r) + (None,))[:3]


class Mirror:
    def __init__(self, data_dir, resolve, log=print, clock=time.time, lastfm_key=None, lastfm_get=None):
        """resolve(rk, track, slow) -> (tidal_id or None, why not or None), or (tidal_id, why the song itself
        isn't played, the stand-in's title) for a stand-in. slow=False: only what's known already (None, None
        when it would have to look); slow=True: may look it up on Tidal.
        lastfm_key() -> the Last.fm API key (Information Providers) or None; lastfm_get(url) -> JSON (tests)."""
        self.path = os.path.join(data_dir, "tidalmirror.json")
        self.plays_path = os.path.join(data_dir, "tidalmirror-plays.json")
        self._lastfm_key = lastfm_key or (lambda: None)
        self._lastfm_get = lastfm_get or lastfmcheck.http_get
        self._lf = {"checked": 0, "error": None, "busy": False}
        self.key_path = os.path.join(data_dir, "tidalmirror.key")
        self._resolve, self._log, self._now = resolve, log, clock
        self._cv = threading.Condition()
        self._saving = threading.Lock()     # (one _save at a time; never takes _cv, so it can be called under it)
        self.version = 0
        self.seq = 0
        self.target = None          # {seq, rk, dev, state, seen, pos, tid, why, title, artist}
        self.show = 0               # Show Tidal Window asks (the helper shows its window when this goes up)
        self.boot = secrets.token_hex(8)    # this server start: a helper that sees it change quits, for a fresh one
        self.helper = {}            # the helper's last word: {seen, state, msg, seq}
        self.plays = self._load_plays()  # what played on Tidal, newest first (see helper_says)
        self._play_of = {}          # seq -> its entry in `plays` (this run's), to keep how long it was heard
        self._playing_on = {}       # each player (device) -> (the song it's playing, when it last said so)
        self._looking = threading.Lock()
        self._beats = False         # the helper sends beats (an older one only says playing / paused)
        self._trouble = None        # {why, since, seq, told}: Tidal not playing along now (Live Check)
        self._alert = None          # {id, why, at}: the last "Not playing on Tidal" for the owner's phone
        self.addrs = {}             # "POST host/path" -> {n, at, status}: what Tidal's page sent (no contents)
        self.reported_at = None     # the last time Tidal's page sent what looks like its play report
        try:
            self.key()              # (made now, so the helper finds it before anyone opens Settings)
        except OSError as e:
            log(f"Pay Back on Tidal: couldn't make its key in {data_dir}: {e}")
        try:
            with open(self.path, encoding="utf-8") as f:
                saved = json.load(f)
            self.on, self.standin = bool(saved.get("on")) and SUPPORTED, bool(saved.get("standin"))
            self.held = saved.get("held") if isinstance(saved.get("held"), (int, float)) else None
            self.resume_after = _minutes(saved.get("resumeAfter", RESUME_AFTER))
            u = saved.get("lastfmUser")
            self.lastfm_user = u if isinstance(u, str) and LASTFM_USER.fullmatch(u) else None
            self.notify = saved.get("notify") is not False
            so = saved.get("signoutTold")
            self.signout_told = so if isinstance(so, (int, float)) and not isinstance(so, bool) else None
        except (OSError, ValueError, AttributeError):
            self.signout_told = None
            self.on = self.standin = False
            self.held = None
            self.resume_after = RESUME_AFTER
            self.lastfm_user = None
            self.notify = True
        # Held (5 Dec 2026, the owner's choice): Tidal was taken by another device (it plays in one place at a time),
        # so nothing plays here until resume_after minutes have passed since then (then the next StormAmp song takes
        # Tidal back) or the owner presses Resume. resume_after 0: only Resume. Counted in clock time, so it carries
        # over a restart.

    # ---- the key the helper proves itself with
    def key(self):
        """The helper's key: made the first time it's asked for, kept in the data folder."""
        try:
            with open(self.key_path, encoding="ascii") as f:
                k = f.read().strip()
            if len(k) >= 32:
                return k
        except OSError:
            pass
        k = secrets.token_urlsafe(32)
        tmp = self.key_path + ".tmp"
        with open(tmp, "w", encoding="ascii") as f:
            f.write(k)
        os.replace(tmp, self.key_path)
        return k

    def key_ok(self, given):
        return bool(given) and secrets.compare_digest(str(given).encode(), self.key().encode())

    # ---- the owner's switch
    def set_on(self, on):
        on = bool(on) and SUPPORTED
        with self._cv:
            self.on = on
            if not on:
                self.target = None
                self.held = None
            self._bump()
        self._save()

    def hold(self):
        """Tidal was taken by another device: hold off until Resume After has passed, or Resume."""
        with self._cv:
            if self.held is not None:
                return
            self.held = self._now()
            self._bump()
            after = self.resume_after
        try:
            self._save()
        except OSError as e:            # (held all the same; the helper's word isn't refused for it)
            self._log(f"Pay Back on Tidal: couldn't keep its settings: {e}")
        self._log("Pay Back on Tidal: Tidal is playing on another device, so it's held "
                  + (f"for {after} minutes, or " if after else "") + "until Resume is pressed")

    def resume(self):
        """Resume (Settings, the tray): play along again, from the song playing now. Whether it was held."""
        with self._cv:
            was = self.held is not None
            self.held = None
            self._bump()
        if was:
            self._save()
        return was

    def set_resume_after(self, minutes):
        """Resume After, in minutes (0: only Resume). ValueError if it isn't a number."""
        m = _minutes(minutes)
        with self._cv:
            self.resume_after = m
            self._bump()
        self._save()

    def set_notify(self, on):
        """Tell Me When It Stops: the owner's phone told when Tidal isn't playing along."""
        with self._cv:
            self.notify = bool(on)
            self._bump()
        self._save()

    def set_standin(self, on):
        """Stand-ins on or off (from the next song played)."""
        self.standin = bool(on)
        self._save()

    def _save(self):
        """Written whole, then put in place. One save at a time (the helper's "taken" and a Settings change can come
        together), each read under that lock so the last one written has everything, from a temp of its own; a
        file held open for a moment (Windows: a backup or virus check) is tried again. Audit 11 Dec 2026."""
        with self._saving:
            body = json.dumps({"on": self.on, "standin": self.standin, "held": self.held,
                               "resumeAfter": self.resume_after, "lastfmUser": self.lastfm_user, "notify": self.notify,
                               "signoutTold": self.signout_told})
            tmp = f"{self.path}.{os.getpid()}-{threading.get_ident()}.tmp"
            try:
                with open(tmp, "w", encoding="utf-8") as f:
                    f.write(body)
                for i in range(5):
                    try:
                        os.replace(tmp, self.path)
                        return
                    except PermissionError:
                        if i == 4:
                            raise
                        time.sleep(0.1 * (i + 1))
            finally:
                try:
                    os.remove(tmp)
                except OSError:
                    pass

    def _load_plays(self):
        try:
            with open(self.plays_path, encoding="utf-8") as f:
                got = json.load(f)
        except (OSError, ValueError):
            return []
        cut = self._now() - PLAYS_KEEP
        return [p for p in got if isinstance(p, dict) and isinstance(p.get("at"), (int, float)) and p["at"] >= cut
                ][:PLAYS_MOST] if isinstance(got, list) else []

    def _save_plays(self):
        """(under self._cv)"""
        cut = self._now() - PLAYS_KEEP
        self.plays = [p for p in self.plays if p["at"] >= cut][:PLAYS_MOST]
        tmp = self.plays_path + ".tmp"
        try:
            with open(tmp, "w", encoding="utf-8") as f:
                json.dump([{k: v for k, v in p.items() if k != "seq"} for p in self.plays], f)
            os.replace(tmp, self.plays_path)
        except OSError as e:
            self._log(f"Pay Back on Tidal: couldn't keep its list of plays: {e}")

    # ---- Seen on Last.fm (lastfmcheck.py)
    def set_lastfm_user(self, name):
        """The owner's Last.fm username ("" for none). ValueError if it can't be one."""
        name = str(name or "").strip()
        if name and not LASTFM_USER.fullmatch(name):
            raise ValueError("That isn't a Last.fm username (2 to 15 letters, numbers, - or _, starting with a letter)")
        with self._cv:
            if (name or None) != self.lastfm_user:
                self.lastfm_user = name or None
                self._lf.update(checked=0, error=None)
                for p in self.plays:            # (another account: checked afresh)
                    p.pop("seen", None)
                self._save_plays()
            self._bump()
        self._save()

    def check_lastfm(self, force=False):
        """Checks the plays against Last.fm in the background, if it's due (every CHECK_EVERY s while asked, or
        now with force). Whether a check started."""
        now = self._now()
        with self._cv:
            if not self.lastfm_user or self._lf["busy"] or (not force and now - self._lf["checked"] < CHECK_EVERY):
                return False
            open_ = [p for p in self.plays if p["at"] >= now - WEEK and p.get("started", True) and not _seen_time(p.get("seen"))]
            if not open_ and not force:
                return False
            self._lf["busy"] = True
        threading.Thread(target=self._check, daemon=True, name="tidal-mirror-lastfm").start()
        return True

    def _check(self):
        now = self._now()
        try:
            key, user = self._lastfm_key(), self.lastfm_user
            if not key:
                raise lastfmcheck.LastfmError("Add a Last.fm API key in Settings › Information Providers first")
            with self._cv:
                week = [p for p in self.plays if p["at"] >= now - WEEK and p.get("started", True)]
                since = min([p["at"] for p in week if not _seen_time(p.get("seen"))] or [now]) - lastfmcheck.EARLY
            got = lastfmcheck.fetch(user, key, since, now + 60, self._lastfm_get) if week else []
            with self._cv:
                if user == self.lastfm_user:
                    lastfmcheck.mark([p for p in self.plays if p["at"] >= since - lastfmcheck.LATE and p.get("started", True)],
                                     got, now)
                    self._save_plays()
                    self._lf.update(error=None)
        except lastfmcheck.LastfmError as e:
            with self._cv:
                new = self._lf["error"] != str(e)
                self._lf["error"] = str(e)
            if new:
                self._log(f"Pay Back on Tidal: Seen on Last.fm: {e}")
        except Exception as e:          # (never takes the server with it)
            with self._cv:
                self._lf["error"] = f"Couldn't check Last.fm: {e}"
        finally:
            with self._cv:
                self._lf.update(busy=False, checked=self._now())
                self._bump()

    def show_window(self):
        with self._cv:
            self.show += 1
            self._bump()

    def _bump(self):
        self.version += 1
        self._cv.notify_all()

    # ---- what the owner's players say (/api/timeline)
    def report(self, rk, state, pos_ms, dev, track, soft=False):
        """(see _report) Then Live Check: whether Tidal is playing along, as each report comes (every 10 s or so)."""
        self._report(rk, state, pos_ms, dev, track, soft)
        with self._cv:
            self._tick(self._now())

    def _report(self, rk, state, pos_ms, dev, track, soft=False):
        """A play, pause or stop from one of the owner's players. track: the library's song (title,
        artist, album, duration) or None if the library doesn't have it.
        soft: from the player's Play On status (/api/remote/state, every 15 s or so) rather than its play reports
        (/api/timeline). The play reports lead; the status only keeps the play going, and only follows the player
        on its own once that player's play reports have gone quiet (QUIET s): a page whose reports got stuck still
        has Tidal follow it (5 Dec 2026). It never takes over from another player that's playing. rk None (with
        "stopped"): whatever that player was playing."""
        if not self.on or state not in ("playing", "paused", "stopped"):
            return
        now = self._now()
        new = None
        with self._cv:
            if state == "playing":
                if self.held is not None and self.resume_after and now - self.held >= self.resume_after * 60:
                    self.held = None                    # (Resume After has passed: taking Tidal back)
                    self._bump()
                    self._save()
                    self._log("Pay Back on Tidal: playing along on Tidal again "
                              f"({self.resume_after} minutes after it was taken)")
            cur = self.target
            mine = cur is not None and _same_device(cur["dev"], dev)
            if rk is None:
                if state != "stopped" or not mine:
                    return
                rk = cur["rk"]
            if soft:
                live = cur is not None and cur["state"] != "stopped" and now - cur["seen"] <= STALE
                if live and not mine:
                    return
                if cur is not None and mine and now - cur.get("hard", 0) <= QUIET:
                    if cur["rk"] == rk and state == "playing" == cur["state"]:
                        cur["seen"] = now           # (the play reports are coming: the status only keeps it alive)
                    return
            same = cur is not None and cur["rk"] == rk and mine and cur["state"] != "stopped"
            if same and not soft:
                cur["hard"] = now
            key = str(dev).split(".", 1)[0]
            if state != "playing":
                self._playing_on.pop(key, None)     # (playing again after this is a start: it may take over)
            if state == "playing":
                if same:
                    self._playing_on[key] = (rk, now)
                    # (back after being out of reach for more than STALE s: the helper was told "stopped" and paused
                    # Tidal there. The same play, so it's told at once and resumes from where Tidal paused, with its
                    # moment to follow, rather than Live Check starting the song again from 0. Audit 11 Dec 2026)
                    back = cur["state"] == "playing" and now - cur["seen"] > STALE
                    cur["seen"], cur["pos"] = now, pos_ms
                    self._heard(cur)
                    if back:
                        cur["begun"] = now
                        self._bump()
                    if cur["state"] != "playing":
                        cur["state"] = "playing"
                        cur["begun"] = now          # (played again: Tidal is given a moment to follow)
                        self._bump()
                    return
                # Two players at once: the one that started last is followed. Another player's song that was
                # playing already (its next report of the same play) doesn't take Tidal back, or two players
                # would swap it at every report, restarting the song on Tidal each time (5 Dec 2026)
                was = self._playing_on.get(key)
                self._playing_on[key] = (rk, now)
                if len(self._playing_on) > 50:
                    self._playing_on = {k: v for k, v in self._playing_on.items() if now - v[1] <= STALE}
                followed_playing = (cur is not None and not mine and cur["state"] == "playing"
                                    and now - cur["seen"] <= STALE)
                if followed_playing and was and was[0] == rk and now - was[1] <= STALE:
                    return
                if track is None:
                    return
                self.seq += 1
                new = self.target = {"seq": self.seq, "rk": rk, "dev": dev, "state": "playing", "seen": now,
                                     "hard": 0 if soft else now, "begun": now, "retry": 0,
                                     "pos": pos_ms, "tid": None, "why": None, "standin": None,
                                     "title": track.get("title") or "", "artist": track.get("artist") or "",
                                     "dur": _secs(track.get("duration"))}
                if cur is not None and cur["seq"] in self._play_of:
                    self._save_plays()              # (how long the last one was heard)
                new["tid"], new["why"], new["standin"] = _three(self._resolve(rk, track, False))
                if new["tid"]:
                    self._entry(new, now)
                self._bump()
            elif same:
                cur["state"], cur["seen"], cur["pos"] = state, now, pos_ms
                self._heard(cur)
                if state == "stopped" and cur["seq"] in self._play_of:
                    self._save_plays()
                self._bump()
                return
            else:
                return
        if new["tid"] is None and new["why"] is None:
            threading.Thread(target=self._look, args=(new["seq"], rk, track), daemon=True,
                             name="tidal-mirror-look").start()

    def _entry(self, t, now):
        """(under self._cv) The play's entry in `plays`, made the first time it's asked for: a StormAmp play of a song
        with a Tidal match (whether or not Tidal then plays it: started says it did, tidal for how long)."""
        p = self._play_of.get(t["seq"])
        if p is None:
            p = {"seq": t["seq"], "title": t["title"], "artist": t["artist"], "tid": t["tid"], "at": now,
                 "standin": t.get("standin"), "dur": t.get("dur"), "from": round((t.get("pos") or 0) / 1000),
                 "heard": 0, "tidal": 0, "started": False, "held": self.held is not None}
            self.plays.insert(0, p)
            self._play_of[t["seq"]] = p
            if len(self._play_of) > 4 * RECENT:
                self._play_of = {s: x for s, x in self._play_of.items() if s > t["seq"] - 2 * RECENT}
            self._save_plays()
        elif p["tid"] != t["tid"] and t["tid"]:
            p["tid"], p["standin"] = t["tid"], t.get("standin")
        return p

    def _heard(self, t):
        """(under self._cv) How far into the song Tidal has played along, from where it started there: for Seen on
        Last.fm, which counts a song only once half of it (or 4 minutes) has played."""
        p = self._play_of.get(t["seq"])
        if p is not None and isinstance(t.get("pos"), (int, float)):
            p["heard"] = max(p.get("heard") or 0, round(t["pos"] / 1000 - p.get("from", 0)))

    def _look(self, seq, rk, track):
        """A song not matched to Tidal yet: looked up (one at a time), then played if it's still the one."""
        with self._looking:
            if not self.target or self.target["seq"] != seq:
                return
            try:
                tid, why, standin = _three(self._resolve(rk, track, True))
            except Exception as e:      # (Tidal away, signed out: said in Settings, and the log)
                tid, why, standin = None, f"Couldn't look it up on Tidal: {e}", None
        with self._cv:
            t = self.target
            if t and t["seq"] == seq:
                t["tid"], t["why"] = tid, why or (None if tid else "Not found on Tidal")
                t["standin"] = standin if tid else None
                if tid:
                    t["begun"] = self._now()        # (looked up just now: Tidal is given its moment from here)
                    self._entry(t, t["begun"])
                self._bump()
        if not tid:
            self._log(f"Pay Back on Tidal: {track.get('artist')} - {track.get('title')}: {why or 'not found on Tidal'}")

    # ---- the helper's side
    def order(self):
        """What the helper should be doing now (computed when asked: a player gone quiet is a stop)."""
        t = self.target
        if not self.on or not t or self.held is not None:
            return None
        state = t["state"]
        if state == "playing" and self._now() - t["seen"] > STALE:
            state = "stopped"
        return {"seq": t["seq"], "tid": t["tid"], "state": state, "title": t["title"], "artist": t["artist"],
                "pos": t["pos"], "retry": t.get("retry", 0),
                # (how old pos is, in s: the helper takes up a song at StormAmp's place after its player is made afresh)
                "posAge": round(max(0.0, self._now() - t["seen"]), 1)}

    def next(self, after, wait=POLL_WAIT):
        """The helper's poll: answers once the order changes from version `after`, or after `wait` s."""
        with self._cv:
            self.helper["seen"] = self._now()
            if after is not None and after == self.version:
                self._cv.wait_for(lambda: self.version != after, timeout=wait)
            self.helper["seen"] = self._now()
            return {"on": self.on, "version": self.version, "order": self.order(), "show": self.show,
                    "boot": self.boot}

    def helper_says(self, b):
        """The helper's report: {state: idle|loading|playing|paused|signin|error|taken, seq, msg}. taken: Tidal
        stopped it to play on another device: held (see hold)."""
        state = str(b.get("state") or "")[:20]
        msg = str(b.get("msg") or "")[:300]
        seq = b.get("seq") if isinstance(b.get("seq"), int) else None
        with self._cv:
            was = self.helper.get("state"), self.helper.get("msg")
            self.helper.update(seen=self._now(), state=state, msg=msg, seq=seq)
            t = self.target
            if state == "playing" and t and seq == t["seq"] and t["tid"]:
                p = self._entry(t, self._now())
                if not p.get("started"):
                    p["started"] = True
                    self._save_plays()
            self._tick(self._now())
        if state in ("error", "signin") and (state, msg) != was:
            self._log(f"Pay Back on Tidal: {msg or state}")
        if state == "taken" and self.on:
            self.hold()

    # ---- Live Check: the helper's beats (every BEAT s)
    def beat(self, b):
        """The helper's beat: what Tidal's page is doing ({seq, page: {t, playing, track, title}}: the song's time
        in s, whether it's playing, the Tidal song in the page's address) and what the page sent to Tidal since
        the last beat ({posts: ["POST host/path 200", ...]}: only where and whether it went through, never what)."""
        now = self._now()
        seq = b.get("seq") if isinstance(b.get("seq"), int) and not isinstance(b.get("seq"), bool) else None
        pg = b.get("page") if isinstance(b.get("page"), dict) else None
        posts = [str(x)[:300] for x in b.get("posts") or [] if isinstance(x, str)][:60] \
            if isinstance(b.get("posts"), list) else []
        with self._cv:
            self._beats = True
            self.helper["seen"] = now
            last = self.helper.get("beat") or {}
            if pg is not None:
                t = pg.get("t")
                t = float(t) if isinstance(t, (int, float)) and not isinstance(t, bool) and 0 <= t < 86400 else 0.0
                playing = pg.get("playing") is True
                track = str(pg.get("track") or "")[:40]
                same = last.get("seq") == seq
                moved = playing and (not same or t > last.get("t", 0) + 0.5)
                cur = self.target
                right = not track or not cur or not cur.get("tid") or track == str(cur["tid"])
                d = pg.get("d")
                d = float(d) if isinstance(d, (int, float)) and not isinstance(d, bool) and 0 < d < 86400 else 0.0
                bt = {"seen": now, "seq": seq, "t": t, "d": d, "playing": playing, "track": track,
                      "title": str(pg.get("title") or "")[:200],
                      "okAt": now if (moved and right) else last.get("okAt") if same else None}
                p = self._play_of.get(seq)
                if p is not None and playing and right:   # (how long Tidal really played it: its own clock moving)
                    gone = t - last.get("t", 0) if same and last.get("playing") else t
                    if 0 < gone <= now - (last.get("seen", p["at"]) if same else p["at"]) + 3:
                        p["tidal"] = round((p.get("tidal") or 0) + gone, 1)
                self.helper["beat"] = bt
            for s in posts:
                self._saw(s, now)
            self._tick(now)

    def _saw(self, s, now):
        """(under self._cv) One send from Tidal's page: "METHOD host/path status". Numbers and long ids in the path
        are blanked (the helper does that too), so no account number is kept."""
        parts = s.rsplit(" ", 1)
        if len(parts) != 2 or not parts[1].isdigit():
            return
        where, _, path = parts[0].partition("/")         # ("METHOD host", path): only the path's numbers blanked
        addr = (where + "/" + re.sub(r"[0-9a-fA-F-]{16,}|\d{3,}", ":id", path) if _ else where)[:200]
        status = int(parts[1])
        a = self.addrs.get(addr) or {"n": 0}
        a.update(n=a["n"] + 1, at=now, status=status)
        self.addrs[addr] = a
        if len(self.addrs) > ADDRS_MOST:
            for k in sorted(self.addrs, key=lambda k: self.addrs[k]["at"])[:len(self.addrs) - ADDRS_MOST]:
                del self.addrs[k]
        path = addr.split("/", 1)[1] if "/" in addr else ""
        if 200 <= status < 300 and REPORT_PATH.search("/" + path):
            self.reported_at = now
            for p in self.plays:                    # (the plays Tidal played lately: their events went with it)
                if p["at"] < now - 1800:
                    break
                if p.get("started") and (p.get("tidal") or 0) > 0 and not p.get("reported"):
                    p["reported"] = now

    def _live(self, now):
        """(under self._cv) Whether Tidal is playing along now: (state, why). ok, trouble (why), waiting (a song just
        started, or played again: Tidal's given START_GRACE s), held (Tidal's playing on another device), idle."""
        t = self.target
        if not self.on:
            return "idle", None
        if self.held is not None:
            return "held", None
        if not t or t["state"] != "playing" or now - t["seen"] > STALE or not t["tid"]:
            return "idle", None
        if now - t.get("begun", t["seen"]) < START_GRACE:
            return "waiting", None
        h = self.helper
        if not h.get("seen") or now - h["seen"] >= HELPER_GONE:
            return "trouble", "The Tidal player on the StormAmp PC isn't running"
        if h.get("state") == "signin":
            return "trouble", "Signed out of Tidal (Show Tidal Window, and sign in there)"
        if h.get("seq") == t["seq"] and h.get("msg") == "Finished on Tidal":
            # (the end of the song played on Tidal: StormAmp's a moment behind. Only if Tidal's clock got near the end,
            # by its last beat: a song paused after a few seconds and called finished is trouble. 14 Dec 2026: songs
            # stopped seconds in, said "Finished", and Live Check said nothing)
            bt = h.get("beat") or {}
            dur = bt.get("d") or t.get("dur") or 0
            if not dur or bt.get("seq") != t["seq"] or (bt.get("t") or 0) >= dur - FINISH_NEAR:
                return "ok", None
            m, s = divmod(int(bt.get("t") or 0), 60)
            return "trouble", f"Tidal stopped the song early, at {m}:{s:02d}"
        if not self._beats:                         # (an older helper: only its word for it)
            if h.get("state") == "playing" and h.get("seq") == t["seq"]:
                return "ok", None
            return "trouble", h.get("msg") or "Tidal isn't playing it"
        bt = h.get("beat") or {}
        if bt.get("seq") == t["seq"] and bt.get("okAt") and now - bt["okAt"] <= LIVE_GRACE:
            return "ok", None
        if h.get("state") == "error" and h.get("seq") == t["seq"]:
            return "trouble", h.get("msg") or "Something went wrong on Tidal"
        if bt.get("seq") != t["seq"] or now - bt.get("seen", 0) > LIVE_GRACE:
            return "trouble", "Tidal's page hasn't started this song"
        if bt.get("track") and bt["track"] != str(t["tid"]):
            return "trouble", "Tidal's page is on a different song"
        if not bt.get("playing"):
            return "trouble", "Tidal isn't playing it (stopped, or waiting to load)"
        m, s = divmod(int(bt.get("t") or 0), 60)
        return "trouble", f"Tidal's song is stuck at {m}:{s:02d}"

    def _tick(self, now):
        """(under self._cv) Live Check acting on what it finds: trouble is tried once more (the helper plays the
        song again), then logged, marked on the play, and told to the owner's phone (Tell Me When It Stops)."""
        state, why = self._live(now)
        tr, t = self._trouble, self.target
        if state != "trouble":
            if state == "waiting" and tr and t and tr["seq"] == t["seq"]:
                return                              # (trying again: given its moment)
            if tr and state == "ok":
                self._log("Pay Back on Tidal: playing along on Tidal again")
            self._trouble = None
            return
        if tr is None or tr["seq"] != t["seq"]:
            self._trouble = tr = {"why": why, "since": now, "seq": t["seq"], "told": False}
            self._log(f"Pay Back on Tidal: not playing on Tidal: {why} ({t['artist']} - {t['title']})")
            p = self._play_of.get(t["seq"])
            if p is not None:
                p["trouble"] = why
            if t.get("retry", 0) < 1 and "isn't running" not in why and "Signed out" not in why:
                t["retry"] = t.get("retry", 0) + 1
                t["begun"] = now
                self._log("Pay Back on Tidal: trying the song again on Tidal")
                self._bump()
                return
        tr["why"] = why
        if not tr["told"]:
            tr["told"] = True
            # (signed out of Tidal: told once a day, the owner's choice on 7 Dec 2026, kept over restarts; anything
            # else at most every NOTIFY_GAP)
            out = "Signed out" in why
            due = (self.signout_told is None or now - self.signout_told >= SIGNOUT_GAP) if out \
                else (not self._alert or now - self._alert["at"] >= NOTIFY_GAP)
            if self.notify and due:
                self._alert = {"id": f"tidalpay:{int(now)}", "why": why, "at": now,
                               "song": f"{t['title']} · {t['artist']}"}
                if out:
                    self.signout_told = now
                    try:
                        self._save()
                    except OSError as e:
                        self._log(f"Pay Back on Tidal: couldn't keep its settings: {e}")
            self._bump()

    def alert(self):
        """The last "Not playing on Tidal" for the owner's phone (app.py notify_jobs), or None."""
        with self._cv:
            return dict(self._alert) if self._alert else None

    def _tally(self, now):
        """(under self._cv) The last 7 days: how much of the owner's listening (songs with a Tidal match, not while
        Tidal was in use elsewhere) Tidal played along for."""
        done = [p for p in self.plays if p["at"] >= now - WEEK and "tidal" in p and not p.get("held")
                and (p.get("heard") or 0) > 0]
        heard = sum(p["heard"] for p in done)
        on = sum(min(p.get("tidal") or 0, p["heard"] + 5) for p in done)
        return {"songs": len(done), "heard": round(heard), "onTidal": round(on),
                "counted": sum(1 for p in done if (p.get("tidal") or 0) >= COUNTS),
                "missed": sum(1 for p in done if p["heard"] >= COUNTS and (p.get("tidal") or 0) < COUNTS),
                "reported": sum(1 for p in done if p.get("reported"))}

    # ---- Settings
    def status(self):
        now = self._now()
        with self._cv:
            self._tick(now)
            h = dict(self.helper)
            t = self.target
            state, why = self._live(now)
            tr = self._trouble
            return {"on": self.on, "supported": SUPPORTED, "standin": self.standin, "held": self.held, "resumeAfter": self.resume_after,
                    "notify": self.notify,
                    "helper": {"running": bool(h.get("seen")) and now - h["seen"] < HELPER_GONE,
                               "state": h.get("state"), "msg": h.get("msg"), "beats": self._beats},
                    "now": {"title": t["title"], "artist": t["artist"], "tid": t["tid"], "why": t["why"],
                            "standin": t.get("standin"), "state": (self.order() or {}).get("state")} if t else None,
                    "live": {"state": state, "why": why, "since": tr["since"] if tr and state == "trouble" else None,
                             "retried": bool(t and t.get("retry")), "pos": (h.get("beat") or {}).get("t")
                             if state == "ok" else None},
                    "tally": self._tally(now),
                    "reports": {"at": self.reported_at,
                                "addrs": [{"addr": k, **v, "report": bool(REPORT_PATH.search("/" + k.split("/", 1)[-1]))}
                                          for k, v in sorted(self.addrs.items(), key=lambda x: -x[1]["at"])]},
                    "recent": [{k: v for k, v in p.items() if k not in ("seq", "from")} for p in self.plays[:RECENT]],
                    "lastfm": self._lastfm_status(now)}

    def _lastfm_status(self, now):
        """(under self._cv) Seen on Last.fm for Settings: the username, whether there's a key (never the key),
        the last check, and the last 7 days' count."""
        week = [p for p in self.plays if p["at"] >= now - WEEK and p.get("started", True)]
        n = {"seen": 0, "notSeen": 0, "short": 0, "waiting": 0}
        for p in week:
            s = p.get("seen")
            n["seen" if _seen_time(s) else "short" if s == "short" else "notSeen" if s is False else "waiting"] += 1
        try:
            has_key = bool(self._lastfm_key())
        except Exception:
            has_key = False
        return {"user": self.lastfm_user, "hasKey": has_key, "checked": self._lf["checked"] or None,
                "error": self._lf["error"], "busy": self._lf["busy"], "week": n}
