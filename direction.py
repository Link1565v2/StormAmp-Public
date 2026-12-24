"""Changing which way a synced playlist goes (2026-11-25): a Plex playlist copied to the service (tidal.Backup, Plex the
master) turned round to be brought back from it (downsync, the service the master), or the other way round - the same
two playlists, neither made again. (Both Ways to one way, either way, is twoway.TwoWay.unlink / switch_after_sync.)

The user's rules:
- First a merge, unless they untick it: the two are linked Both Ways for one sync, which puts them together and takes
  nothing out (its base is empty), then it's one way, the new direction (twoway.TwoWay.switch_after_sync). A merge that
  doesn't go through puts it back as it was, and says why there. Without the merge, the next sync makes the new copy
  match the new master, as any one-way sync does.
- Songs that can't cross (a Tidal song not in the library, once Plex is the master; a Plex song the service hasn't
  got, once the service is) are treated as any other unmatched song: listed, and not on the copy - so they come off it
  at its next sync. The change is asked first, with what would come off and go on (preview), and the usual hold-back
  (min(33%, 10) or their own, at least 3 songs for a one-way copy) still holds that sync back.
- Its origin (the side that wins a tie if it ever syncs both ways) is theirs to choose; by default the new master.

Safety:
- Only read here until they say yes (preview); then the old way is let go before the new one is kept, so a crash
  between leaves it not synced, never synced both ways round at once.
- No circles: a Plex playlist another of the person's services already writes into (brought back from it, or Both
  Ways with it) can't become a copy here too - two masters would undo each other.
- Copies out of Plex are another matter (2026-12-08, the user's rule): any Plex playlist, Both Ways or brought in
  from a service included, may be copied out to any number of the person's other services as well. Plex is the
  master of those copies, and they never write back, so they can't make a circle: only writers are counted here.
- Only the person's own Plex playlist, never a smart one, nor one shared with them (it's its owner's: refuse_into):
  they can't take songs from the service. A sync into a shared one from before that rule can be turned round to a copy
  out of Plex, without a merge. The person's own service, as every other sync: no one's reach is widened.
- Every service's playlists can be both read and written (Tidal, YouTube Music, Spotify), so each direction is offered
  for each; a playlist the service won't let them change (one of someone else's they saved) fails at the copy's
  read-back, as Both Ways would, with nothing taken off.
"""
import time

import downsync
import tidal
import twoway
from plex import PlexError

app = None                  # app.py (set by musicservices)
LIST_MOST = 300             # songs named in a preview list, at most (each list's count is the whole)


def _err(status, msg):
    return app.ApiError(status, msg)


# ---- a playlist someone has shared (2026-12-20, the owner's rule): "don't allow users to sync both ways or service to
# plex on shared playlists. Only plex > service. But still okay for playlist owner". The one place that says so, asked
# as a sync is set up (twoway.link and unlink, turn, /from/playlists, Find Missing Songs) and again each time one runs,
# just before it writes (twoway._one, downsync._one). "Owner" is the playlist's: the server's owner is a shared user too
# when it's someone else's. Whose it is comes from the server's own records (shares.py), never from what a page sends.
def _app():
    return app or downsync.app or twoway.app


def others(svc, pid):
    """Whose playlist `pid` is, if it's someone else's than this service's person; None: their own."""
    a = _app()
    sh = getattr(a, "shares", None)
    return sh.other_owner(pid, svc.uid or a.OWNER) if sh is not None and pid else None


def shared_mode(svc, pid):
    """How it's shared with them now ("read", "edit", "full"), or None (not any more)."""
    a = _app()
    return a.shares.mode(str(pid), svc.uid or a.OWNER)


def paused(svc, pid):
    """A sync into someone else's playlist (set up before the rule, or restored from a backup) doesn't run, and isn't
    deleted or changed to another way by itself: {"from": whose, "shared": still shared with them, "why"}. None: runs."""
    owner = others(svc, pid)
    if not owner:
        return None
    who, on = _app().user_info(owner)["name"], bool(shared_mode(svc, pid))
    return {"from": who, "shared": on,
            "why": f"Paused: this is {who}'s playlist, and only its owner can sync {svc.name} into it. Nothing is written "
                   "to either side. " + (f"Switch it to go from Plex to {svc.name}, or turn it off" if on
                                         else "It isn't shared with you any more: turn it off")}


def refuse_into(svc, pid):
    """Refuse (403) a sync that would write into the Plex playlist `pid` when it's someone else's (Both Ways, or the
    service to Plex), however it's shared. Not known just now (the share records couldn't be read): refused too (503)."""
    sh = getattr(_app(), "shares", None)
    if pid and sh is not None and sh.unread:
        raise _app().ApiError(503, "StormAmp couldn't read who shares which playlists just now, so nothing was synced "
                                   "into Plex: the next sync tries again")
    owner = others(svc, pid)
    if owner:
        raise _app().ApiError(403, f"It's {_app().user_info(owner)['name']}'s playlist: only its owner can sync {svc.name} "
                                   f"into it. You can sync it from Plex to {svc.name}")


def plex_of(svc, pid):
    """The Plex to read the playlist `pid` as, to copy it to a service: their own, or its owner's while it's shared with
    them (as app.Handler._pl: that playlist only). One that isn't shared with them any more is refused, so its copy is
    left as it is and goes on if it's shared again - never taken for deleted."""
    a, owner = _app(), others(svc, pid)
    if not owner:
        px = svc.plex()
        if getattr(getattr(a, "shares", None), "unread", False):
            try:
                px.playlist(str(pid))
            except PlexError as e:
                if e.status == 404:         # (someone else's, maybe: not known just now, so not "deleted")
                    raise a.ApiError(503, "StormAmp couldn't read who shares which playlists just now: try again in a "
                                          "few minutes") from None
                raise
        return px
    who = a.user_info(owner)["name"]
    if not shared_mode(svc, pid):
        raise a.ApiError(403, f"{who} doesn't share this playlist with you any more: its {svc.name} copy is left as it is")
    try:
        return a.plex_for(owner)
    except a.ApiError:
        raise a.ApiError(404, f"{who} no longer has access to this server, so their playlist can't be read") from None


def _others(svc):
    """The person's other services (their own Tidal, YouTube Music and Spotify), for the no-circles check."""
    uid = svc.uid or app.OWNER
    out = []
    for get in ("tidal_for", "ytm_for", "spotify_for"):
        f = getattr(app, get, None)
        if f is None:
            continue
        o = f(uid)
        if o is not None and o.key != svc.key:
            out.append(o)
    return out


def plex_written(svc):
    """The Plex playlists (ids) a service writes into: those brought back from it (ticked), and Both Ways."""
    ids = set()
    if svc.down is not None:
        on = set(svc.down.chosen())
        ids |= {str(r["plexId"]) for sid, r in svc.down.state["playlists"].items() if sid in on and r.get("plexId")}
    if svc.both is not None:
        ids |= {str(x) for x in svc.both.plex_ids()}
    return ids


def written_elsewhere(svc, pid):
    """The names of the person's other services that write into the Plex playlist `pid` already. One whose files can't
    be read refuses the change (said), rather than being taken as not writing it."""
    names = []
    for o in _others(svc):
        try:
            on = str(pid) in plex_written(o)
        except Exception as e:      # noqa: BLE001
            raise _err(503, f"Couldn't tell whether {o.name} also keeps this playlist in step ({e}): nothing was changed")
        if on:
            names.append(o.name)
    return names


def refuse_rewriter(svc, sid, title=None, pid=None):
    """Refuse (409) bringing the service playlist `sid` into Plex, or syncing it in, when the Plex playlist its record
    still names (`plexId`) is written by another of the person's services now (audit 2026-12-11, finding 1).

    Why here and not in plex_written: a brought-in playlist set to Not Synced keeps its record and plexId (so ticking
    it again writes into the same Plex playlist, not a new one), and plex_written rightly doesn't count it as a writer
    while unticked - that's what lets the Plex playlist be made Both Ways with another service meanwhile. So the one
    moment to look is when it would become a writer again: ticked once more (/from/playlists), or synced in
    (/from/sync). The other ways in already ask written_elsewhere: Both Ways (twoway.link), turning round (_check);
    the Both Ways one-way-after (twoway.unlink "back") turns a writer into a writer; plex_gone's "back" is for a Plex
    playlist that has been deleted. downsync's own syncs (nightly included) ask too, with the record's plexId (pid),
    so a circle made before this was refused stops rather than undoing songs every night."""
    if pid is None:
        down = getattr(svc, "down", None)
        pid = (down.state["playlists"].get(str(sid)) or {}).get("plexId") if down is not None else None
    if not pid:
        return
    names = written_elsewhere(svc, pid)
    if names:
        raise _err(409, f"“{title or sid}” comes into a Plex playlist that is kept in step from {' and '.join(names)} "
                        f"now: two services writing one Plex playlist would undo each other. Change it there first")


def _busy(svc):
    return (getattr(svc, "all_running", False) or svc.syncing or svc.backup.running
            or (svc.down is not None and svc.down.running) or (svc.both is not None and (
                svc.both.running or any(L.get("switching") for L in svc.both.links.values()))))


def _pair(svc, mode, ident):
    """(Plex playlist id, service playlist id) of a one-way sync: mode "copy" (ident: the Plex playlist, copied to the
    service) or "back" (ident: the service's, brought back to Plex)."""
    ident = str(ident or "")
    if mode == "copy":
        if ident not in [str(x) for x in svc.cfg().get("playlists") or []]:
            raise _err(400, f"That playlist isn't copied to {svc.name}: refresh the page")
        rec = svc.backup.state["playlists"].get(ident) or {}
        if rec.get("plexGone"):
            raise _err(409, "That playlist has been deleted in Plex: choose To Plex on its row to bring its copy back")
        if not rec.get("tidalId"):
            raise _err(409, f"It hasn't been copied to {svc.name} yet: sync it first, then change its direction")
        return ident, str(rec["tidalId"])
    if mode == "both":      # (only looked at, for a paused one switched to Plex -> service: preview)
        L = (svc.both.links.get(ident) if svc.both is not None else None) or {}
        if not (L.get("plexId") and L.get("svcId")):
            raise _err(400, "That playlist isn't on both sides: refresh the page")
        return str(L["plexId"]), str(L["svcId"])
    if mode == "back":
        if svc.down is None or ident not in svc.down.chosen():
            raise _err(400, f"That playlist isn't brought back from {svc.name}: refresh the page")
        rec = svc.down.state["playlists"].get(ident) or {}
        if not rec.get("plexId"):
            raise _err(409, "It isn't in Plex yet (none of its songs are in your library): there's nothing to copy back")
        return str(rec["plexId"]), ident
    raise _err(400, "Which way does it sync now: copy or back")


def _check(svc, mode, pid, sid, px, td):
    """Both playlists still there, and the change allowed: the Plex one the person's own and not smart, and - when it's
    about to become the copy - not written into by another of their services. Returns (Plex's info, the service's)."""
    if mode == "copy":
        refuse_into(svc, pid)
    try:
        info = px.playlist(pid)
    except PlexError as e:
        if e.status == 404:
            raise _err(409, "That Plex playlist isn't among your own (deleted, or shared with you): its direction can't "
                            "change") from None
        raise _err(503, f"Plex isn't answering, so nothing was changed: {e}") from None
    except (KeyError, IndexError):
        raise _err(409, "That Plex playlist isn't among your own: its direction can't change") from None
    if info.get("smart"):
        raise _err(400, f"A smart playlist is made from rules in Plex: it can't take songs from {svc.name}, so it can "
                        f"only be copied to {svc.name}")
    lists = {p["id"]: p for p in svc.lists(force=True, strict=True)}     # (signed out: an error, never "deleted")
    sp = lists.get(sid)
    if sp is None:
        got = td.playlist(sid)
        if not got:
            raise _err(409, f"The {svc.name} playlist has been deleted: there's nothing to turn round")
        sp = {**got, "count": None}
    if mode == "copy":
        names = written_elsewhere(svc, pid)
        if names:
            raise _err(409, f"“{info['title']}” is already kept in step from {' and '.join(names)}: two services "
                            f"writing one Plex playlist would undo each other. Change it there first")
    return info, sp


def _brief(t):
    return {k: t.get(k) for k in ("title", "artist", "album", "duration")}


def _listed(xs):
    return {"count": len(xs), "songs": [_brief(x) for x in xs[:LIST_MOST]]}


def _sure(m):
    return bool(m) and m.get("status") in ("auto", "manual") and bool(m.get("id"))


def _svc_ids(svc, plive, rows):
    """For each song of the Plex playlist (the new master when a copy brought back is turned round), the service song
    its copy will hold: the copies' own match (as tidal.Backup goes by), else the one this playlist's service song was
    paired with as it was brought back (seeded as the copies' match when it's changed, so the same song stays). None
    and why: "skip" (their choice: left off the service), or "new" (looked up on the service at the first sync)."""
    ms = svc.backup.state["matches"]
    pair = {}
    for t, m in rows:
        if m["state"] == "in" and m["rk"] not in pair:
            pair[m["rk"]] = t["ratingKey"]
    out = []
    for t in plive:
        rk = t["ratingKey"]
        m = ms.get(rk)
        fresh = bool(m) and m.get("fp") == tidal.fingerprint(t)
        if fresh and m.get("status") == "skip":
            out.append((t, None, "skip"))
        elif fresh and _sure(m):
            out.append((t, m["id"], "match"))
        elif rk in pair:
            out.append((t, pair[rk], "pair"))
        else:
            out.append((t, None, "new"))
    return out


def preview(svc, mode, ident):
    """What turning it round would do, read now and nothing written: the songs that would come off the new copy and go
    on it at its next sync, with and without the merge first; the songs that stay on one side only; the hold-back."""
    pid, sid = _pair(svc, mode, ident)
    if mode == "copy":
        refuse_into(svc, pid)
    px, td, lib = plex_of(svc, pid), svc.connect(), app.sync_library(svc.uid)
    info, sp = _check(svc, mode, pid, sid, px, td)
    plive = px.playlist_items(pid)
    stracks = td.playlist_tracks(sid)
    rows = svc.down._rows(stracks, lib)
    on_svc = {t["ratingKey"] for t in stracks}
    if mode == "copy":
        # Plex the master till now; the service from now on, Plex its copy
        sin = list(dict.fromkeys(m["rk"] for _, m in rows if m["state"] in ("in", "dupe")))
        sset, pset = set(sin), {t["ratingKey"] for t in plive}
        on = [lib.get(rk) or {} for rk in sin if rk not in pset]
        off = [t for t in plive if t["ratingKey"] not in sset]
        # (with the merge, the ones only in Plex go onto the service first where they're surely there - those then
        # stay - and the ones never looked up there yet are looked up by the merge: said apart, not as coming off)
        ms = svc.backup.state["matches"]
        fresh = lambda t: (ms.get(t["ratingKey"]) or {}).get("fp") == tidal.fingerprint(t)
        to_source = [t for t in off if fresh(t) and _sure(ms[t["ratingKey"]]) and ms[t["ratingKey"]]["id"] not in on_svc]
        new = [t for t in off if not fresh(t)]
        keep = {id(t) for t in to_source + new}
        off_merge = [t for t in off if id(t) not in keep]
        stuck = [t for t, m in rows if m["state"] in ("review", "none", "unavailable", "skip")]
        dest_count, unknown = len(plive), len(new)
    else:
        # the service the master till now; Plex from now on, the service its copy
        ids = _svc_ids(svc, plive, rows)
        want = {x for _, x, _ in ids if x}
        on = [t for t, x, _ in ids if x and x not in on_svc]
        seen, off = set(), []
        for t in stracks:
            if t["ratingKey"] not in want and t["ratingKey"] not in seen:
                seen.add(t["ratingKey"])
                off.append(t)
        pset = {t["ratingKey"] for t in plive}
        come = {t["ratingKey"] for t, m in rows if m["state"] == "in" and m["rk"] not in pset}
        to_source = [t for t in off if t["ratingKey"] in come]
        off_merge = [t for t in off if t["ratingKey"] not in come]
        stuck = [t for t, m in rows if m["state"] in ("review", "none", "unavailable", "skip")]
        dest_count, unknown = len(stracks), sum(1 for _, _, why in ids if why == "new")
    limit = max(downsync.HOLD_MIN, twoway.guard(dest_count, *twoway.guard_setting(svc.cfg())))
    return {"mode": mode, "to": "back" if mode == "copy" else "copy",
            "plex": {"id": pid, "name": info.get("title") or "", "count": len(plive)},
            "service": {"id": sid, "name": sp.get("name") or "", "count": len(stracks)},
            "on": _listed(on), "off": _listed(off),
            "merge": {"toSource": _listed(to_source), "off": _listed(off_merge)},
            "stuck": _listed(stuck), "unknown": unknown, "limit": limit,
            "origin": "service" if mode == "copy" else "plex"}


def _seed(svc, plive, rows):
    """A copy brought back to Plex, turned round: each Plex song's match on the service set to the service song it was
    brought back from, where the copies have no match of their own for it yet (or only an unsure one) - so the same
    song stays on the service, not swapped for another version found by a fresh look. Their own choices are kept."""
    b, now, n = svc.backup, time.time(), 0
    with b._lock:
        b._fresh()
        for t, x, why in _svc_ids(svc, plive, rows):
            if why == "pair":
                b.state["matches"][t["ratingKey"]] = {"status": "auto", "id": x, "cands": [], "fp": tidal.fingerprint(t),
                                                      "at": now, "plex": _brief(t), "from": "brought back"}
                n += 1
    b.save()
    return n


def _unnote(svc, px, pid, info):
    """The note a Plex copy is given ("Kept in step with ... songs changed here are put back") taken off its
    description once Plex is the master: it isn't true any more, and it'd go to the service with the description."""
    note = downsync.NOTE.format(name=svc.name)
    s = info.get("summary") or ""
    if note not in s:
        return
    try:
        px.set_summary(pid, s.replace(note, "").strip())
    except Exception as e:      # noqa: BLE001 (only the description: said, and the change still made)
        print(f"{svc.name}: couldn't take StormAmp's note off the Plex playlist's description ({e})", flush=True)


def _move(svc, mode, pid, sid, origin):
    """The one-way sync turned round, with nothing synced: the old way let go first (saved), then the new one kept."""
    now = time.time()
    if mode == "copy":
        with svc.backup._lock:
            rec = svc.backup.state["playlists"].pop(pid, None) or {}
        svc.backup.save()
        svc.save(playlists=[x for x in svc.cfg().get("playlists") or [] if str(x) != pid])
        svc.down.state["playlists"][sid] = {"plexId": pid, "origin": origin, "turnedAt": now, "name": rec.get("title") or ""}
        svc.down.save()
        svc.save(fromService=list(dict.fromkeys([*svc.down.chosen(), sid])))
    else:
        rec = svc.down.state["playlists"].pop(sid, None) or {}
        svc.down.save()
        svc.save(fromService=[x for x in svc.down.chosen() if x != sid])
        with svc.backup._lock:
            svc.backup.state["playlists"][pid] = {"tidalId": sid, "title": rec.get("name") or "", "origin": origin,
                                                  "turnedAt": now}
        svc.backup.save()
        svc.save(playlists=list(dict.fromkeys([*(str(x) for x in svc.cfg().get("playlists") or []), pid])))


def turn(svc, mode, ident, merge=True, origin=None):
    """Turn a one-way sync round (see the top). merge: one sync both ways first (in the background: the playlist's
    row says so as it goes). origin: "plex" | "service", the side it counts as coming from; None: the new master.
    Returns {"to", "merge", "id" (the Both Ways link while it merges)}."""
    if origin not in (None, "plex", "service"):
        raise _err(400, "Which side does it come from: plex or service")
    new = "back" if mode == "copy" else "copy"
    origin = origin or ("service" if new == "back" else "plex")
    if getattr(app, "plex_switching", lambda: False)():
        raise _err(409, "The Plex server is being changed: try again in a moment")
    if mode not in ("copy", "back"):
        raise _err(400, "Which way does it sync now: copy or back")
    pid, sid = _pair(svc, mode, ident)
    if mode == "copy" or merge:
        refuse_into(svc, pid)           # (the merge writes into Plex as well)
    # (audit 4 Dec: "no sync running" was checked here and then everything below - minutes of reading, for a long
    # playlist - went on without the service's sync lock, so a sync could start in between and catch the playlist
    # half moved: let go one way and not yet kept the other, it then synced neither way. The check and the hold are
    # one step under that lock now (twoway.Claim), kept until the change is made; with a merge, the merge's own sync
    # takes the hold over as it starts. A sync asked for meanwhile is told one is running; a nightly one waits.)
    claim = twoway.Claim(svc, svc.both._run_lock)
    if not claim.take(lambda: _busy(svc)):
        raise _err(409, f"A {svc.name} sync is running: try again once it's done")
    try:
        return _turn(svc, mode, pid, sid, merge, origin, new, claim)
    finally:
        claim.release()


def _turn(svc, mode, pid, sid, merge, origin, new, claim):
    """turn(), with the service held (claim) so no sync starts until it's done."""
    pid, sid = _pair(svc, mode, pid if mode == "copy" else sid)      # (again, now nothing else can change it)
    px, td, lib = plex_of(svc, pid), svc.connect(), app.sync_library(svc.uid)
    info, _sp = _check(svc, mode, pid, sid, px, td)
    if mode == "back" and merge:
        # (the merge links it Both Ways, which a Plex playlist another of their services writes into is refused:
        # refused here, before anything's changed - it was after the matches were set and the note taken off,
        # review 2026-11-27)
        names = written_elsewhere(svc, pid)
        if names:
            raise _err(409, f"“{info['title']}” is already kept in step from {' and '.join(names)}: two services "
                            f"writing one Plex playlist would undo each other. Change it there first")
    if mode == "back":
        # Plex the master from now on: its songs paired as they were brought back, and the copy's note taken off
        _seed(svc, px.playlist_items(pid), svc.down._rows(td.playlist_tracks(sid), lib))
        if not others(svc, pid):        # (someone else's: not even its description is written)
            _unnote(svc, px, pid, info)
    before = ((svc.backup.state["playlists"].get(pid) or {}) if mode == "copy"
              else (svc.down.state["playlists"].get(sid) or {})).get("origin")
    name = info.get("title") or ""
    if not merge:
        _move(svc, mode, pid, sid, origin)
        print(f"{svc.name} <-> Plex ({svc.uid or 'the owner'}): '{name}' turned round: "
              + (f"from {svc.name} to Plex" if new == "back" else f"from Plex to {svc.name}") + " now", flush=True)
        return {"to": new, "merge": False}
    lid = svc.both.link(plex_id=pid, claimed=True) if mode == "copy" else svc.both.link(svc_id=sid, claimed=True)
    try:
        svc.both.switch_after_sync(lid, new, otherwise=mode, origin=origin, origin_before=before, claim=claim)
    except Exception:
        # (the merge couldn't start: put back as it was, not left syncing both ways)
        if lid in svc.both.links:
            svc.both.unlink(lid, mode, origin=before or ("plex" if mode == "copy" else "service"), claimed=claim.held)
        raise
    print(f"{svc.name} <-> Plex ({svc.uid or 'the owner'}): '{name}' merging both ways once, then "
          + (f"from {svc.name} to Plex" if new == "back" else f"from Plex to {svc.name}"), flush=True)
    return {"to": new, "merge": True, "id": lid}
