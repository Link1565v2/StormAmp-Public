"""Checks importing backups whose paths are off (matcher.py, parsers.py) against a made-up
library: nothing is read from Plex.

    python tests\\check_import.py
"""
import os
import sys

sys.path.insert(0, os.path.dirname(os.path.dirname(os.path.abspath(__file__))))
from matcher import Library  # noqa: E402
from parsers import parse_file  # noqa: E402


def tr(rk, file, title, artist, album, secs):
    return {"ratingKey": rk, "file": file, "title": title, "artist": artist, "albumArtist": artist,
            "album": album, "duration": secs * 1000}


LIB = Library([
    tr("101", r"M:\Music\Apocalyptica\Cell-0\01 - Ashes of the Modern World.flac", "Ashes of the Modern World", "Apocalyptica", "Cell-0", 312),
    tr("102", r"M:\Music\Apocalyptica\Cell-0\02 - Cell-0.flac", "Cell-0", "Apocalyptica", "Cell-0", 593),
    tr("103", r"M:\Music\Simon & Garfunkel\Bookends\05 - Hello, Goodbye, Hello.flac", "Hello, Goodbye, Hello", "Simon & Garfunkel", "Bookends", 180),
    tr("104", r"M:\Music\宇多田ヒカル\First Love\03 - First Love.flac", "First Love", "宇多田ヒカル", "First Love", 257),
    tr("105", r"M:\Music\Café Tacvba\Re\01 - El Aparato.flac", "El Aparato", "Café Tacvba", "Re", 201),
    # the same file in two library folders
    tr("106", r"L:\Music\Fever 333\Strength in Numb333rs\01 - Burn It.flac", "Burn It", "Fever 333", "Strength in Numb333rs", 205),
    tr("107", r"M:\Music\Fever 333\Strength in Numb333rs\01 - Burn It.flac", "Burn It", "Fever 333", "Strength in Numb333rs", 205),
    # one path, two different tracks (a mistake in the library)
    tr("108", r"L:\Music\X\Y\01 - Intro.mp3", "Intro", "X", "Y", 60),
    tr("109", r"M:\Music\X\Y\01 - Intro.mp3", "Intro (Live)", "X", "Y", 95),
    tr("112", r"M:\Music\Łona i Webber\Śpiewnik Ő\01 - Żółw.flac", "Żółw", "Łona i Webber", "Śpiewnik Ő", 199),
    tr("110",r"M:\Music\Bad Omens\The Death of Peace of Mind\03 - Like a Villain.flac", "Like A Villain", "Bad Omens", "The Death of Peace of Mind", 225),
    tr("111", r"M:\Music\Bad Omens\Finding God Before God Finds Me\03 - Burning Out.flac", "Burning Out", "Bad Omens", "Finding God Before God Finds Me", 241),
])
fails = 0


def check(what, entries, want):
    """want: [(status, method or None, ratingKey)] per entry."""
    global fails
    for e, (st, method, rk) in zip(entries, want):
        r = LIB.match(e)
        ok = r["status"] == st and (method is None or r["method"] == method) and r["ratingKey"] == rk
        if not ok:
            fails += 1
        print(("  ok  " if ok else "  BAD ") + f"{what}: {e.get('file') or e.get('display')} -> "
              f"{r['status']} {r['method']} {r['ratingKey']} {r['score']}")
    assert len(entries) == len(want), (len(entries), len(want))


# ---- the nightly CSV (playlistbackup.py): commas dropped, ANSI code page, a stale id
rows = ["playlist_order,metadata_id,title,metadata_type,duration_ms,file_path",
        r"1,999,Hello Goodbye Hello,track,180000,M:\Music\Simon & Garfunkel\Bookends\05 - Hello Goodbye Hello.flac",
        "2,700,First Love,track,257000,M:\\Music\\" +"宇多田ヒカル".encode("cp1252", "replace").decode("cp1252") + r"\First Love\03 - First Love.flac",
        r"3,701,El Aparato,track,201000,M:\Music\Café Tacvba\Re\01 - El Aparato.flac",
        r"4,555,Burn It,track,205000,K:\Old\Music\Fever 333\Strength in Numb333rs\01 - Burn It.flac",
        r"5,556,Intro,track,60000,K:\Music\X\Y\01 - Intro.mp3",
        r"6,557,Like A Villain,track,225000,D:\Downloads\Like A Villain.flac",
        r"7,558,Żółw,track,199000,M:\Music\Łona i Webber\Śpiewnik Ő\01 - Żółw.flac"]
# (written as playlistbackup.py writes it: Windows' ANSI code page, which uses its nearest
# characters for ones it lacks, else "?")
ENC = "mbcs" if os.name == "nt" else "cp1252"
kind, ents = parse_file("26-11-07_040000_Test.csv", "\r\n".join(rows).encode(ENC, "replace"))
assert kind == "backup-csv", kind
check("csv", ents, [("exact", "path-drive-backup", "103"),   # (commas dropped)
                    ("exact", "path-drive-backup", "104"),   # (characters the ANSI code page lacks: "?")
                    ("exact", "path", "105"),
                    ("high", "path-twice", "106"),           # (the same recording twice: either's right)
                    ("review", "path-twice", "108"),         # (closest in length first)
                    ("high", "fuzzy", "110"),                # (a wrong path: found by title and length)
                    ("exact", "path-drive-backup", "112")])  # (Ł Ś Ż ł Ő: written as their nearest)

# ---- M3U from other players: file:// addresses, %20s, forward slashes, relative paths
m3u = "\n".join(["#EXTM3U",
                 "#EXTINF:312,Apocalyptica - Ashes of the Modern World",
                 "file:///M:/Music/Apocalyptica/Cell-0/01%20-%20Ashes%20of%20the%20Modern%20World.flac",
                 "#EXTINF:593,Cell-0 - Apocalyptica",
                 "../Music/Apocalyptica/Cell-0/02 - Cell-0.flac",
                 "#EXTINF:241,Burning Out - Bad Omens",
                 r"E:\Phone\Bad Omens - Burning Out.mp3",
                 "#EXTINF:100,Nobody - Nothing Here",
                 r"E:\Phone\Nothing.mp3"])
kind, ents = parse_file("Mixed.m3u8", m3u.encode("utf-8"))
check("m3u", ents, [("exact", "path", "101"),
                    ("exact", "path-tail", "102"),
                    ("high", "fuzzy", "111"),                # (the path's wrong: "Title - Artist" and length)
                    ("none", None, None)])

# UTF-16 (and UTF-32) files, as Windows' "Unicode" saves and some players export: told by the byte order mark
# (audit 2026-12-11, item 34: read as Windows-1252, an M3U gave garbage "not found" lines and a CSV failed)
for enc in ("utf-16", "utf-16-be", "utf-32"):
    bom = {"utf-16-be": b"\xfe\xff"}.get(enc, b"")
    try:
        kind, ents = parse_file("Mixed.m3u", bom + m3u.encode(enc))
    except Exception as e:  # noqa: BLE001
        kind, ents = repr(e), []
    check(f"m3u in {enc}", ents, [("exact", "path", "101"), ("exact", "path-tail", "102"), ("high", "fuzzy", "111"),
                                  ("none", None, None)])
    if len(ents) != 4:
        fails += 1
        print(f"  BAD m3u in {enc}: {len(ents)} entries ({kind})")
csv_text = "title,artist,album\r\nFirst Love,宇多田ヒカル,First Love\r\nŻółw,Łona i Webber,Śpiewnik Ő\r\n"
try:
    kind, ents = parse_file("Unicode.csv", csv_text.encode("utf-16"))
except Exception as e:  # noqa: BLE001
    kind, ents = repr(e), []
if [(x["title"], x["artist"]) for x in ents] != [("First Love", "宇多田ヒカル"), ("Żółw", "Łona i Webber")]:
    fails += 1
    print(f"  BAD csv in utf-16: {kind} {[(x['title'], x['artist']) for x in ents]}")
else:
    print("  ok  csv in utf-16")

print("all ok" if not fails else f"{fails} FAILED")
sys.exit(1 if fails else 0)
