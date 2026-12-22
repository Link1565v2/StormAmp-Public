"""Seen on Last.fm: checks that Pay Back on Tidal's plays reached Tidal (7 Dec 2026, the owner's choice).

The owner links Last.fm in Tidal's own settings, so Tidal sends Last.fm each song it counts as played. This reads
those plays back (Last.fm's user.getRecentTracks: only the owner's Last.fm username and the Last.fm API key from
Settings > Information Providers; no sign-in) and marks each Pay Back play:
- seen: the Last.fm play's time (Unix seconds): Tidal counted it.
- False: not on Last.fm WAIT seconds after it played: Not Seen.
- "short": not on Last.fm, but it played for less than Last.fm counts (half the song, or 4 minutes; never a song
  of 30 s or less), so Tidal wouldn't have sent it anyway.
- None: still waiting.
It only ever reads. It never sends plays to Last.fm, and never anything about songs other than the ones asked for.
"""
import json
import urllib.error
import urllib.parse
import urllib.request

from matcher import core, primary_artist

API = "https://ws.audioscrobbler.com/2.0/"
AGENT = "StormAmp (self-hosted music server)"
EARLY = 180         # s a Last.fm play's time may be before the play here (clocks; the page starting a moment ahead)
LATE = 600          # s after (Last.fm keeps the time a song started; a slow start or a reload)
WAIT = 15 * 60      # s after a play before it's Not Seen (Tidal sends it once the song is past half way or 4 min)
PAGE = 200          # Last.fm's most per page
PAGES = 10          # pages read at most in one check (2,000 plays)


class LastfmError(Exception):
    """Last.fm couldn't be asked, or said no (said in Settings)."""


_ERRORS = {6: "Last.fm has no user called {user}",
           10: "Last.fm refused the API key (check it in Settings › Information Providers)",
           26: "Last.fm has suspended that API key (Settings › Information Providers)",
           17: "{user}'s listening is hidden on Last.fm: turn off Hide Recent Listening in Last.fm's privacy settings",
           29: "Last.fm is asking us to slow down: it tries again in a few minutes",
           11: "Last.fm is down for now: it tries again in a few minutes",
           16: "Last.fm had a problem: it tries again in a few minutes"}


def http_get(url):
    """Last.fm's JSON answer (its errors come back as JSON too, with an HTTP error status)."""
    req = urllib.request.Request(url, headers={"User-Agent": AGENT, "Accept": "application/json"})
    try:
        with urllib.request.urlopen(req, timeout=20) as r:
            body = r.read(8_000_000)
    except urllib.error.HTTPError as e:
        body = e.read(100_000)
        try:
            return json.loads(body)
        except ValueError:
            raise LastfmError(f"Last.fm: HTTP {e.code}") from None
    except (urllib.error.URLError, OSError) as e:
        raise LastfmError(f"Couldn't reach Last.fm ({getattr(e, 'reason', e)})") from None
    try:
        return json.loads(body)
    except ValueError:
        raise LastfmError("Last.fm sent something that isn't JSON") from None


def fetch(user, key, since, until, get=http_get):
    """The user's Last.fm plays from `since` to `until` (Unix seconds), as [(time, artist, title)], oldest pages
    last. get(url) -> the JSON (a fake in the tests)."""
    out = []
    for page in range(1, PAGES + 1):
        q = {"method": "user.getrecenttracks", "user": user, "api_key": key, "format": "json", "limit": PAGE,
             "page": page, "from": int(since), "to": int(until)}
        doc = get(API + "?" + urllib.parse.urlencode(q))
        if not isinstance(doc, dict):
            raise LastfmError("Last.fm sent something unexpected")
        if doc.get("error"):
            msg = _ERRORS.get(doc.get("error"), "Last.fm: " + str(doc.get("message") or doc.get("error")))
            raise LastfmError(msg.format(user=user))
        rt = doc.get("recenttracks") or {}
        tracks = rt.get("track") or []
        if isinstance(tracks, dict):
            tracks = [tracks]
        for t in tracks:
            if not isinstance(t, dict) or (t.get("@attr") or {}).get("nowplaying"):
                continue            # (playing now: no time yet; it's sent again once it's counted)
            try:
                when = int((t.get("date") or {}).get("uts"))
            except (TypeError, ValueError):
                continue
            a = t.get("artist")
            artist = (a.get("#text") or a.get("name") or "") if isinstance(a, dict) else str(a or "")
            out.append((when, artist, str(t.get("name") or "")))
        try:
            pages = int((rt.get("@attr") or {}).get("totalPages") or 1)
        except (TypeError, ValueError):
            pages = 1
        if page >= pages:
            break
    return out


def same_song(title, artist, s_title, s_artist):
    """A Last.fm play is this song: the same title (without bracketed extras or featured artists; or one the start
    of the other, as "Song" and "Song - 2011 Remaster"), by the same main artist (or one inside the other)."""
    a, b = primary_artist(artist), primary_artist(s_artist)
    if not a or not b or not (a == b or a in b or b in a):
        return False
    x, y = core(title), core(s_title)
    if not x or not y:
        return False
    return x == y or (min(len(x), len(y)) >= 4 and (x.startswith(y) or y.startswith(x)))


def too_short(p):
    """It played for less than Last.fm counts: half the song or 4 minutes, and never a song of 30 s or less."""
    dur, heard = p.get("dur") or 0, p.get("heard")
    if heard is None or not dur:
        return False
    return dur <= 30 or heard < min(dur / 2, 240)


def mark(plays, scrobbles, now):
    """Marks each play not yet seen (see the top). plays: dicts with at, title, artist, standin ("title · artist"
    of the song Tidal played instead), dur, heard, seen. Each Last.fm play counts for one play at most, the
    nearest in time."""
    used = {p["seen"] for p in plays if isinstance(p.get("seen"), int) and not isinstance(p.get("seen"), bool)}
    for p in sorted(plays, key=lambda p: p.get("at") or 0):
        if isinstance(p.get("seen"), int) and not isinstance(p.get("seen"), bool):
            continue
        title, artist = p.get("title") or "", p.get("artist") or ""
        if p.get("standin") and " · " in p["standin"]:
            title, artist = p["standin"].rsplit(" · ", 1)
        at = p.get("at") or 0
        found = [s for s in scrobbles if s[0] not in used and at - EARLY <= s[0] <= at + LATE
                 and same_song(title, artist, s[2], s[1])]
        if found:
            best = min(found, key=lambda s: abs(s[0] - at))
            p["seen"] = best[0]
            used.add(best[0])
        elif now - at >= WAIT:
            p["seen"] = "short" if too_short(p) else False
        else:
            p["seen"] = None
    return plays
