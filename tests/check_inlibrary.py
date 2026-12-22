r"""Is a service's song one the library has? app.in_library (the syncs: Back to Plex, Both Ways) and
app.tidal_in_library (Tidal's "you have it" mark, and a Tidal song added to a playlist), against made-up libraries:
no Plex, no service, a temp data folder (tests/_isolate.py).

Audit 2026-11-30:
  5. in_library took a song of the same title, album and length as surely yours without looking at who it was by:
     the library's "Hold On" by Wilson Phillips on "Greatest Hits" for Santana's "Hold On" on "Greatest Hits".
  6. a credit written "Alpha Featuring Bravo", "Alpha + Bravo", "Alpha / Bravo" or "Alpha vs. Bravo" wasn't read as
     naming both, and "Florence and the Machine" didn't meet "Florence + The Machine": Tidal's "you have it" mark
     was off, and adding the song to a playlist downloaded it again. A guest the service names in its title as
     "(with Bravo)" wasn't counted as named either.
Every way of writing a credit that passed before still passes (the table below is every case the audit ran).

    python tests\run_all.py inlibrary
"""
import os
import sys

HERE = os.path.dirname(os.path.abspath(__file__))
sys.path[:0] = [HERE, os.path.dirname(HERE)]
import _isolate  # noqa: E402,F401  (a temp data folder, no real Plex: tests/_isolate.py; before app)
os.environ["PPE_PORT"] = str(_isolate.free_port())
sys.stdout.reconfigure(encoding="utf-8", errors="replace")
import app  # noqa: E402
import matcher  # noqa: E402

fails = 0


def check(name, cond, extra=""):
    global fails
    fails += 0 if cond else 1
    print(f"{'PASS' if cond else 'FAIL'}  {name} {'' if cond else extra}")


def lt(rk, title, artist, album, dur, aa=None):
    return {"ratingKey": str(rk), "title": title, "artist": artist, "album": album, "duration": dur,
            "albumArtist": aa or artist, "file": rf"L:\Music\{aa or artist}\{album}\{title}.flac"}


# ---------------------------------------------------------------- 5: another artist's song isn't yours
# (songs by the other artists asked about below: the library has them as artists in their own right, which is what
# makes one of them, on a song clearly not theirs, somebody else - see the renamed acts further down)
HAS = [lt(8, "Oye Como Va", "Santana", "Abraxas", 200000), lt(9, "A Song", "Someone Else", "An Album", 200000)]
lib = matcher.Library([lt(1, "Hold On", "Wilson Phillips", "Greatest Hits", 266000), lt(2, "Other", "Zulu", "Zed", 180000)] + HAS)
santana = {"title": "Hold On", "artist": "Santana", "album": "Greatest Hits", "duration": 268000}
check("5: another artist's song of the same title, album and length isn't in the library (it has songs by both)",
      app.in_library(lib, santana) is None and app.tidal_in_library(lib, santana) is None, app.in_library(lib, santana))
check("5: ...nor the other way round", app.in_library(matcher.Library(
    [lt(1, "Hold On", "Santana", "Greatest Hits", 266000), lt(2, "Other", "Wilson Phillips", "Zed", 180000)]),
    {**santana, "artist": "Wilson Phillips"}) is None)
check("5: ...nor as 'Santana feat. Somebody'", app.in_library(lib, {**santana, "artist": "Santana feat. Somebody"}) is None)
# STILL ACCEPTED, as it always was: an artist the library has no songs by at all (it can't tell them from another
# name for the same act, and losing those is what the owner minds most)
bare = matcher.Library([lt(1, "Hold On", "Wilson Phillips", "Greatest Hits", 266000), lt(2, "Other", "Zulu", "Zed", 180000)])
check("5: (still taken as yours, as before: the same title, album and length by an artist the library has nothing by)",
      app.in_library(bare, santana) == "1", app.in_library(bare, santana))
# Acts that changed their name: found, as they always were (the second review, 30 Nov: the look at the artist alone
# stopped finding these, and Back to Plex would have taken them out of playlists)
for mine, asked in (("Kanye West", "Ye"), ("Cat Stevens", "Yusuf"), ("Puff Daddy", "Diddy"), ("Mos Def", "Yasiin Bey"),
                    ("Flowers", "Icehouse"), ("Antony and the Johnsons", "ANOHNI"), ("Ye", "Kanye West"), ("Yusuf", "Cat Stevens")):
    one = matcher.Library([lt(1, "Hold On", mine, "Greatest Hits", 266000), lt(2, "Other", "Zulu", "Zed", 180000)] + HAS)
    t = {"title": "Hold On", "artist": asked, "album": "Greatest Hits", "duration": 267000}
    check(f"5: a renamed act: the library's song by {mine!r}, asked for as by {asked!r}: found", app.in_library(one, t) == "1",
          (app.in_library(one, t), one.match(dict(t))["status"]))
# (a name the library has only inside a longer one, "Yusuf / Cat Stevens", isn't "Yusuf" as an artist of his own)
one = matcher.Library([lt(1, "Hold On", "Cat Stevens", "Greatest Hits", 266000), lt(2, "Other", "Yusuf / Cat Stevens", "Zed", 180000)])
check("5: ...also when the library has the new name only as part of a longer credit",
      app.in_library(one, {"title": "Hold On", "artist": "Yusuf", "album": "Greatest Hits", "duration": 267000}) == "1")
# (the library has BOTH names as artists in their own right, and puts them together itself: "Flowers" on Icehouse's
# albums, as the real one does. On the real library Icehouse asked for as Flowers was lost until this counted)
both = matcher.Library([lt(1, "Hold On", "Icehouse", "Greatest Hits", 266000), lt(4, "Other", "Zulu", "Zed", 180000),
                        lt(3, "Sister", "Flowers", "Flowers", 200000)] + HAS
                       + [lt(20 + n, f"Song {n}", "Flowers", "Icehouse", 250000 + n, aa="Icehouse") for n in range(3)])
t = {"title": "Hold On", "artist": "Flowers", "album": "Greatest Hits", "duration": 267000}
check("5: ...and when it has both names, with songs by the one on albums by the other", app.in_library(both, t) == "1", app.in_library(both, t))
check("5: ...which doesn't let in an artist it has apart from them", app.in_library(both, {**t, "artist": "Santana"}) is None)
# (two acts sharing one song's credit are still two acts: on the real library Halocene's covers were taken for Our
# Last Night's, and the other way, while a shared credit counted as "the same act")
duo = matcher.Library([lt(1, "Hold On", "Our Last Night", "Hold On", 266000), lt(2, "Other", "Halocene", "Zed", 180000)]
                      + [lt(20 + n, f"Song {n}", "Our Last Night & Halocene", f"Single {n}", 250000 + n, aa="Our Last Night") for n in range(4)])
check("5: two acts who share a song's credit elsewhere: one's song isn't the other's",
      app.in_library(duo, {"title": "Hold On", "artist": "Halocene", "album": "Hold On", "duration": 267000}) is None)
# little words aren't a name in common: "Motionless in White" isn't "In Flames" (second review)
for mine, asked in (("Motionless in White", "In Flames"), ("Of Mice & Men", "Queens of the Stone Age"), ("DJ Snake", "DJ Shadow"),
                    ("Lil Wayne", "Lil Peep"), ("Me First and the Gimme Gimmes", "Me and That Man")):
    one = matcher.Library([lt(1, "Hold On", mine, "Greatest Hits", 266000), lt(2, "Other", asked, "Zed", 180000)])
    t = {"title": "Hold On", "artist": asked, "album": "Greatest Hits", "duration": 267000}
    check(f"5: {mine!r} isn't {asked!r} for sharing a little word", app.in_library(one, t) is None, app.in_library(one, t))
for name in ("The The", "A", "DJ Me", "M.I.A.", "Them", "Yes", "X"):
    one = matcher.Library([lt(1, "Hold On", name, "Live at the Hall", 266000), lt(2, "Hold On", name, "Studio", 240000),
                           lt(3, "Other", "Zulu", "Zed", 180000)])
    t = {"title": "Hold On", "artist": name, "album": "Live at the Hall", "duration": 267000}
    check(f"5: a name of little words only still agrees with itself: {name!r}",
          matcher.artists_agree({"artist": name, "albumArtist": name}, name) and app.in_library(one, t) == "1", app.in_library(one, t))
# Several would do: the nearest in length, not the first (second review: another night's "Roundabout", 1.25 s out,
# was given for the one asked for, which the library has)
nights = matcher.Library([{**lt(n, "Roundabout", "Yes", "Progeny: Seven Shows", 515159 + d),
                           "file": rf"L:\Music\Yes\Progeny\{n:02d} - Roundabout (Live at Hall {n}).flac"}
                          for n, d in ((1, 1254), (2, -2100), (3, 0), (4, 900))] + [lt(9, "Other", "Zulu", "Zed", 180000)])
t = {"title": "Roundabout", "artist": "Yes", "album": "Progeny: Seven Shows", "duration": 515159}
check("5: of several that would do, the one nearest in length (here the very one asked about)", app.in_library(nights, t) == "3",
      (app.in_library(nights, t), nights.match(dict(t))))
for who in ("Wilson Phillips", "Wilson Phillips, Santana", "Wilson Phillips feat. Santana", "Santana & Wilson Phillips"):
    t = {**santana, "artist": who}
    check(f"5: ...the library's own song still is, asked for as by {who!r}", app.in_library(lib, t) == "1", app.in_library(lib, t))
# (what that rule is for: a live album, which the matcher alone leaves at "review"; the artist written another way)
live = matcher.Library([lt(1, "Hold On", "Florence and the Machine", "Live at the Hall", 266000),
                        lt(2, "Hold On", "Florence and the Machine", "Studio Album", 240000), lt(3, "Other", "Zulu", "Zed", 180000)] + HAS)
for who in ("Florence + The Machine", "Florence and the Machine", "Florence & The Machine", "Florence + The Machine, Guest"):
    t = {"title": "Hold On", "artist": who, "album": "Live at the Hall", "duration": 267000}
    check(f"5: a live album's song, asked for as by {who!r}: the library's", app.in_library(live, t) == "1",
          (app.in_library(live, t), live.match(dict(t))))
t = {"title": "Hold On", "artist": "Someone Else", "album": "Live at the Hall", "duration": 267000}
check("5: ...and not someone else's song on an album of that name", app.in_library(live, t) is None, app.in_library(live, t))
va = matcher.Library([lt(1, "Hold On", "Wilson Phillips", "Hits of the 90s", 266000, aa="Various Artists"), lt(2, "Other", "Zulu", "Zed", 180000)] + HAS)
t = {"title": "Hold On", "artist": "Wilson Phillips", "album": "Hits of the 90s", "duration": 266500}
check("5: a Various Artists album's song by its own artist: the library's", app.in_library(va, t) == "1", app.in_library(va, t))
check("5: ...not another artist's on it", app.in_library(va, {**t, "artist": "Santana"}) is None)
# The same artist written another way is never refused (the review of the first try at 5, 30 Nov: it asked for a
# name in common, and stopped finding these, which Back to Plex would then have taken out of playlists)
for mine, asked in (("The Cure", "Cure"), ("Cure", "The Cure"), ("The Beatles", "Beatles"), ("The Offspring", "Offspring"),
                    ("Eagles", "The Eagles"), ("Ghost", "Ghost B.C."), ("Ghost B.C.", "Ghost"), ("P!nk", "Pink"),
                    ("[unknown]", "Somebody"), ("Somebody", "ももいろクローバー")):
    one = matcher.Library([lt(1, "Hold On", mine, "Greatest Hits", 266000), lt(2, "Other", "Zulu", "Zed", 180000)])
    t = {"title": "Hold On", "artist": asked, "album": "Greatest Hits", "duration": 267000}
    check(f"5: the library's song by {mine!r}, asked for as by {asked!r}: found", app.in_library(one, t) == "1",
          (app.in_library(one, t), one.match(dict(t))["status"]))
# The same recording on two albums under two credits: the one on the album asked for is found though the matcher puts
# the other album's copy first (the real library's "Tubeway Army featuring Gary Numan" songs on "I Only Rewind")
two = matcher.Library([lt(1, "Down in the Park", "Tubeway Army featuring Gary Numan", "I Only Rewind", 263000),
                       lt(2, "Down in the Park", "Gary Numan / Tubeway Army", "Replicas", 263000, aa="Gary Numan"),
                       lt(3, "Other", "Zulu", "Zed", 180000)] + HAS)
t = {"title": "Down in the Park", "artist": "Gary Numan", "album": "I Only Rewind", "duration": 263500}
m = two.match(dict(t))
check("2: (the matcher alone puts the other album's copy first, unsure)", (m["status"], m["ratingKey"]) == ("review", "2"), m)
check("2: the copy on the album asked for is found, though it isn't the matcher's first choice", app.in_library(two, t) == "1",
      app.in_library(two, t))
check("2: ...and not when it's clearly someone else's", app.in_library(two, {**t, "artist": "Santana"}) is None)

# ---------------------------------------------------------------- 6: who a credit names
# (the library's title, artist, album artist; the service's title, artist; in_library?, tidal_in_library?)
Y, N = True, False
CASES = [
    ("Song One", "Alpha, Bravo", "Alpha", "Song One", "Alpha, Bravo", Y, Y),
    ("Song One", "Alpha & Bravo", "Alpha", "Song One", "Alpha, Bravo", Y, Y),
    ("Song One", "Alpha feat. Bravo", "Alpha", "Song One", "Alpha, Bravo", Y, Y),
    ("Song One", "Alpha", "Alpha", "Song One", "Alpha, Bravo", Y, Y),
    ("Song One (feat. Bravo)", "Alpha", "Alpha", "Song One", "Alpha, Bravo", Y, Y),
    ("Song One", "Alpha, Bravo", "Alpha", "Song One (feat. Bravo)", "Alpha", Y, Y),
    ("Song One", "Alpha; Bravo", "Alpha", "Song One", "Alpha, Bravo", Y, Y),
    ("Song One", "Bravo, Alpha", "Alpha", "Song One", "Alpha, Bravo", Y, Y),
    ("Song One", "Bravo, Alpha", "Bravo", "Song One", "Alpha, Bravo", Y, Y),
    ("Song One", "Alpha, Bravo & Charlie Delta", "Alpha", "Song One", "Alpha, Bravo, Charlie Delta", Y, Y),
    ("Song One", "Alpha", "Various Artists", "Song One", "Alpha, Bravo", Y, Y),
    ("Song One", "Alpha x Bravo", "Alpha", "Song One", "Alpha, Bravo", Y, Y),
    ("Song One", "Alpha with Bravo", "Alpha", "Song One", "Alpha, Bravo", Y, Y),
    ("Song One (with Bravo)", "Alpha", "Alpha", "Song One", "Alpha, Bravo", Y, Y),
    ("Song One", "Alpha ft Bravo", "Alpha", "Song One", "Alpha, Bravo", Y, Y),
    ("Song One [feat. Bravo]", "Alpha", "Alpha", "Song One (feat. Bravo)", "Alpha", Y, Y),
    ("Song One", "Alpha and the Bravos", None, "Song One", "Alpha & The Bravos", Y, Y),
    ("Song One", "Tyler, The Creator", None, "Song One", "Tyler, The Creator", Y, Y),
    ("Song One", "Alpha, Bravo", "Alpha, Bravo", "Song One", "Alpha & Bravo", Y, Y),
    ("Song One", "Älpha, Bravo", "Älpha", "Song One", "Alpha, Bravo", Y, Y),
    # the ones that failed (the audit's list)
    ("Song One", "Alpha Featuring Bravo", "Alpha", "Song One", "Alpha, Bravo", Y, Y),
    ("Song One", "Alpha featuring Bravo", "Alpha", "Song One", "Alpha & Bravo", Y, Y),
    ("Song One", "Alpha + Bravo", "Alpha", "Song One", "Alpha, Bravo", Y, Y),
    ("Song One", "Alpha / Bravo", "Alpha", "Song One", "Alpha, Bravo", Y, Y),
    ("Song One", "Alpha vs. Bravo", "Alpha", "Song One", "Alpha, Bravo", Y, Y),
    ("Song One", "Alpha vs Bravo", "Alpha", "Song One", "Alpha, Bravo", Y, Y),
    ("Song One", "Florence and the Machine", None, "Song One", "Florence + The Machine", Y, Y),
    ("Song One", "Florence + The Machine", None, "Song One", "Florence and the Machine", Y, Y),
    ("Song One", "Alpha, Bravo", "Alpha", "Song One (with Bravo)", "Alpha", Y, Y),
    ("Song One", "Alpha, Bravo", "Alpha", "Song One [With Bravo & Charlie]", "Alpha", Y, Y),
    # names with those characters inside them are one name each
    ("Song One", "AC/DC", None, "Song One", "AC/DC", Y, Y),
    ("Song One", "+44", None, "Song One", "+44", Y, Y),
    ("Song One", "M+M's", None, "Song One", "M+M's", Y, Y),
    ("Song One", "Sunn O)))", None, "Song One", "Sunn O)))", Y, Y),
    ("Song One", "Artist Vs Poet", None, "Song One", "Artist Vs Poet", Y, Y),
    ("Song One", "Queen + Adam Lambert", None, "Song One", "Queen + Adam Lambert", Y, Y),
    # by design (app._credits_agree): yours names someone the service names nowhere, so it's another recording to
    # Tidal's mark, though the syncs still take it as the song
    ("Song One", "Alpha, Bravo", "Alpha", "Song One", "Alpha", Y, N),
    ("Song One", "Alpha, Bravo, Charlie, Delta, Echo", "Alpha", "Song One", "Alpha", Y, N),
    ("Song One", "Alpha, Bravo", "Alpha", "Song One (With You)", "Alpha", Y, N),       # ("With You" doesn't name Bravo)
    ("Song One", "AC/DC, Bravo", "AC/DC", "Song One", "AC", Y, N),                      # (the syncs take a shared word; the mark doesn't)
    # no spaces round the slash or plus: one name to the split, as AC/DC and Akron/Family are, but marked as had when
    # the names stand whole in the other side's credit (review, 30 Nov, 8)
    ("Song One", "Alpha/Bravo", "Alpha", "Song One", "Alpha, Bravo", Y, Y),
    ("Song One", "Queen + Paul Rodgers", None, "Song One", "Queen+Paul Rodgers", Y, Y),
    ("Song One", "Whitford / St. Holmes", None, "Song One", "Whitford/St. Holmes", Y, Y),
    ("Song One", "Alpha, Bravo", "Alpha", "Song One", "Alphabet", Y, N),                # (not whole words: not named)
]
for lt_title, lt_artist, lt_aa, s_title, s_artist, want_in, want_mark in CASES:
    lib = matcher.Library([lt(1, lt_title, lt_artist, "The Album", 200000, lt_aa),
                           lt(2, "Other Tune", "Zulu", "Zed", 180000), lt(3, "Song Two", "Alpha", "The Album", 210000)])
    t = {"title": s_title, "artist": s_artist, "album": "The Album", "duration": 200500}
    got = (bool(app.in_library(lib, t)), bool(app.tidal_in_library(lib, t)))
    check(f"6: library {lt_title!r} by {lt_artist!r} / service {s_title!r} by {s_artist!r}: "
          f"{'in' if want_in else 'not in'} the library, {'marked' if want_mark else 'not marked'} as had",
          got == (want_in, want_mark), got)

print("inlibrary ok" if not fails else f"FAILED: {fails}")
sys.exit(1 if fails else 0)
