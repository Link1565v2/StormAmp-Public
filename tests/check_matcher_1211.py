"""Offline: the matcher's wrong sure matches found by the 11 Dec 2026 audit (finding 3, and 34's duplicates finder),
against made-up libraries: nothing is read from Plex.

Each "apart" case was a sure match ("high") for a DIFFERENT song before the fix, which an import confirms by itself
and Back to Plex / Both Ways count as "in the library". Each "still" case is the same song spelt another way and
must stay sure: Back to Plex takes out of a playlist whatever stops being a sure match, so a fix that loses one of
those is worse than the fault (the old-against-new proof over the real library is in fix-1211-matcher.md).

    python tests\\check_matcher_1211.py              (the matcher here)
    python tests\\check_matcher_1211.py <folder>     (the matcher.py and dupes.py in <folder>: an old one should fail)
"""
import os
import sys

HERE = os.path.dirname(os.path.abspath(__file__))
sys.path.insert(0, os.path.dirname(HERE))
if len(sys.argv) > 1:
    sys.path.insert(0, sys.argv[1])
import dupes  # noqa: E402
import matcher  # noqa: E402
from matcher import Library  # noqa: E402

bad, n = [], 0


def tr(rk, title, artist, album="Album", secs=200, file=None, aa=None):
    return {"ratingKey": str(rk), "title": title, "artist": artist, "albumArtist": aa or artist, "album": album,
            "duration": secs * 1000 if secs else None, "file": file or ""}


def svc(title, artist, album="", secs=None):
    """A song as a music service gives it (what Back to Plex and Both Ways match with)."""
    return {"title": title, "artist": artist, "album": album, "duration": secs * 1000 if secs else None}


def imp(title="", artist="", file="", secs=None):
    """A line of an imported playlist file, as parsers.py gives it."""
    return {"title": title, "artist": artist, "album": "", "duration": secs * 1000 if secs else None, "file": file,
            "idHint": None}


# (a song by somebody else, so no library here is one song only)
FILLER = [tr(90, "Some Other Song Entirely", "Somebody Else", "Elsewhere", 180), tr(91, "Bravo's Own Song", "Bravo", "B", 190),
          tr(92, "Alpha's Own Song", "Alpha", "A", 210)]


def apart(what, lib, entry):
    """Not surely the library's song: review or none."""
    global n
    n += 1
    m = Library([dict(t) for t in lib + FILLER]).match(dict(entry))
    if m["status"] in ("exact", "high"):
        bad.append(f"a different song taken as surely it: {what}: {m['status']} {m['method']} {m['score']}")


def still(what, lib, entry, want="1"):
    """Surely the library's own song, as it always was."""
    global n
    n += 1
    m = Library([dict(t) for t in lib + FILLER]).match(dict(entry))
    if m["status"] not in ("exact", "high") or m["ratingKey"] != want:
        bad.append(f"the same song no longer sure: {what}: {m['status']} {m['method']} {m['score']} -> {m['ratingKey']}")


# ---- a) titles and paths with no Latin letters
apart("メギツネ (Live) for ギミチョコ！！ (Live)", [tr(1, "ギミチョコ！！ (Live)", "BABYMETAL", "LIVE", 230)], svc("メギツネ (Live)", "BABYMETAL"))
apart("メギツネ (Live) for ギミチョコ！！ (Live), 10 s out", [tr(1, "ギミチョコ！！ (Live)", "BABYMETAL", "LIVE", 230)],
      svc("メギツネ (Live)", "BABYMETAL", secs=240))
apart("Группа крови 2 for Звезда по имени Солнце 2", [tr(1, "Звезда по имени Солнце 2", "Кино", "Альбом")], svc("Группа крови 2", "Кино"))
apart("a Cyrillic path for another one", [tr(1, "Группа крови", "Кино", "Группа крови", 285, r"L:\Music\Кино\Группа крови\01 - Группа крови.flac")],
      imp("Трасса Е-95", "Алиса", r"M:\Музыка\Алиса\Шестой лесничий\05 - Трасса.mp3", 250))
apart("a Japanese path for another one", [tr(1, "ギミチョコ！！", "BABYMETAL", "メタル", 230, r"L:\Music\BABYMETAL\メタル\03 - ギミチョコ！！.flac")],
      imp(file=r"M:\Old\BABYMETAL\別のアルバム\07 - メギツネ.mp3"))
if matcher.tail_norm_key(r"L:\Music\Кино\Группа крови\01 - Группа крови.flac") == matcher.tail_norm_key(r"M:\Музыка\Алиса\Шестой\05 - Трасса.mp3"):
    bad.append("two Cyrillic paths have one key")
if matcher.tail_norm_key(r"L:\Music\★\…\01 - !!!.flac") is not None:
    bad.append("a path with nothing readable in it has a key")
n += 2
# (a file name alone with nothing readable keeps its folders' key, as before: the real library's "!" and "...")
still("a backup's path to \"...\", the file since moved", [tr(1, "...", "Grinspoon", "Album", 200, r"L:\Music\Grinspoon\Album\05 - ....flac"),
      tr(2, "Chemical Heart", "Grinspoon", "Album", 230, r"L:\Music\Grinspoon\Album\04 - Chemical Heart.flac")],
      imp("...", "", r"K:\Old\Grinspoon\Album\05 - ....mp3", 200))
still("メギツネ asked for as itself", [tr(1, "メギツネ", "BABYMETAL", "メタル", 250), tr(2, "ギミチョコ！！", "BABYMETAL", "メタル", 230)],
      svc("メギツネ", "BABYMETAL", "メタル", 250))
still("ギミチョコ!! (half-width) asked for as ギミチョコ！！", [tr(1, "ギミチョコ！！ (Live)", "BABYMETAL", "LIVE", 230)],
      svc("ギミチョコ!! (Live)", "BABYMETAL", secs=230))
still("Sakura (桜) asked for as Sakura", [tr(1, "Sakura (桜)", "Someone", "Spring", 200)], svc("Sakura", "Someone", secs=200))
# (a nightly backup moved to another drive and format: its Japanese letters written "?" by the ANSI code page)
moved = r"K:\Old\Music\宇多田ヒカル\First Love\03 - First Love.mp3".encode("cp1252", "replace").decode("cp1252")
still("a backup's garbled path, the file since moved", [tr(1, "First Love", "宇多田ヒカル", "First Love", 257,
      r"M:\Music\宇多田ヒカル\First Love\03 - First Love.flac")], imp("First Love", "", moved, 257))

# ---- b) an unbracketed "with" isn't a featured artist unless it names one
apart("Alone With You for Alone", [tr(1, "Alone", "Heart", "Bad Animals", 218)], svc("Alone With You", "Heart"))
apart("Alone With You for Alone, 4 s out", [tr(1, "Alone", "Heart", "Bad Animals", 218)], svc("Alone With You", "Heart", secs=222))
apart("Alone for Alone With You", [tr(1, "Alone With You", "Heart", "Bad Animals", 218)], svc("Alone", "Heart"))
apart("Stay With Me for Stay", [tr(1, "Stay", "Sam Smith", "X", 172)], svc("Stay With Me", "Sam Smith", "In the Lonely Hour", 172.5))
# (the old-against-new proof's three kinds that first fell to review: a guest of one-letter words, a title with
# "with" in it already, a guest with a letter norm() drops)
still("Tik Tik Boom with T.I., the library's by Britney Spears feat. T.I.", [tr(1, "Tik Tik Boom", "Britney Spears feat. T.I.")],
      svc("Tik Tik Boom with T.I.", "Britney Spears"))
still("Chillin' with You with Jamie Lynn", [tr(1, "Chillin' with You", "Britney Spears feat. Jamie Lynn")],
      svc("Chillin' with You with Jamie Lynn", "Britney Spears"))
still("Porsche with MØ", [tr(1, "Porsche", "Charli XCX feat. MØ")], svc("Porsche with MØ", "Charli XCX"))
still("Riding With the King with B.B. King", [tr(1, "Riding With the King", "Eric Clapton & B.B. King")],
      svc("Riding With the King with B.B. King", "Eric Clapton"))
still("Song with Bravo, by Alpha & Bravo", [tr(1, "Song", "Alpha", "Album")], svc("Song with Bravo", "Alpha & Bravo"))
still("Song (with Bravo), Bravo named nowhere else", [tr(1, "Song", "Alpha", "Album")], svc("Song (with Bravo)", "Alpha"))
still("Song with Bravo, the library's by Alpha feat. Bravo", [tr(1, "Song", "Alpha feat. Bravo", "Album")], svc("Song with Bravo", "Alpha"))
still("Song with Bravo, the library's Song (feat. Bravo)", [tr(1, "Song (feat. Bravo)", "Alpha", "Album")], svc("Song with Bravo", "Alpha"))
still("Song (feat. Bravo), the library's Song", [tr(1, "Song", "Alpha", "Album")], svc("Song (feat. Bravo)", "Alpha"))
still("Song feat. Bravo, the library's Song", [tr(1, "Song", "Alpha", "Album")], svc("Song feat. Bravo", "Alpha"))
still("Alone With You (with Bravo) for Alone With You", [tr(1, "Alone With You", "Heart", "Bad Animals", 218)],
      svc("Alone With You (with Bravo)", "Heart", secs=218))
still("Alone With You (From the Film) for Alone With You", [tr(1, "Alone With You", "Heart", "Bad Animals", 218)],
      svc("Alone With You (From the Film)", "Heart", secs=218))

# ---- c) the same kind of tag, other words: another part, another guest
apart("(Part 1) for (Part 2)", [tr(1, "Tears Don't Fall (Part 2)", "Bullet for My Valentine", "Fever", 340)],
      svc("Tears Don't Fall (Part 1)", "Bullet for My Valentine"))
apart("(Part 1) for (Part 2), 4 s out", [tr(1, "Tears Don't Fall (Part 2)", "Bullet for My Valentine", "Fever", 340)],
      svc("Tears Don't Fall (Part 1)", "Bullet for My Valentine", secs=344))
apart("Pts. 1-5 for Pts. 6-9", [tr(1, "Shine On You Crazy Diamond, Pts. 6-9", "Pink Floyd", "WYWH", 750)],
      svc("Shine On You Crazy Diamond, Pts. 1-5", "Pink Floyd"))
apart("(feat. Bravo) for (feat. Alpha), Bravo in the library", [tr(1, "Song (feat. Alpha)", "Band", "Alb")],
      svc("Song (feat. Bravo)", "Band", secs=200))
W = "Another Brick in the Wall"
for lib_title, asked in (("Song (Part 2)", "Song, Pt. 2"), (W + " (Part II)", W + " Pt. 2"), (W + " (Parts I-V)", W + ", Pts. 1-5"),
                         (W + " (Part 1)", W + " (Parts 1 & 2)"), (W + ", Part Two", W + " (Part 2)"),
                         ("Song (feat. Bravo & Charlie)", "Song (feat. Charlie and Bravo)"), ("Song (feat. Bravo)", "Song (ft. BRAVO)"),
                         ("Song (feat. Bravo Smith)", "Song (feat. Bravo)"), ("Song (feat. A$AP Rocky)", "Song (feat. ASAP Rocky)"),
                         ("Song (feat. P!nk)", "Song (feat. Pink)"), ("Song (feat. Kanye West)", "Song (feat. Ye)"),
                         ("Song (feat. Bravo)", "Song (with Bravo)")):
    still(f"{lib_title} asked for as {asked}", [tr(1, lib_title, "Band", "Alb")], svc(asked, "Band", secs=200))

# ---- d) an import line naming no artist, anywhere: not sure on its title alone
hold = [tr(1, "Hold On", "Wilson Phillips", "Greatest Hits", 267, r"L:\Music\Wilson Phillips\Greatest Hits\01 - Hold On.flac")]
apart("an M3U path line, no EXTINF, another artist's folder", hold, imp(file=r"D:\Music\Santana\Shaman\05 - Hold On.mp3"))
apart("a CSV line with only a title", hold, imp("Hold On"))
still("a backup CSV line: title, length, a path elsewhere", hold, imp("Hold On", file=r"D:\Downloads\Hold On.flac", secs=267))
still("an M3U path line in the artist's folder", hold, imp(file=r"D:\Music\Wilson Phillips\Hits\01 - Hold On.mp3"))
still("a service song (never an import line)", hold, svc("Hold On", "Wilson Phillips"))

# ---- e) playlist duplicates (34): length and album count; and the library's (dupes.py) title rule


def grouped(ts):
    return any(g["kind"] == "song" for g in matcher.find_duplicates([dict(t) for t in ts]))


for what, ts, want in (
        ("Intro, 60 s on one album and 200 s on another", [tr(1, "Intro", "Korn", "A", 60), tr(2, "Intro", "Korn", "B", 200)], False),
        ("Intro, 60 s and 200 s on one album", [tr(1, "Intro", "Korn", "A", 60), tr(2, "Intro", "Korn", "A", 200)], True),
        ("a single and its album version, 6 s apart", [tr(1, "Song", "Band", "Single", 200), tr(2, "Song", "Band", "Album", 206)], True),
        ("Alone and Alone With You", [tr(1, "Alone", "Heart"), tr(2, "Alone With You", "Heart")], False),
        ("two Japanese titles", [tr(1, "ギミチョコ！！", "BABYMETAL"), tr(2, "メギツネ", "BABYMETAL")], False),
        ("one Japanese title twice", [tr(1, "メギツネ", "BABYMETAL", "A"), tr(2, "メギツネ", "BABYMETAL", "B")], True),
        ("Song with Bravo, by Alpha & Bravo, and Song", [tr(1, "Song with Bravo", "Alpha & Bravo"), tr(2, "Song", "Alpha & Bravo")], True)):
    n += 1
    if grouped(ts) != want:
        bad.append(f"playlist duplicates: {what}: {'not ' if want else ''}grouped as one song")
for what, ts, want in (("Alone and Alone With You", [tr(1, "Alone", "Heart"), tr(2, "Alone With You", "Heart", secs=201)], 0),
                       ("two Japanese titles", [tr(1, "ギミチョコ！！ (Live)", "BABYMETAL"), tr(2, "メギツネ (Live)", "BABYMETAL")], 0),
                       ("one Japanese title twice", [tr(1, "メギツネ", "BABYMETAL"), tr(2, "メギツネ", "BABYMETAL", "B")], 1)):
    n += 1
    got = len(dupes.find([dict(t) for t in ts])["groups"])
    if got != want:
        bad.append(f"library duplicates: {what}: {got} group(s), not {want}")

for b in bad:
    print("BAD", b)
print(f"{n} cases, {len(bad)} wrong")
print("all ok" if not bad else "FAILED")
sys.exit(1 if bad else 0)
