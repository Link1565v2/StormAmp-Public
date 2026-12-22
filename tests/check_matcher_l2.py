"""Offline: the matcher's bracketed versions (audit 2026-11-27 L2, done again after its review), against a made-up
library: nothing is read from Plex.

What L2 is for: a version named in BRACKETS on ONE side only - "Song (Acapella)", "Song (Interlude)",
"Song (Nightcore)", "Song (Part 2)" against plain "Song" - isn't taken as surely the same song. Nothing else may
change: Back to Plex matches every song again at each sync and takes out what's no longer sure, so a song that
stopped matching its own twin would be taken out of a playlist. The first try did that ("Intro" in a file named
"01 - Intro", "X, Pt. 2" against "X (Part 2)"), and was put back.

So this is a table. A broad list of pairs (every case the review proved, live and remaster ones, the part and
version spellings against each other, and several hundred twins under different file names) was run through the
matcher as it was before L2 (commit 12a9f48), and what it said is kept in matcher_l2_baseline.json. Every pair that
isn't a bracketed-on-one-side one must come out exactly as it did then: status, song and score. The ones that are
must not be sure any more; and where the library holds both the plain song and the version, each must find its own.
Playlist duplicates (matcher.find_duplicates, dupes._song) must group as they did.

    python tests\\check_matcher_l2.py
    python tests\\check_matcher_l2.py --record     (writes the table: ONLY with the matcher from before L2)
"""
import json
import os
import sys

HERE = os.path.dirname(os.path.abspath(__file__))
sys.path.insert(0, os.path.dirname(HERE))
import dupes  # noqa: E402
import matcher  # noqa: E402
from matcher import Library, norm  # noqa: E402

TABLE = os.path.join(HERE, "matcher_l2_baseline.json")
ARTIST, ALBUM, SECS = "Harbour Lights", "Low Tide", 200


def tr(rk, title, stem, album=ALBUM, secs=SECS, artist=ARTIST, ext="flac"):
    return {"ratingKey": rk, "title": title, "artist": artist, "albumArtist": artist, "album": album,
            "duration": secs * 1000, "file": rf"L:\Music\{artist}\{album}\{stem}.{ext}" if stem else ""}


def svc(title, album=ALBUM, secs=SECS, artist=ARTIST):
    """A song as a music service gives it (what Back to Plex and the artist pages match with)."""
    return {"title": title, "artist": artist, "album": album, "duration": secs * 1000}


def in_library(lib, t):
    """app.in_library's rule, as it is there (app.py isn't loaded here): the track that's surely this song."""
    m = lib.match({k: t[k] for k in ("title", "artist", "album", "duration")})
    if not m or m["status"] in ("exact", "high"):
        return m["ratingKey"] if m else None
    if m["status"] != "review":
        return None

    def same(c):
        return (norm(c["title"]) == norm(t["title"]) and norm(c["album"]) == norm(t["album"])
                and (matcher.artists_agree(c, t.get("artist")) or not lib.knows_artist(t.get("artist"))
                     or lib.linked(c, t.get("artist"))))
    found = None
    for n, c in enumerate(m.get("candidates") or [{"ratingKey": m.get("ratingKey")}]):
        c = lib.get(c["ratingKey"]) if c.get("ratingKey") else None
        out = abs((c["duration"] or 0) - t["duration"]) if c else None
        if c and out <= 3000 and ((n == 0 and m["score"] >= 0.95) or same(c)) and (found is None or out < found[0]):
            found = (out, c["ratingKey"])
    return found[1] if found else None


OTHER = ("9", "Some Other Song Entirely", "02 - Some Other Song Entirely")
NAMINGS = ("{n:02d} - {t}", "{n:02d}. {t}", "{n:02d} {t}", "{t}", "{a} - {t}", "1-{n:02d} {t}")

# Titles for the twins: plain ones, the words that are whole titles too, parts and versions in every spelling
TWINS = [
    "Intro", "Outro", "Interlude", "Skit", "Prelude", "Medley", "Reverb", "Nightcore", "Acapella", "A Cappella",
    "Mashup", "Megamix", "Chopped", "Screwed", "Boosted", "Part of Me", "Part II", "Pt. 2", "Live and Let Die",
    "Intro (Live)", "The Intro", "Intro to Nothing", "Outro for the Lost", "Interlude I", "Skit 3", "Medley of Hits",
    "Shine On, Pt. 2", "Shine On (Part 2)", "Shine On, Part II", "Shine On - Part 2", "Shine On (Pt. II)",
    "Another Brick in the Wall, Pt. 2", "Another Brick in the Wall (Part 2)", "Tears Don't Fall, Pt. 2",
    "Tears Don't Fall (Part 2)", "Paper Boats (Part One)", "Paper Boats, Part Two", "Paper Boats (Intro)",
    "Paper Boats (Interlude)", "Paper Boats (Outro)", "Paper Boats (Acapella)", "Paper Boats (A Cappella)",
    "Paper Boats (Nightcore)", "Paper Boats (Skit)", "Paper Boats (Medley)", "Paper Boats [Slowed + Reverb]",
    "Paper Boats (8D Audio)", "Paper Boats (Bass Boosted)", "Paper Boats (Chopped & Screwed)", "Paper Boats - Interlude",
    "Paper Boats - Intro", "Paper Boats (Live)", "Paper Boats - Live", "Paper Boats (Live at Wembley)",
    "Paper Boats (Acoustic)", "Paper Boats (Remastered)", "Paper Boats (2011 Remaster)", "Paper Boats - Remastered 2011",
    "Paper Boats (Radio Edit)", "Paper Boats (feat. June Ash)", "Paper Boats", "Song", "Morning Light",
    "Everything Is Going To Be Alright In The End", "Everything Is Going To Be Alright In The End (Part 2)",
    "Everything Is Going To Be Alright In The End (Interlude)", "U", "22", "Cell-0", "Hello, Goodbye, Hello",
]

# The same part, or the same version, spelt differently on the two sides: each against each
PARTS = ["{x}, Pt. 2", "{x} (Part 2)", "{x} (Part II)", "{x} - Part 2", "{x} Pt. 2", "{x} (Pt. 2)", "{x}: Part Two",
         "{x} (Part Two)", "{x}, Part II", "{x} [Pt. II]"]
WORDS = {"Intro": ["{x} (Intro)", "{x} - Intro", "{x}: Intro", "{x} Intro", "{x} [Intro]"],
         "Interlude": ["{x} (Interlude)", "{x} - Interlude", "{x}: Interlude", "{x} Interlude"],
         "Outro": ["{x} (Outro)", "{x} - Outro", "{x} Outro"],
         "Acapella": ["{x} (Acapella)", "{x} (A Cappella)", "{x} (Acappella)", "{x} - Acapella", "{x} [A Cappella Version]"],
         "Nightcore": ["{x} (Nightcore)", "{x} - Nightcore", "{x} [Nightcore Version]"],
         "Skit": ["{x} (Skit)", "{x} - Skit", "{x} Skit"],
         "Medley": ["{x} (Medley)", "{x} - Medley", "{x} Medley"]}
BASES = ("Song", "Paper Boats", "Another Brick in the Wall", "Everything Is Going To Be Alright In The End")

# L2 itself: one of these in brackets on one side, the plain song on the other
TAGS = ["(Acapella)", "(A Cappella)", "(Acappella)", "(Interlude)", "(Nightcore)", "(Part 2)", "(Pt. II)", "[Pt. 2]",
        "(Part Two)", "(Intro)", "(Outro)", "(Skit)", "(Prelude)", "(Medley)", "(Mashup)", "(Megamix)",
        "(Daycore)", "(Reverb)", "[Slowed + Reverb]", "(8D Audio)", "(Bass Boosted)", "(Chopped & Screwed)",
        "(Nightcore Version)", "(Acapella Version)"]
# ...and these, which were never the plain song (or always were): as before
OLD_TAGS = ["(Live)", "(Acoustic)", "(Demo)", "(Remix)", "(Instrumental)", "(Radio Edit)", "(Karaoke Version)",
            "(Remastered)", "(2011 Remaster)", "(Deluxe Edition)", "(Explicit)", "(Bonus Track)", "(feat. June Ash)",
            "(Album Version)", "(From the Film)", "(Reprise)"]


def cases():
    """[(id, kind, library tracks, entry)]. kind: "same" (as before L2, exactly), "apart" (bracketed on one side:
    not sure any more), "own" (the library has the plain song and the version: each finds its own, surely)."""
    out = []

    def add(cid, kind, tracks, entry):
        out.append((cid, kind, tracks, entry))
    # ---- twins: the same title on both sides, the file named every way, asked every way
    for i, t in enumerate(TWINS):
        for j, naming in enumerate(NAMINGS):
            stem = naming.format(n=i % 20 + 1, t=t, a=ARTIST)
            lib = [tr("1", t, stem), tr(*OTHER)]
            add(f"twin/{t}/{naming}/same album", "same", lib, svc(t))
            add(f"twin/{t}/{naming}/deluxe album", "same", lib, svc(t, ALBUM + " (Deluxe)"))
            add(f"twin/{t}/{naming}/other case", "same", lib, svc(t.upper()))
            # (from a playlist file: the path's wrong and named another way, so it's the names that match)
            other = NAMINGS[(j + 1) % len(NAMINGS)].format(n=i % 20 + 1, t=t, a=ARTIST)
            add(f"twin/{t}/{naming}/a file elsewhere", "same", lib,
                {"file": rf"D:\Downloads\{other}.mp3", "duration": SECS * 1000, "artist": ARTIST})
        add(f"twin/{t}/no file", "same", [tr("1", t, ""), tr("9", OTHER[1], "")], svc(t))
    # ---- the same part, the same version, spelt differently: each against each
    for x in BASES:
        for a in PARTS:
            for b in PARTS:
                add(f"part/{a.format(x=x)} | {b.format(x=x)}", "same",
                    [tr("1", a.format(x=x), "05 - " + a.format(x=x).replace(":", "")), tr(*OTHER)], svc(b.format(x=x)))
        for word, forms in WORDS.items():
            for a in forms:
                for b in forms:
                    add(f"word/{a.format(x=x)} | {b.format(x=x)}", "same",
                        [tr("1", a.format(x=x), "05 - " + a.format(x=x).replace(":", "")), tr(*OTHER)], svc(b.format(x=x)))
    # ---- L2: bracketed on one side only
    for x in BASES:
        for tag in TAGS:
            v = f"{x} {tag}"
            add(f"apart/library {x} | asked {v}", "apart", [tr("1", x, "03 - " + x), tr(*OTHER)], svc(v))
            add(f"apart/library {v} | asked {x}", "apart", [tr("1", v, "03 - " + v), tr(*OTHER)], svc(x))
            both = [tr("1", x, "03 - " + x), tr("2", v, "09 - " + v), tr(*OTHER)]
            add(f"own/{x} and {v} in the library | asked {x}", "own:1", both, svc(x))
            add(f"own/{x} and {v} in the library | asked {v}", "own:2", both, svc(v))
        for tag in OLD_TAGS:
            v = f"{x} {tag}"
            add(f"old/library {x} | asked {v}", "same", [tr("1", x, "03 - " + x), tr(*OTHER)], svc(v))
            add(f"old/library {v} | asked {x}", "same", [tr("1", v, "03 - " + v), tr(*OTHER)], svc(x))
            both = [tr("1", x, "03 - " + x), tr("2", v, "09 - " + v), tr(*OTHER)]
            add(f"old/{x} and {v} in the library | asked {x}", "same", both, svc(x))
            add(f"old/{x} and {v} in the library | asked {v}", "same", both, svc(v))
    # ---- the words as whole titles, against other titles: nothing in brackets, nothing changes
    whole = ["Intro", "Outro", "Interlude", "Skit", "Prelude", "Medley", "Reverb", "Intro II", "Interlude 2"]
    for a in whole:
        for b in whole:
            if a != b:
                add(f"whole/{a} | {b}", "same", [tr("1", a, "01 - " + a), tr(*OTHER)], svc(b))
    # ---- the review's own cases (scratchpad review-sync/prove.py, p2.py)
    proved = [("Intro", "01 - Intro", "The Album", "Intro", "The Album (Deluxe)"),
              ("Intro", "01 - Intro", "The Album", "Intro", "The Album"),
              ("Intro", "01. Intro", "The Album", "Intro", "The Album (Deluxe)"),
              ("Outro", "12 - Outro", "The Album", "Outro", "The Album (Deluxe)"),
              ("Interlude", "06 - Interlude", "The Album", "Interlude", "The Album (Deluxe)"),
              ("Skit", "03 - Skit", "The Album", "Skit", "The Album (Deluxe)"),
              ("Medley", "09 - Medley", "The Album", "Medley", "The Album (Deluxe)"),
              ("Reverb", "04 - Reverb", "The Album", "Reverb", "The Album (Deluxe)"),
              ("Tears Don't Fall, Pt. 2", "05 - Tears Don't Fall, Pt. 2", "Fever", "Tears Don't Fall, Pt. 2", "Fever (Deluxe)"),
              ("Tears Don't Fall (Part 2)", "05 - Tears Don't Fall (Part 2)", "Fever", "Tears Don't Fall (Part 2)", "Fever (Deluxe)"),
              ("Tears Don't Fall (Part 2)", "05 - Tears Don't Fall (Part 2)", "Fever", "Tears Don't Fall, Pt. 2", "Fever"),
              ("Part of Me", "02 - Part of Me", "Teenage Dream", "Part of Me", "Teenage Dream (Complete)"),
              ("Live and Let Die", "02 - Live and Let Die", "Greatest", "Live and Let Die", "Greatest (Deluxe)"),
              ("Song (Intro)", "01 - Song (Intro)", "A", "Song (Intro)", "A (Deluxe)"),
              ("Song (Pt. 1)", "01 - Song (Pt. 1)", "A", "Song (Part One)", "A (Deluxe)"),
              ("Song", "01 - Song", "A", "Song", "A (Deluxe)")]
    for lt, stem, la, st, sa in proved:
        add(f"proved/{lt} [{stem}] on {la} | {st} on {sa}", "same",
            [tr("1", lt, stem, la, artist="Artist"), tr("2", "Other Song", "02 - Other Song", la, 180, artist="Artist")],
            svc(st, sa, artist="Artist"))
    wall = [tr("1", "Another Brick in the Wall (Part 1)", "03. Another Brick in the Wall (Part 1)", "The Wall", 191, "Pink Floyd"),
            tr("2", "Another Brick in the Wall (Part 2)", "05. Another Brick in the Wall (Part 2)", "The Wall", 239, "Pink Floyd"),
            tr("3", "Intro", "01 - Intro", "The Wall", 60, "Pink Floyd"),
            tr("4", "Shine On, Pt. 2", "07 - Shine On, Pt. 2", "The Wall", 200, "Pink Floyd")]
    for title, secs, album in (("Another Brick in the Wall, Pt. 2", 239, "The Wall"), ("Another Brick In The Wall (Part 2)", 239, "The Wall"),
                               ("Another Brick in the Wall, Pt. 1", 191, "The Wall"), ("Intro", 60, "The Wall (Remastered)"),
                               ("Shine On, Pt. 2", 200, "The Wall (2011 Remastered Version)")):
        add(f"proved/the wall | {title} on {album}", "same", wall, svc(title, album, secs, "Pink Floyd"))
    # ---- check_import's own bracket cases, and live ones with the length off
    for x in ("Intro", "Paper Boats"):
        for secs in (200, 204, 212, 260):
            add(f"length/{x} | {x} (Live), {secs} s", "same", [tr("1", x, "01 - " + x), tr(*OTHER)], svc(f"{x} (Live)", secs=secs))
            add(f"length/{x} | {x}, {secs} s", "same", [tr("1", x, "01 - " + x), tr(*OTHER)], svc(x, secs=secs))
    assert len({c[0] for c in out}) == len(out), "two cases of one name"
    return out


def groups():
    """Playlist duplicates and the library's duplicate songs: how these pairs group (as text, to compare)."""
    out = {}
    pairs = {
        "part 2 twins": [tr("1", "Tears Don't Fall (Part 2)", "05. Tears Dont Fall (Part 2)", "Fever", 300, "BFMV"),
                         tr("2", "Tears Don't Fall, Pt. 2", "05. Tears Dont Fall, Pt. 2", "Fever (Tour Edition)", 300, "BFMV")],
        "Intro twins (dash stem and none)": [tr("1", "Intro", "01 - Intro", "X", 60, "A"), tr("2", "Intro", "01 Intro", "X", 60, "A", "mp3")],
        "part 1 and part 2": [tr("1", "Shine On (Part 1)", "01 - Shine On (Part 1)"), tr("2", "Shine On (Part 2)", "02 - Shine On (Part 2)")],
        "plain and acapella": [tr("1", "Paper Boats", "01 - Paper Boats"), tr("2", "Paper Boats (Acapella)", "02 - Paper Boats (Acapella)")],
        "plain and interlude": [tr("1", "Paper Boats", "01 - Paper Boats"), tr("2", "Paper Boats (Interlude)", "02 - Paper Boats (Interlude)")],
        "plain and live": [tr("1", "Paper Boats", "01 - Paper Boats"), tr("2", "Paper Boats (Live)", "02 - Paper Boats (Live)")],
        "Outro twins": [tr("1", "Outro", "12 - Outro"), tr("2", "Outro", "12. Outro", "Low Tide (Deluxe)")],
        "Interlude, FLAC and MP3": [tr("1", "Interlude", "06 - Interlude"), tr("2", "Interlude", "06 Interlude", ext="mp3")],
    }
    for name, ts in pairs.items():
        out["playlist/" + name] = repr(matcher.find_duplicates(ts))
        out["library/" + name] = repr([dupes._song(t) for t in ts]) + f" {len(dupes.find(ts)['groups'])} group(s)"
    return out


def run():
    got = {}
    for cid, kind, tracks, entry in cases():
        lib = Library([dict(t) for t in tracks])
        m = lib.match(entry)
        sure = in_library(lib, entry) if entry.get("title") else None
        got[cid] = [m["status"], m["ratingKey"], m["score"], sure]
    return got


if "--record" in sys.argv:
    with open(TABLE, "w", encoding="utf-8", newline="\n") as f:
        json.dump({"matches": run(), "groups": groups()}, f, ensure_ascii=False, indent=0, sort_keys=True)
        f.write("\n")
    print(f"written: {TABLE} ({len(run())} pairs)")
    sys.exit(0)

with open(TABLE, encoding="utf-8") as f:
    table = json.load(f)
got, bad, n = run(), [], {"same": 0, "apart": 0, "own": 0}
if set(got) != set(table["matches"]):
    bad.append(f"the table isn't of these pairs ({len(set(got) ^ set(table['matches']))} differ): it's from another list")
for cid, kind, tracks, entry in cases():
    was, now = table["matches"].get(cid), got[cid]
    n[kind.split(":")[0]] += 1
    if kind == "same":
        if now != was:
            bad.append(f"changed: {cid}: was {was}, now {now}")
    elif kind == "apart":
        # (not sure, by the matcher or by app.in_library; still offered for review, as "(Live)" is)
        if now[0] not in ("review", "none") or now[3] is not None:
            bad.append(f"a bracketed version taken for the plain song: {cid}: {now} (before L2: {was})")
    else:
        want = kind.split(":")[1]
        if now[0] != "high" or now[1] != want or now[3] != want:
            bad.append(f"the library has both, and it didn't surely find its own: {cid}: {now} (before L2: {was})")
# A title that only has a mark's letters inside another word ("core" in Hardcore, "chop" in Chop Suey, "mash" in
# Smashed, "intro" in Introduction), or another mark altogether, doesn't have that mark: its bracketed version isn't
# surely it, either way round (audit 2026-11-29: 8474f65 looked for those letters anywhere, and any one of them
# excused every mark, so these came out "high").
INSIDE = [("Hardcore Superstar", "(8D)"), ("Hardcore Superstar", "(Reverb)"), ("Hardcore Will Never Die, But You Will", "(Skit)"),
          ("Chop Suey!", "(8D)"), ("Chop Suey!", "(Nightcore)"), ("Introduction to the Snow and the Mountains", "(Reverb)"),
          ("Smashed Into Pieces Of Broken Glass Again", "(Intro)"), ("The Encore That Nobody Asked For Tonight", "(8D)"),
          ("Chopping Down the Tree of Everlasting Life", "(Acapella)"), ("Scores of Angels Singing in the Rain", "(Nightcore)"),
          ("Screwdriver Blues From The Corner Bar", "(8D)"), ("Rocket Booster Burning Out Tonight", "(Skit)"),
          ("Intro to the Long Way Home Again", "(Reverb)"), ("The Long Interlude Before The Morning", "(8D)"),
          ("House Party", "(Part 2)"), ("Life of the Party", "(Pt. 2)"), ("Party Hard Tonight", "(Part II)"),
          ("Part of Me", "(Pt. 2)"), ("Part-Time Lover", "(Part 2)"), ("Parts Unknown", "(Pt. II)")]
for x, tag in INSIDE:
    v = f"{x} {tag}"
    for lib_title, asked in ((x, v), (v, x)):
        m = Library([tr("1", lib_title, "03 - " + lib_title), tr(*OTHER)]).match(svc(asked, album=ALBUM + " (Deluxe)"))
        if m["status"] not in ("review", "none"):
            bad.append(f"a bracketed version taken for the plain song (letters inside a word): {lib_title!r} asked as {asked!r}: "
                       f"{m['status']} {m['score']:.3f}")
# ...and what was sure before that change still is (the review of it, 30 Nov: a part with something after it, a part's
# number spelt two ways beside another tag, and a mark misspelt)
STILL = [("Song (Part II)", "Song (Part II) [Explicit]"), ("Song (Part II)", "Song (Part II) [Remastered]"),
         ("Song (Part II)", "Song (Part II) (Bonus Track)"), ("Song (Pt. II)", "Song (Pt. II) (Album Version)"),
         ("Song (Part IV)", "Song (Part IV) - Remastered 2011"), ("Song (Part I)", "Song (Part I) - EP"),
         ("Song (Part II) [2011 Remaster]", "Song (Part II) - Remastered"), ("Song (Part 1) [Live]", "Song (Part I) [Live]"),
         ("Song (Part 2) [Acoustic]", "Song (Part II) [Acoustic]"), ("Song (Part 2) [Remix]", "Song Part II (Remix)"),
         ("Song (Part 1) [feat. Guest]", "Song, Pt. I (feat. Guest)"), ("Song (Part 2: The Return)", "Song, Pt. II: The Return"),
         ("Song (Acapella)", "Song (Accapella)"), ("Song (Nightcore)", "Song (Nightcored)"),
         ("Song (Chopped & Screwed)", "Song (Chop & Screw)"), ("Shine On PartII", "Shine On (Part II)"),
         ("Shine On, PtII", "Shine On (Pt. II)"), ("Shine On PartOne", "Shine On (Part One)"), ("Shine On Part2", "Shine On (Part 2)")]
for a, b in STILL:
    for lib_title, asked in ((a, b), (b, a)):
        m = Library([tr("1", lib_title, "03 - " + lib_title), tr(*OTHER)]).match(svc(asked))
        if matcher._marks_differ(matcher._marks(lib_title), matcher._marks(asked)) or m["ratingKey"] != "1" or m["score"] < 0.9:
            bad.append(f"the same song's marks read as different: {lib_title!r} asked as {asked!r} ({m['status']} {m['score']:.3f})")
# every mark _marks knows is one the quick look sees (or it would never be read at all)
for w in list(matcher._VARIANT) + ["part 2", "pt ii", "part one"]:
    if not matcher._VARIANT_LOOSE.search(w):
        bad.append(f"the quick look misses a mark: {w!r}")
# The same mark spelt two ways, or with an accent on one side, is the same song: sure both ways round, as before L2
# (second review, 27 Nov: the first redo sent these to review, and Back to Plex would have let them go). The album
# differs too, so app.in_library's "same title and album" doesn't rescue a penalised one.
SPELT = [("Carmen (Prélude)", "Carmen (Prelude)"), ("Song (Pt. 1 & 2)", "Song, Parts 1 & 2"), ("Song (Pts. 1-5)", "Song (Pt. 1-5)"),
         ("Song (Parts 1 & 2)", "Song (Part 1 & 2)"), ("Song (Part A)", "Song (Part 1)"), ("Song (Mash-Up)", "Song (Mashup)"),
         ("Song (Night Core)", "Song (Nightcore)"), ("Song (8-D Audio)", "Song (8D Audio)"), ("Song (Bass Boost)", "Song (Bass Boosted)"),
         ("Song (Acapela)", "Song (Acapella)"), ("Song (Part2)", "Song (Part 2)")]
for a, b in SPELT:
    for lib_title, asked in ((a, b), (b, a)):
        lib = Library([tr("1", lib_title, "03 - " + lib_title), tr(*OTHER)])
        m = lib.match(svc(asked, album=ALBUM + " (Deluxe)"))
        plain = Library([tr("1", lib_title, "03 - " + lib_title), tr(*OTHER)]).match(svc(lib_title, album=ALBUM + " (Deluxe)"))
        # (as sure as the title against itself, less only what the spelling costs: never the 10% a missing mark does)
        if m["status"] != plain["status"] and m["score"] < 0.9:
            bad.append(f"the same mark spelt two ways taken for a different version: {lib_title!r} asked as {asked!r}: "
                       f"{m['status']} {m['score']:.3f} (itself: {plain['status']} {plain['score']:.3f})")
m = Library([tr("1", "Song (Part I Never Knew)", "03 - Song (Part I Never Knew)"), tr(*OTHER)]).match(svc("Song"))
if m["status"] not in ("high", "exact"):
    bad.append(f"\"(Part I Never Knew)\" read as a numbered part: {m['status']} {m['score']:.3f}")
n["spelt"] = 2 * len(SPELT) + 1

# Who a credit names (audit 2026-11-30, 6: "Alpha Featuring Bravo" came out as "Alpha" and "uring Bravo", and "+",
# " / " and "vs" weren't read as joining two names). A name with one of those inside it stays one name.
SPLITS = [("Alpha Featuring Bravo", ["Alpha", "Bravo"]), ("Alpha featuring Bravo & Charlie", ["Alpha", "Bravo", "Charlie"]),
          ("Alpha feat. Bravo", ["Alpha", "Bravo"]), ("Alpha feat Bravo", ["Alpha", "Bravo"]), ("Alpha ft. Bravo", ["Alpha", "Bravo"]),
          ("Alpha ft Bravo", ["Alpha", "Bravo"]), ("Alpha + Bravo", ["Alpha", "Bravo"]), ("Alpha / Bravo", ["Alpha", "Bravo"]),
          ("Alpha vs. Bravo", ["Alpha", "Bravo"]), ("Alpha vs Bravo", ["Alpha", "Bravo"]), ("Alpha VS. Bravo", ["Alpha", "Bravo"]),
          ("Alpha, Bravo; Charlie x Delta with Echo and Foxtrot", ["Alpha", "Bravo", "Charlie", "Delta", "Echo", "Foxtrot"]),
          ("Charli XCX feat. Tove Lo + ALMA", ["Charli XCX", "Tove Lo", "ALMA"]),
          ("Florence + The Machine", ["Florence", "The Machine"]), ("Florence and the Machine", ["Florence", "the Machine"]),
          ("AC/DC", ["AC/DC"]), ("Akron/Family", ["Akron/Family"]), ("+44", ["+44"]), ("M+M's", ["M+M's"]),
          ("Sunn O)))", ["Sunn O)))"]), ("A/B Testing", ["A/B Testing"]), ("Featurecast", ["Featurecast"]),
          ("Ftampa", ["Ftampa"]), ("Elvis", ["Elvis"]), ("Vsauce", ["Vsauce"]), ("P!nk", ["P!nk"]), ("blink-182", ["blink-182"])]
for name, want in SPLITS:
    if matcher._ARTIST_SPLIT.split(name) != want:
        bad.append(f"who {name!r} names: {matcher._ARTIST_SPLIT.split(name)}, not {want}")
    if matcher.primary_artist(name) != norm(want[0]):
        bad.append(f"the first artist of {name!r}: {matcher.primary_artist(name)!r}")
# Is a library song by the people a service names (matcher.artists_agree, for app.in_library: audit 2026-11-30, 5)
BY = [("Wilson Phillips", None, "Santana", False), ("Alpha", None, "Bravo", False), ("Alpha, Bravo", None, "Charlie & Delta", False),
      ("Florence and the Machine", None, "Florence + The Machine", True), ("Alpha feat. Bravo", "Alpha", "Alpha, Bravo", True),
      ("Alpha", None, "Alpha, Bravo", True), ("Alpha, Bravo", None, "Alpha", True), ("Bravo & Alpha", None, "Alpha", True),
      ("Alpha", "Various Artists", "Alpha", True), ("Alpha", "Various Artists", "Bravo", False),
      ("Various Artists", "Various Artists", "Bravo", True), ("", "", "Bravo", True), ("Alpha", None, "", True),
      ("Bravo", "Alpha", "Alpha", True), ("LØLØ", None, "LOLO", True), ("Älpha", None, "Alpha", True),
      ("Alpha Featuring Bravo", None, "Bravo", True), ("AC/DC", None, "AC/DC", True),
      # the same people written another way are never refused (the review of the first try, 30 Nov: it refused these)
      ("The Cure", None, "Cure", True), ("Cure", None, "The Cure", True), ("Eagles", None, "The Eagles", True),
      ("The Beatles", None, "Beatles", True), ("Ghost", None, "Ghost B.C.", True), ("Ghost B.C.", None, "Ghost", True),
      ("Tubeway Army featuring Gary Numan", None, "Gary Numan", True), ("P!nk", None, "Pink", True), ("2Pac", None, "Tupac", True),
      ("Florence + The Machine", None, "Florence and the Machine", True), ("The The", None, "The The", True),
      # names nobody that can be read: agrees with anyone
      ("[unknown]", None, "Bravo", True), ("V.A.", "V.A.", "Bravo", True), ("Various Artist", None, "Bravo", True),
      ("ももいろクローバー", None, "Momoiro Clover", True), ("!!!", None, "Chk Chk Chk", True), ("Alpha", None, "ももいろ", True),
      # a shared word passes, though they're different people: no worse than before the artist was looked at at all
      ("AC/DC", None, "DC Talk", True), ("Tom Petty and the Heartbreakers", None, "Johnny Thunders & The Heartbreakers", True),
      # clearly someone else: sharing only "the", "and", "feat" isn't sharing a name
      ("The Cure", None, "The Clash", False), ("Alpha and Bravo", None, "Charlie and Delta", False),
      # ...nor is sharing a little word or a title (second review, 30 Nov); a name of only such words is still itself
      ("Motionless in White", None, "In Flames", False), ("Of Mice & Men", None, "Queens of the Stone Age", False),
      ("DJ Snake", None, "DJ Shadow", False), ("Los Lobos", None, "Los Bravos", False), ("John Lennon", None, "Elton John", True),
      ("The The", None, "The The", True), ("A", None, "A", True), ("DJ Me", None, "DJ Me", True), ("M.I.A.", None, "MIA", True),
      ("Alpha feat. Bravo", None, "Charlie feat. Delta", False), ("Metallica", None, "Megadeth", False)]
for artist, album_artist, asked, want in BY:
    t = {"artist": artist, "albumArtist": artist if album_artist is None else album_artist}
    if matcher.artists_agree(t, asked) != want:
        bad.append(f"a song by {artist!r} (album by {t['albumArtist']!r}) asked for as {asked!r}: {'not ' if want else ''}the same people")
# A name the library has whole ("Queen + Paul Rodgers"), asked for with a guest after it: still found. Its title has
# a bracket, so it's only found by its artist - and reading "+" and "vs" as joining names lost these three of the
# real library's songs, old against new, until the whole name was tried as well (matcher._ARTIST_LIST, 30 Nov)
WHOLE = [("Small (reprise)", "Queen + Paul Rodgers"), ("Roadhouse Blues (Crystal Method remix)", "The Crystal Method vs. The Doors"),
         ("Just for One Day (Heroes) (extended version)", "David Guetta vs. David Bowie"), ("Small (reprise)", "Alpha / Bravo")]
# (the other songs make "reprise" the title's rarest word, as it is in a real library: then the title alone doesn't
# bring the song up, only its artist does)
CROWD = [("5", "Reprise", "Someone Else"), ("6", "Small Town", "Another Band"), ("7", "Small Hours", "Third Band"),
         ("8", "Paper Boats and Small Things", "Fourth Band")]
for title, artist in WHOLE:
    lib = Library([tr("1", title, "03 - " + title, artist=artist), tr(*OTHER)] + [tr(k, t, "01 - " + t, artist=a) for k, t, a in CROWD])
    for asked in (artist, artist + ", A Guest", artist + " feat. A Guest"):
        if in_library(lib, svc(title, artist=asked)) != "1":
            bad.append(f"{title!r} by {artist!r} isn't found when asked for as by {asked!r}: {lib.match(svc(title, artist=asked))['status']}")
# ...and a different artist's song of the same title, album and length isn't surely yours; the same artist's still is
# (a live album, which the matcher alone leaves at "review")
hold = Library([tr("1", "Hold On", "03 - Hold On", album="Greatest Hits", secs=266, artist="Wilson Phillips"), tr(*OTHER),
                tr("3", "Oye Como Va", "01 - Oye Como Va", album="Abraxas", artist="Santana")])
if in_library(hold, svc("Hold On", album="Greatest Hits", secs=268, artist="Santana")) is not None:
    bad.append("another artist's song of the same title, album and length is taken as in the library")
# ...but an artist the library has no songs by may be another name for the same act (Cat Stevens, Yusuf): found, as
# it always was (the second review, 30 Nov; Library.knows_artist)
if in_library(hold, svc("Hold On", album="Greatest Hits", secs=268, artist="A Name The Library Hasn't")) != "1":
    bad.append("the library's song isn't found when asked for under a name the library has nothing by")
if not hold.knows_artist("Santana") or not hold.knows_artist("The Santana, Guest") or hold.knows_artist("Guest") \
        or hold.knows_artist("Various Artists"):
    bad.append("which artists the library has as artists in their own right")
for who in ("Wilson Phillips", "Wilson Phillips, Guest", "Wilson Phillips feat. Guest"):
    if in_library(hold, svc("Hold On", album="Greatest Hits", secs=268, artist=who)) != "1":
        bad.append(f"the library's own song isn't found when asked for as by {who!r}")
n["who"] = len(SPLITS) + len(BY) + 4

grp = groups()
for name, text in table["groups"].items():
    if grp.get(name) != text:
        bad.append(f"duplicates group differently: {name}: was {text}, now {grp.get(name)}")
changed = sum(1 for cid, kind, *_ in cases() if kind != "same" and got[cid][:2] != table["matches"][cid][:2])
print(f"{n['same']} pairs as before L2, {n['apart']} bracketed on one side not sure, {n['own']} with both in the library "
      f"({changed} of those two kinds differ from before), {len(table['groups'])} duplicate groupings, {n['who']} about who a song is by")
for b in bad[:40]:
    print("  BAD " + b)
print("all ok" if not bad else f"{len(bad)} FAILED")
sys.exit(1 if bad else 0)
