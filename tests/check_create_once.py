"""A playlist whose making went unanswered, and that the service doesn't list yet, isn't made a second time at the
next sync (tidal.create_once's note, 2026-11-27). Stand-ins only: no service, no network.

    python tests\\run_all.py create_once
"""
import os
import sys

sys.path.insert(0, os.path.dirname(os.path.dirname(os.path.abspath(__file__))))
import tidal  # noqa: E402

fails = 0


def check(name, cond, extra=""):
    global fails
    fails += 0 if cond else 1
    print(f"{'PASS' if cond else 'FAIL'}  {name} {extra if not cond else ''}")


tidal.time.sleep = lambda s: None
tidal.CREATE_LOOKS = (0, 0)
tidal.print = lambda *a, **k: None


class Api:
    """A service: its playlists, a list that may fail, a making that may be carried out with its answer lost and
    listed only later."""

    def __init__(self):
        self.lists, self.hidden, self.made, self.list_fails, self.notes = [], [], 0, False, {}
        self.unanswered = (lambda: dict(self.notes), self._write)

    def _write(self, d):
        self.notes = dict(d or {})

    def my_playlists(self):
        if self.list_fails:
            raise tidal.TidalError("the list can't be read", 503)
        return [dict(p) for p in self.lists]

    def send(self, name, how):
        def go():
            self.made += 1
            p = {"id": f"p{self.made}", "name": name}
            if how == "ok":
                self.lists.append(p)
                return p["id"]
            if how == "lost-listed":            # (made, the answer lost, listed at once)
                self.lists.append(p)
            elif how == "lost-slow":            # (made, the answer lost, not listed yet)
                self.hidden.append(p)
            elif how == "refused":
                self.made -= 1
                raise tidal.TidalError("no", 400)
            raise tidal.TidalError("no answer", None)
        return go

    def shows_up(self):
        self.lists += self.hidden
        self.hidden = []


def fails_with(f):
    try:
        return f(), None
    except tidal.TidalError as e:
        return None, e


# as it was already: made, answered
a = Api()
check("made and answered: its id, no note", tidal.create_once(a, "Mix", a.send("Mix", "ok")) == "p1" and not a.notes)

# the answer lost, listed at once: found, not made twice, no note
a = Api()
check("the answer lost, listed at once: the one made is used", tidal.create_once(a, "Mix", a.send("Mix", "lost-listed")) == "p1"
      and a.made == 1 and not a.notes, (a.made, a.notes))

# refused outright: nothing made, nothing noted
a = Api()
got, e = fails_with(lambda: tidal.create_once(a, "Mix", a.send("Mix", "refused")))
check("refused outright: said, nothing noted", e is not None and a.made == 0 and not a.notes, (e, a.notes))

# the answer lost, not listed yet: said, and noted
a = Api()
a.lists.append({"id": "old", "name": "Mix"})        # (one of that name from before: never taken for the new one)
got, e = fails_with(lambda: tidal.create_once(a, "Mix", a.send("Mix", "lost-slow")))
check("the answer lost, not listed yet: the failure said", e is not None and a.made == 1)
check("...and noted, with the ones of that name from before", a.notes.get("Mix", {}).get("had") == ["old"], a.notes)

# the next sync, a moment later, still not listed: not made again
got, e = fails_with(lambda: tidal.create_once(a, "Mix", a.send("Mix", "ok")))
check("the next try, still not listed: not made a second time", e is not None and e.status == 503 and a.made == 1, (got, e, a.made))
check("...the note kept", "Mix" in a.notes)

# ...and once it's listed: that one is used
a.shows_up()
got, e = fails_with(lambda: tidal.create_once(a, "Mix", a.send("Mix", "ok")))
check("once it's listed: the one made then is used, none made now", got == "p1" and a.made == 1, (got, e, a.made))
check("...and the note is gone", not a.notes, a.notes)

# another name's making isn't held up by the note
a = Api()
fails_with(lambda: tidal.create_once(a, "Mix", a.send("Mix", "lost-slow")))
check("another name is made as usual meanwhile", tidal.create_once(a, "Other", a.send("Other", "ok")) == "p2" and "Mix" in a.notes)

# never made after all (a real failure): once it's been long enough, made as new
a = Api()
got, e = fails_with(lambda: tidal.create_once(a, "Mix", a.send("Mix", "lost-slow")))
a.hidden = []                                       # (it was never made)
a.notes["Mix"]["at"] -= tidal.CREATE_SLOW + 1
got, e = fails_with(lambda: tidal.create_once(a, "Mix", a.send("Mix", "ok")))
check("never listed, two minutes on: it wasn't made, so it's made now", got == "p2" and not a.notes, (got, e, a.notes))

# the list can't be read while a note stands: not made blind
a = Api()
fails_with(lambda: tidal.create_once(a, "Mix", a.send("Mix", "lost-slow")))
a.list_fails = True
got, e = fails_with(lambda: tidal.create_once(a, "Mix", a.send("Mix", "ok")))
check("the list can't be read while it's noted: not made blind", e is not None and e.status == 503 and a.made == 1, (got, e, a.made))

# the list can't be read at all, and there's no note: it isn't made blind (27 Nov). An answer lost then would leave
# nothing to tell the one made by, and the next sync would make a second - or, going by the name, take one of the
# person's own. It's made at the next sync instead.
a = Api()
a.lists.append({"id": "theirs", "name": "Mix"})     # (their own playlist of that name, from years ago)
a.list_fails = True
got, e = fails_with(lambda: tidal.create_once(a, "Mix", a.send("Mix", "lost-slow")))
check("the playlists can't be listed: nothing is made, and it says so", e is not None and e.status == 503 and a.made == 0
      and "can't be listed" in str(e), (got, e, a.made))
check("...and no note is left to go by the name alone", not a.notes, a.notes)
a.list_fails = False
check("...the next sync, the list back: made then, and their own of that name left alone",
      tidal.create_once(a, "Mix", a.send("Mix", "ok")) == "p1" and a.made == 1 and [p["id"] for p in a.lists] == ["theirs", "p1"])
# ...but signed out is said as signed out, so the sign-in is asked for
a = Api()
a.my_playlists = lambda: (_ for _ in ()).throw(tidal.TidalError("Signed out of Tidal: sign in again in Settings", 401))
got, e = fails_with(lambda: tidal.create_once(a, "Mix", a.send("Mix", "ok")))
check("signed out while listing: said as that, nothing made", e is not None and e.status == 401 and a.made == 0, (got, e))

# the list unreadable during the looks: noted all the same
a = Api()
real = a.my_playlists
calls = {"n": 0}


def flaky():
    calls["n"] += 1
    if calls["n"] > 1:
        raise tidal.TidalError("the list can't be read", 503)
    return real()


a.my_playlists = flaky
got, e = fails_with(lambda: tidal.create_once(a, "Mix", a.send("Mix", "lost-slow")))
check("the list unreadable after the lost answer: noted all the same", "Mix" in a.notes, a.notes)

# a connection with nowhere to keep notes (a one-off check of a sign-in): as before, nothing breaks
a = Api()
del a.unanswered
got, e = fails_with(lambda: tidal.create_once(a, "Mix", a.send("Mix", "lost-slow")))
check("nowhere to keep a note: the failure said, as before", e is not None and a.made == 1)

# each service's connection is given the note-keeper, and each making goes through create_once
root = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
ms = open(os.path.join(root, "musicservices.py"), encoding="utf-8").read()
check("musicservices gives Tidal's, Spotify's and both of YouTube Music's connections the note-keeper",
      ms.count(".unanswered = self._unanswered()") == 4, ms.count(".unanswered = self._unanswered()"))
for f in ("tidal.py", "spotify.py", "ytmusic.py"):
    src = open(os.path.join(root, f), encoding="utf-8").read()
    check(f"{f}: making a playlist goes through create_once", "create_once(self, name[:" in src)

print(f"\n{'all good' if not fails else f'{fails} failed'}")
sys.exit(1 if fails else 0)
