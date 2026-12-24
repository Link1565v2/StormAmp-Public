"""Match imported playlist entries to tracks in the Plex library.

Tiers, strongest first. Every result records which tier matched so the review
screen can show *why* a track was chosen.

  exact   id+path      metadata_id/trackId exists AND its file path (or title) agrees
  exact   path         identical file path
  exact   path-drive   same path apart from the drive letter (M:\\Music -> L:\\Music)
  exact   path-tail    same Artist\\Album\\File tail, unique in the library
          (path, path-drive, path-tail: also as the nightly backups write paths, commas dropped
          from the CSV and characters Windows' ANSI code page lacks turned into "?": "...-backup")
  high    path-twice   the path matches more than one track, all the same recording (the
                       file in two library folders): the best format is used
  review  path-twice   ... tracks that differ: pick one
  high    path-norm    same tail after normalising (format change .m4a -> .flac, punctuation)
  high    fuzzy        title/artist/album/duration score is very strong and unambiguous
  review  fuzzy        plausible candidates, needs a human
  none                 nothing plausible; search manually

A metadata_id on its own is never trusted: Plex IDs from older backups point at
tracks that have since been re-added under new IDs.
"""
import difflib
import os
import re
import unicodedata

_PUNCT = re.compile(r"[^0-9a-z]+")
_BRACKETS = re.compile(r"[\(\[\{][^\)\]\}]*[\)\]\}]")
_FEAT = re.compile(r"\b(feat|ft|featuring|with)\b.*$")
_TRACKNO = re.compile(r"^\s*(\d{1,2}[-.])?\d{1,3}[\s.\-_]+")
_YEAR = re.compile(r"^\s*\[\d{4}\]\s*")
_AUDIO_EXT = {".flac", ".mp3", ".m4a", ".aac", ".ogg", ".opus", ".wav", ".wma", ".alac", ".aiff", ".ape"}
_STOP = {"the", "a", "an", "of", "and", "to", "in", "on", "my", "i", "you", "me", "is", "it"}
# Tags that don't change which recording it is; stripped before scoring.
_NOISE = re.compile(
    r"\s*[\(\[]\s*(explicit|clean|bonus( track)?|album version|single version|original mix|"
    r"(\d{4} )?(digital(ly)? )?remaster(ed)?( \d{4})?( version)?|deluxe( edition)?|[^\)\]]*edition|"
    r"album|single|ep)\s*[\)\]]"
    r"|\s+-\s+((\d{4} )?(digital(ly)? )?remaster(ed)?( \d{4})?( version)?|single|ep)\s*$", re.I)
# Tags that DO mean a different recording; a mismatch costs a candidate points.
_QUAL = {"live", "remix", "mix", "demo", "acoustic", "instrumental", "version", "edit", "radio",
         "extended", "cover", "unplugged", "karaoke", "sped", "slowed", "reprise", "recorded",
         "orchestral", "piano", "alt", "alternative", "stripped", "mono", "session", "rehearsal"}
# Tags that mean another recording, or another song, only when they're in BRACKETS on one side and nowhere in the
# other's title: "Song (Acapella)", "Song (Interlude)", "Song (Part 2)" against plain "Song" (audit 2026-11-27 L2).
# They're whole titles too ("Intro", "Interlude", "Medley", "Shine On, Pt. 2"), and a file's "01 - Intro" isn't a
# tag, so they're kept out of _QUAL and qualifiers() - which also read a file's name and what follows " - ", and
# are what playlist and library duplicates group by: the first try at L2 put them there, and songs stopped matching
# their own twins (tests/check_matcher_l2.py holds every pair to what it was). See _marks and _marks_differ.
_VARIANT = {"acapella": "acapella", "acappella": "acapella", "cappella": "acapella", "interlude": "interlude",
            "intro": "intro", "outro": "outro", "prelude": "prelude", "skit": "skit", "nightcore": "nightcore",
            "daycore": "daycore", "reverb": "reverb", "chopped": "chopped", "screwed": "screwed", "boosted": "boosted",
            "8d": "8d", "medley": "medley", "mashup": "mashup", "megamix": "megamix"}
# (a roman numeral only when no word follows it: "(Part I Never Knew)" isn't part one)
_VARIANT_PART = re.compile(r"\b(?:part|pt) ?(?:\d+|[ivx]+(?! [a-z])|one|two|three|four|five|six|seven|eight|nine|ten)\b")
# Those marks however they're spelt ("Parts 1 & 2", "Pts. 1-5", "Mash-Up", "Night Core", "8-D", "Bass Boost",
# "Acapela"), in a title as norm() gives it (so "Prélude" too), each under its mark's name. Every real mark matches
# it, so it's also the quick look first: nearly every title has none. A side that has a mark spelt any of these
# ways has that mark: "(Pt. 1 & 2)" against "Parts 1 & 2" is the same thing spelt two ways, and the first redo of
# L2 sent those to review (second review, 27 Nov).
# Whole words only, and each excuses only its own mark (audit 2026-11-29): this was "core", "chop", "mash", "intro",
# "boost" anywhere, and any of them excused every mark, so "Hardcore Superstar (8D)" was surely "Hardcore Superstar"
# and "Chop Suey!" surely "Chop Suey! (8D)". A part is "part" or "pt" and its number, digits or words, whatever
# comes after ("(Part II) [Explicit]", "Part I (Live)", "Part A", "PartII"), not the word alone: "Part of Me" has
# none, nor has "Party" (the two reviews of this change, 30 Nov).
_PART_NO = r"(?:\d|(?:[ivx]+|one|two|three|four|five|six|seven|eight|nine|ten)\b| (?:[ivx]+|[a-z]|one|two|three|four|five|six|seven|eight|nine|ten)\b)"
_VARIANT_LOOSE = re.compile(
    r"\b(?:(?P<part>(?:parts?|pts?) ?" + _PART_NO + r")|(?P<nightcore>night ?cored?\b)|(?P<daycore>day ?cored?\b)|"
    r"(?P<boosted>(?:bass ?)?boost(?:ed)?\b)|(?P<acapella>(?:a ?c*)?cap+el+as?\b)|(?P<mashup>mash ?ups?\b)|(?P<d8>8 ?d\b)|"
    r"(?P<interlude>interludes?\b)|(?P<intro>intros?\b)|(?P<outro>outros?\b)|(?P<prelude>prelud[a-z]*\b)|"
    r"(?P<skit>skits?\b)|(?P<reverb>reverb(?:ed)?\b)|(?P<chopscrew>chop(?:ped)? (?:and |n )?screw(?:ed)?\b)|"
    r"(?P<chopped>chopped\b)|(?P<screwed>screwed\b)|(?P<medley>medleys?\b)|(?P<megamix>mega ?mix(?:es)?\b))")
_LOOSE_NAME = {"d8": ("8d",), "chopscrew": ("chopped", "screwed")}
_NO_MARKS = (frozenset(), frozenset())
# Where one artist credit names several people. "featuring" is one word with "feat" (it was tried after "feat.",
# so "Alpha Featuring Bravo" came out as "Alpha" and "uring Bravo", and Tidal's "you have it" mark missed the song:
# audit 2026-11-30, 6), and "feat"/"ft" must end there ("Featurecast" is one name). "+" and "/" only with a space
# on BOTH sides, as "Madonna + Maluma" and "Daft Punk / Gabrielle" are written: "AC/DC", "Akron/Family", "+44" and
# "M+M's" are one name each. "Florence + The Machine" comes out as "Florence and the Machine" always has, in two,
# which is what lets the two spellings meet; both sides of a comparison are split by this same rule, so a band
# name cut in two still agrees with itself.
_ARTIST_SPLIT = re.compile(r"\s*(?:,|;|&|(?<=\s)[+/](?=\s)|\bfeat(?:uring)?\b\.?|\bft\b\.?|\bvs\b\.?|\bwith\b|\band\b"
                           r"|\bx\b)\s*", re.I)
# The same without "+", "/" and "vs": a service has "Queen + Paul Rodgers" and "The Crystal Method vs. The Doors" as
# one artist each, and names a guest after them with a comma. For _query_fields' guesses only.
_ARTIST_LIST = re.compile(r"\s*(?:,|;|&|\bfeat(?:uring)?\b\.?|\bft\b\.?|\bwith\b|\band\b|\bx\b)\s*", re.I)


def clean(s):
    return _NOISE.sub("", s or "").strip()


def qualifiers(*strings):
    out = set()
    for s in strings:
        for inner in re.findall(r"[\(\[]([^\)\]]*)[\)\]]", clean(s)) + re.findall(r"\s-\s(.*)$", clean(s)):
            out |= _QUAL & set(norm(inner).split())
    return frozenset(out)


def _marks(s):
    """(in brackets, anywhere): a title's variant marks (_VARIANT's words, and "part" for a numbered part) that are
    inside its brackets, and those anywhere in it, bracketed or not."""
    if not s or not _VARIANT_LOOSE.search(norm(s)):
        return _NO_MARKS

    def of(text, loose=False):
        text = norm(text)
        out = {_VARIANT[w] for w in text.split() if w in _VARIANT}
        if _VARIANT_PART.search(text):
            out.add("part")
        if loose:               # (anywhere in it: the same marks spelt other ways count as that mark too)
            for m in _VARIANT_LOOSE.finditer(text):
                out.update(_LOOSE_NAME.get(m.lastgroup, (m.lastgroup,)))
        return out
    s = clean(s)
    inner = set()
    for x in re.findall(r"[\(\[]([^\)\]]*)[\)\]]", s):
        inner |= of(x)
    return frozenset(inner), frozenset(of(s, True))


def _marks_differ(a, b):
    """One side has a variant mark in brackets that the other has nowhere at all: "Song (Acapella)" and "Song".
    Each side is (the marks in its title's brackets, the marks anywhere in its title or its file's name). The same
    both ways round, and never true of a title against itself, however the file is named; nor of "X, Pt. 2" against
    "X (Part 2)" or "X (Intro)" against "X - Intro", which have the mark on both sides."""
    # (the other's "anywhere" marks include ones spelt loosely: see _VARIANT_LOOSE)
    return bool(a[0] - b[1]) or bool(b[0] - a[1])


def primary_artist(s):
    return norm(_ARTIST_SPLIT.split(s or "", maxsplit=1)[0])


# An artist tag that names nobody in particular: it can't disagree with anyone
_ANYONE = {"", "various artists", "various artist", "various", "va", "v a", "unknown artist", "unknown"}
# Words that only join names, or come before one: sharing one of these isn't naming the same people
_JOINING = {"the", "and", "feat", "featuring", "ft", "with", "vs", "versus"}
# ...nor is sharing a little word, or a title that goes before many a name: "Motionless in White" isn't "In Flames",
# nor "Of Mice & Men" "Queens of the Stone Age", nor "DJ Snake" "DJ Shadow" (the second review, 30 Nov). Any single
# letter is one of these too. First names aren't: "John" stays a word that says who.
_LITTLE = _JOINING | set(
    "a an or of to in on at by for from without into onto over under up down out off as is are be am it its i me my "
    "mine you your we us our he him his she her they them their this that these those no not so like "
    "dj mc lil big young mr mrs ms dr "
    "de la el le los las der die das du des van von da do dos di del et und".split())


def _who(s):
    """A credit as compared by artists_agree: (its words that say who, the whole of it run together, all its
    words), or None for one that names nobody that can be read: none at all, "Various Artists", "[unknown]", only
    symbols or letters that aren't Latin ones. Each word as norm() gives it and as the search reads it ("LØLØ" is
    "lolo" there)."""
    from textsearch import key
    n = norm(s)
    if n in _ANYONE:
        return None
    words = set(n.split()) | set(key(s).split())
    said = {w for w in words if len(w) > 1 and w not in _LITTLE}
    # (the whole: single letters kept, so "M.I.A." is "mia" and "P!nk" "pnk"; the little words of two letters or more not)
    return said, "".join(w for w in n.split() if len(w) == 1 or w not in _LITTLE) or n.replace(" ", ""), words


def artists_agree(t, artist):
    """False only when this library track (t) is CLEARLY not by `artist`, as a service names them: the two credits
    share no word that says who, and aren't alike as wholes either. For app.in_library, which took a song with the
    same title, album and length as surely the same one without looking at who it was by (audit 2026-11-30, 5:
    Wilson Phillips' "Hold On" on "Greatest Hits" for Santana's).

    It must never refuse the same people written another way, since Back to Plex takes out of a playlist what
    in_library stops finding. The first try at this asked for a name in common after splitting the credits, and
    refused "The Cure" asked for as "Cure", "Eagles" as "The Eagles", "Ghost" as "Ghost B.C." (its review, 30 Nov).
    So: one shared word is enough ("Ghost" and "Ghost B.C.", "Gary Numan" and "Tubeway Army featuring Gary
    Numan"), "the" and the joining words aside; or the wholes alike ("P!nk" and "Pink", "2Pac" and "Tupac"); the
    album's artist counts as well as the song's; and a side that names nobody (_who) agrees with anyone. Two
    different artists who share a word ("... and the Heartbreakers") do pass: no worse than before there was any
    look at the artist at all."""
    theirs, mine = _who(artist), _who(t.get("artist"))
    if not theirs or not mine:
        return True
    for said, whole, words in (mine, _who(t.get("albumArtist")) or mine):
        # (a credit of little words only - "The The", "A", "DJ Me", "M.I.A.", or one cut down to "The" - has
        # nothing else to go by, so those words are what's looked for: it still agrees with itself)
        if not said or not theirs[0]:
            said, others = words, theirs[2]
        else:
            others = theirs[0]
        if said & others or _ratio(whole, theirs[1]) >= 0.6:
            return True
    return False


def norm(s):
    if not s:
        return ""
    s = re.sub(r"(?<=\d)[,.](?=\d{3}\b)", "", s)  # 10,000 -> 10000
    s = s.replace("\u2019", "'").replace("\u2018", "'").replace("&", " and ")
    s = unicodedata.normalize("NFKD", s)
    s = "".join(c for c in s if not unicodedata.combining(c)).lower()
    s = s.replace("'", "").replace("?", "")  # '?' often stands in for a character lost to encoding
    return _PUNCT.sub(" ", s).strip()


def core(title):
    """Title without bracketed qualifiers or featured artists: candidate generation only."""
    t = _BRACKETS.sub(" ", title or "")
    t = norm(t)
    return _FEAT.sub("", t).strip() or norm(title)


# ---- audit 2026-12-11, 3: what norm()/core() lose, looked at only where it can tell two DIFFERENT songs apart.
# norm() and core() themselves are unchanged (the search, Tidal, Last.fm and lyrics all use them), and nothing here
# makes a title that was sure of its own twin less sure: see tests/check_matcher_1211.py and fix-1211-matcher.md.

def _alien(s):
    """The letters and digits in `s` that norm() drops because they aren't Latin ones: Japanese, Cyrillic, Greek,
    Korean... ("メギツネ (Live)" and "ギミチョコ！！ (Live)" are both "live" to norm()). Casefolded, NFKC, accents
    and other combining marks dropped as norm() drops them, words space-separated; "" for a title of Latin letters."""
    if not s or s.isascii():
        return ""
    s = unicodedata.normalize("NFKD", unicodedata.normalize("NFKC", s).casefold())
    out = []
    for c in s:
        if unicodedata.combining(c):
            continue
        out.append(c if c.isalnum() and not c.isascii() and not unicodedata.name(c, "").startswith("LATIN") else " ")
    return " ".join("".join(out).split())


def same_title(a, b):
    """norm(a) == norm(b), and their non-Latin words the same too (for app.in_library's "same title and album": to
    norm() alone "メギツネ (Live)" and "ギミチョコ！！ (Live)" are both "live")."""
    return norm(a) == norm(b) and _alien(a) == _alien(b)


def _tkey(s):
    """norm(s), or for a title with no Latin letters at all its _alien letters: never "" for a title that has any."""
    return norm(s) or _alien(s)


def _alien_differ(mine, theirs):
    """Both titles have non-Latin words and they're not alike: different songs. One side without any says nothing
    (it may be the other's title in Latin letters, or a translation)."""
    mine = [x for x in mine if x]
    return bool(mine) and bool(theirs) and max(_ratio(x, theirs) for x in mine) < 0.5


_FEAT_ONLY = re.compile(r"\b(feat|ft|featuring)\b.*$")
_WITH = re.compile(r"\bwith\b")
# a bracket that names who's on it: "(feat. X)", "[ft. X]", "(with X)" (Spotify's way)
_FEAT_BRACKET = re.compile(r"[\(\[]\s*(?:feat(?:uring)?|ft|with)\b\.?([^\)\]]*)[\)\]]", re.I)
_FEAT_TAIL = re.compile(r"\b(?:feat(?:uring)?|ft)\b\.?(.*)$", re.I)


def _with_cuts(title):
    """Each UNBRACKETED "with" in a title (before any "feat."), left to right, as (the words before it, the words
    after it): [("alone", "you")] for "Alone With You", [] for none. core() cuts at the first, so to it "Alone With
    You" was "Alone" (audit 2026-12-11, 3b)."""
    b = _FEAT_ONLY.sub("", norm(_BRACKETS.sub(" ", clean(title))))
    return [(b[:m.start()].strip(), b[m.end():].strip()) for m in _WITH.finditer(b)]


def _with_tail(title):
    """The words after the first unbracketed "with" in a title, or None if it has none."""
    cuts = _with_cuts(title)
    return cuts[0][1] if cuts else None


def _credit(*credits):
    """Who some credits name, to look a "with" tail up in: (their words that say who, each name's whole as _who
    reads it - "T.I." is "ti", "MØ" "mo", which have no word of two letters)."""
    words, wholes = set(), set()
    for c in credits:
        if c:
            words |= _said(c)
            wholes |= {w[1] for w in map(_who, _ARTIST_SPLIT.split(c)) if w and w[1]}
    return words, wholes


def _named(tail, cred):
    """Does a "with" tail name someone in this _credit()?"""
    return bool(_said(tail) & cred[0]) or any(w and w[1] in cred[1] for w in map(_who, _ARTIST_SPLIT.split(tail)))


def _with_core(cuts, ok, cut_first, keep):
    """The core()s a title with these _with_cuts is compared by: cut at each "with" that `ok` takes for a featured
    artist's, or that has nothing after it but brackets (at the first: as core() always cut, `cut_first` too), or
    `keep` (not cut at a "with") if none is. Each one: "Riding With the King with B.B. King" is "Riding With the
    King" and "Riding" (the old-against-new proof, 11 Dec)."""
    out = []
    for i, (before, tail) in enumerate(cuts):
        if not tail or ok(tail):
            out += (cut_first if i == 0 else []) + [before]
    return out or keep


def _core_keep(title):
    """core() without the cut at an unbracketed "with": brackets out, "feat."/"ft." on cut as before."""
    t = _BRACKETS.sub(" ", clean(title))
    return _FEAT_ONLY.sub("", norm(t)).strip() or norm(title)


def _featured(title):
    """Who a title says is on it: the inside of "(feat. X)"/"(with X)" brackets and what follows an unbracketed
    "feat."/"ft.", as one credit ("" for none)."""
    s = clean(title)
    names = [m.group(1) for m in _FEAT_BRACKET.finditer(s)]
    m = _FEAT_TAIL.search(_BRACKETS.sub(" ", s))
    if m:
        names.append(m.group(1))
    return ", ".join(n.strip() for n in names if n.strip())


def _said(credit):
    """The words of a credit that say who ("Alpha & the Bravos" -> {"alpha", "bravos"})."""
    return {w for w in norm(credit).split() if len(w) > 1 and w not in _LITTLE}


def _alike(x, y):
    """Two credits that may name the same people, as artists_agree reads them: a word that says who in common, or
    the wholes alike ("P!nk"/"Pink", "A$AP"/"ASAP"); a credit naming nobody readable is alike anything."""
    a, b = _who(x), _who(y)
    if not a or not b:
        return True
    sa, sb = (a[0], b[0]) if a[0] and b[0] else (a[2], b[2])
    return bool(sa & sb) or _ratio(a[1], b[1]) >= 0.6


_NUMWORD = {"one": 1, "two": 2, "three": 3, "four": 4, "five": 5, "six": 6, "seven": 7, "eight": 8, "nine": 9, "ten": 10}
_PNUM = r"(?:\d+|[ivxl]+(?! [a-z])|one|two|three|four|five|six|seven|eight|nine|ten)\b"
_PARTNO = re.compile(r"\b(?:parts?|pts?) ?(" + _PNUM + r"(?:(?: and | to | )" + _PNUM + r")*)")


def _roman(s):
    vals, n = {"i": 1, "v": 5, "x": 10, "l": 50}, 0
    for a, b in zip(s, s[1:] + " "):
        n += -vals[a] if vals.get(b, 0) > vals[a] else vals[a]
    return n


def _part_numbers(title):
    """The part numbers a title names ("Pt. 2" and "(Part II)" -> {2}, "Pts. 1-5" -> {1..5}, "Parts I & II" ->
    {1, 2}); empty for none, or a part named by a letter or one whose roman number is followed by a word ("Part I
    Never Knew"). (audit 2026-12-11, 3c: "(Part 1)" was surely "(Part 2)")"""
    out = set()
    for m in _PARTNO.finditer(norm(clean(title))):
        ns = []
        for w in m.group(1).split():
            if w.isdigit():
                ns.append(int(w))
            elif w in _NUMWORD:
                ns.append(_NUMWORD[w])
            elif w not in ("and", "to"):
                ns.append(_roman(w))
        if len(ns) == 2 and 0 < ns[1] - ns[0] <= 30:
            ns = range(ns[0], ns[1] + 1)
        out.update(ns)
    return frozenset(out)


def song_core(title, artist=""):
    """A title as the duplicate finders group it: core(), but not cut at an unbracketed "with" that isn't followed by
    someone the artist credit names ("Alone With You" isn't "Alone"; "Song with Bravo" by "Alpha & Bravo" is
    "Song"), and with its non-Latin words added (to core() all Japanese "... (Live)" titles were "live")."""
    c = core(title)
    cuts = _with_cuts(title)
    if cuts:
        cred = _credit(artist)
        c = _with_core(cuts, lambda tail: _named(tail, cred), [c], [_core_keep(title)])[0]   # (the first cut, as before)
    al = _alien(_BRACKETS.sub(" ", title or "")) or _alien(title)
    return f"{c} {al}".strip() if al else c


def _parts(path):
    return [p for p in re.split(r"[\\/]+", path or "") if p]


def path_key(path):
    return "\\".join(_parts(path)).lower()


def drive_key(path):
    parts = _parts(path)
    if parts and re.fullmatch(r"[A-Za-z]:", parts[0]):
        parts = parts[1:]
    return "\\".join(parts).lower()


def tail_key(path, n=3):
    parts = _parts(path)
    return "\\".join(parts[-n:]).lower() if len(parts) >= n else None


# What the nightly backups are written in (playlistbackup.py ENCODING): Windows' ANSI code page,
# which writes a character it lacks as the nearest it has (ł as l, ő as o) or else "?"
_BACKUP_ENC = "mbcs" if os.name == "nt" else "cp1252"


def loose(key):
    """A path key as the nightly backups (playlistbackup.py) can garble it: commas dropped
    (the CSV), and characters Windows' ANSI code page lacks changed as it changes them."""
    if not key:
        return key
    return key.replace(",", "").encode(_BACKUP_ENC, errors="replace").decode(_BACKUP_ENC, errors="replace")


def tail_norm_key(path, n=3, garbled=False):
    """A path's last n parts, normalised. garbled: as a nightly backup writes it (non-Latin letters as "?"), for those
    paths only: norm() alone, as before audit 2026-12-11 3a, and a key only if some part has something readable."""
    parts = _parts(path)
    if len(parts) < n:
        return None
    if garbled:
        parts = parts[-n:]
        stem, ext = os.path.splitext(parts[-1])
        parts[-1] = _TRACKNO.sub("", stem if ext.lower() in _AUDIO_EXT else parts[-1])
        parts[-2] = _YEAR.sub("", parts[-2])
        keys = [norm(clean(p)).replace(" ", "") for p in parts]
        return "|".join(keys) if any(keys) else None
    parts = parts[-n:]
    stem, ext = os.path.splitext(parts[-1])
    if ext.lower() in _AUDIO_EXT:
        parts[-1] = stem
    parts[-1] = _TRACKNO.sub("", parts[-1])
    parts[-2] = _YEAR.sub("", parts[-2])
    # (each part's non-Latin letters too, or every Cyrillic or Japanese path was "||", one key: audit 2026-12-11,
    # 3a; and a path of nothing at all that can be read is no key, never one shared with every other like it. A file
    # name alone that can't be read - "...", an emoji - keeps its folders' key, as it always had: the real library's
    # "!" and "..." were found by it, old against new)
    keys = [norm(clean(p)).replace(" ", "") + _alien(clean(p)).replace(" ", "") for p in parts]
    return "|".join(keys) if any(keys) else None


def _ratio(a, b):
    if not a or not b:
        return 0.0
    if a == b:
        return 1.0
    ca, cb = a.replace(" ", ""), b.replace(" ", "")
    if ca == cb:
        return 0.99  # only spacing/punctuation differs: U,U,D,D... vs UUDD...
    return difflib.SequenceMatcher(None, a, b, autojunk=False).ratio()


def _dur_score(a, b):
    if not a or not b:
        return None
    d = abs(a - b) / 1000
    return 1.0 if d <= 2 else 0.8 if d <= 5 else 0.4 if d <= 15 else 0.0


class WithRest:
    """The library, and behind it the songs of the music libraries that are unticked in Settings (app.sync_library): for the
    playlist syncs, so unticking one never reads as its songs being gone. It answers as the library does; only get() (is
    this song still there?) and app.in_library, when the library itself hasn't the song, look at `rest` too."""

    def __init__(self, lib, rest):
        self.lib, self.rest = lib, rest

    def get(self, rating_key):
        return self.lib.get(rating_key) or self.rest.get(rating_key)

    def __getattr__(self, name):
        return getattr(self.lib, name)


class Library:
    def __init__(self, tracks):
        self.tracks = tracks
        self.by_key = {}
        self.by_path, self.by_drive = {}, {}
        self.by_tail, self.by_tailnorm, self.by_loose_tailnorm = {}, {}, {}
        self.by_loose_drive, self.by_loose_tail = {}, {}
        self.by_core, self.by_artist, self.by_word = {}, {}, {}
        self._search = None                    # (search()'s index, made when first searched)
        self._acts = None                      # (knows_artist()'s names, made when first asked)
        self._links = None                     # (linked()'s, the same)
        self._known = None                     # (_accepts()'s knows_artist answers, as asked)
        for i, t in enumerate(tracks):
            self.by_key[t["ratingKey"]] = i
            f = t["file"]
            if f:
                self.by_path.setdefault(path_key(f), []).append(i)
                self.by_drive.setdefault(drive_key(f), []).append(i)
                self.by_loose_drive.setdefault(loose(drive_key(f)), []).append(i)
                k = tail_key(f)
                if k:
                    self.by_tail.setdefault(k, []).append(i)
                    self.by_loose_tail.setdefault(loose(k), []).append(i)
                k = tail_norm_key(f)
                if k:
                    self.by_tailnorm.setdefault(k, []).append(i)
                # (as a nightly backup garbles it: its non-Latin letters "?", as before 3a: for those only)
                k = tail_norm_key(loose(f), garbled=True)
                if k:
                    self.by_loose_tailnorm.setdefault(k, []).append(i)
            ct = clean(t["title"])
            t["_alien"] = _alien(ct)
            t["_title"], t["_core"] = norm(ct) or t["_alien"], core(ct) or _alien(_BRACKETS.sub(" ", ct)) or t["_alien"]
            # (audit 2026-12-11, 3b/3c: an unbracketed "with" and who it names, who's featured, the part's number)
            t["_wcuts"], t["_core_keep"] = _with_cuts(t["title"]), _core_keep(t["title"])
            t["_feat"], t["_partno"] = _featured(t["title"]), _part_numbers(t["title"])
            t["_artist"], t["_aartist"], t["_album"] = norm(t["artist"]), norm(t["albumArtist"]), norm(clean(t["album"]))
            t["_partist"] = primary_artist(t["artist"])
            t["_qual"] = qualifiers(t["title"], os.path.splitext(_parts(f)[-1])[0] if f else "")
            m = _marks(t["title"])
            t["_marks"] = (m[0], m[1] | _marks(os.path.splitext(_parts(f)[-1])[0])[1]) if f else m
            self.by_core.setdefault(t["_core"], []).append(i)
            for a in {t["_artist"], t["_aartist"]}:
                if a:
                    self.by_artist.setdefault(a, []).append(i)
            for w in set(t["_core"].split()):
                if w not in _STOP:
                    self.by_word.setdefault(w, []).append(i)

    def get(self, rating_key):
        i = self.by_key.get(str(rating_key))
        return self.tracks[i] if i is not None else None

    def knows_artist(self, credit):
        """Does the library have this artist as an artist in their own right: a song whose first artist, or whose
        album's artist, is the first one this credit names? ("The" before a name aside; a name the library has
        whole, "Yusuf / Cat Stevens", is that whole name and not "Yusuf".) The names are gathered once for a
        library, when first asked. For app.in_library: a service's artist the library has songs by, who clearly
        isn't the one on the library's song, is somebody else; one it has never heard of may be another name for
        the same act (Cat Stevens and Yusuf, Kanye West and Ye), and says nothing."""
        def act(s):
            n = norm(_ARTIST_LIST.split(s or "", maxsplit=1)[0])
            return n[4:] if n.startswith("the ") else n
        if self._acts is None:
            self._acts = {act(t.get(k)) for t in self.tracks for k in ("artist", "albumArtist")} - _ANYONE
        return act(credit) in self._acts

    LINK_SONGS = 3      # songs by one name on albums by another before the library is taken to hold them one act

    @staticmethod
    def _one_act(s):
        """A credit that is one name ("The" before it aside), or None for several names, or nobody's."""
        if len(_ARTIST_SPLIT.split(s or "")) != 1:
            return None
        n = norm(s)
        n = n[4:] if n.startswith("the ") else n
        return None if n in _ANYONE else n

    def linked(self, t, credit):
        """Does the library itself hold this track's artist and the one this credit names to be one act: songs by
        the one name, alone, on albums by the other - "Flowers" on Icehouse's albums, "Tubeway Army" on Gary
        Numan's - LINK_SONGS of them at least? Both are artists in their own right there, and one act. Gathered
        once for a library, when first asked. Two names sharing a song's credit are NOT this ("Our Last Night &
        Halocene" is two acts playing together: counting those took each one's songs for the other's, on the real
        library), nor is an album by Various Artists."""
        if self._links is None:
            seen = {}
            for x in self.tracks:
                a, b = self._one_act(x.get("artist")), self._one_act(x.get("albumArtist"))
                if a and b and a != b:
                    seen[(a, b)] = seen.get((a, b), 0) + 1
            self._links = {frozenset(k) for k, n in seen.items() if n >= self.LINK_SONGS}
        theirs = self._one_act(credit)
        return bool(theirs) and any(frozenset((theirs, mine)) in self._links
                                    for mine in (self._one_act(t.get("artist")), self._one_act(t.get("albumArtist"))) if mine)

    # ---- manual search -------------------------------------------------
    def search(self, query, limit=50):
        """Songs with every word of the query in their title, artist or album, in any order,
        a small typo allowed (textsearch.py); best first."""
        from textsearch import Index
        if self._search is None:
            self._search = Index([[clean(t["title"]), t["artist"], clean(t["album"]), t["albumArtist"]] for t in self.tracks],
                                 second=(1, 3))
        hits = sorted(self._search.find(query), key=lambda h: (h[0], h[1]))
        return [self.tracks[d] for _, d in hits[:limit]]

    # ---- matching ------------------------------------------------------
    def match(self, e):
        f = e.get("file") or ""
        hint = e.get("idHint")
        if hint and hint in self.by_key:
            t = self.tracks[self.by_key[hint]]
            # (two paths with no key are alike only if both are too short to have one, as before: a file name with
            # nothing readable in it has none now, audit 2026-12-11 3a)
            kf, kt = tail_norm_key(f), tail_norm_key(t["file"])
            if f and (drive_key(f) == drive_key(t["file"])
                      or kf == kt and (kf is not None or len(_parts(f)) < 3 and len(_parts(t["file"])) < 3)):
                return self._res("exact", "id+path", t)
            d = _dur_score(e.get("duration"), t["duration"])
            if (e.get("title") and _ratio(_tkey(clean(e["title"])), t["_title"]) >= 0.9 and d in (None, 1.0)
                    and not _alien_differ([_alien(clean(e["title"]))], t["_alien"])):
                return self._res("exact", "id+title", t)
            # ID exists but disagrees with the file/title/duration: stale ID, fall through

        if f:
            several = None          # (the first path that matched more than one track)
            tail = tail_key(f)
            for method, index, key in (("path", self.by_path, path_key(f)),
                                       ("path-drive", self.by_drive, drive_key(f)),
                                       ("path-tail", self.by_tail, tail),
                                       ("path-drive-backup", self.by_loose_drive, loose(drive_key(f))),
                                       ("path-tail-backup", self.by_loose_tail, loose(tail))):
                hits = index.get(key) if key else None
                if hits and len(hits) == 1:
                    return self._res("exact", method, self.tracks[hits[0]])
                if hits and several is None:
                    several = hits
            k = tail_norm_key(f)
            hits = self.by_tailnorm.get(k) if k else None
            if not hits and "?" in f:
                # (a nightly backup's path, its non-Latin letters written as "?": against the library's paths
                # garbled the same way, as it always matched - the "?"s themselves are no key, see tail_norm_key)
                hits = self.by_loose_tailnorm.get(tail_norm_key(f, garbled=True))
            if hits and len(hits) == 1:
                return self._res("high", "path-norm", self.tracks[hits[0]])
            if several is None and hits:
                several = hits
            if several:
                return self._twice(e, several)

        return self._fuzzy(e)

    def _twice(self, e, hits):
        """One path, more than one track: the same recording held twice (the best format is
        used), or different ones (closest in length first, for a person to pick)."""
        ts = [self.tracks[i] for i in hits]
        d = e.get("duration")
        ts.sort(key=lambda t: (abs((t["duration"] or 0) - d) if d else 0, _format_rank(t["file"])))
        cands = [{"ratingKey": t["ratingKey"], "score": 1.0} for t in ts[:6]]
        if all(_same_recording(ts[0], t) for t in ts[1:]):
            return self._res("high", "path-twice", ts[0], 1.0, cands)
        return self._res("review", "path-twice", ts[0], 0.9, cands)

    def _res(self, status, method, t, score=1.0, candidates=None):
        return {"status": status, "method": method, "ratingKey": t["ratingKey"] if t else None,
                "score": round(score, 3), "candidates": candidates or []}

    def _query_fields(self, e):
        """Title/artist/album guesses; from the file path when the entry lacks them."""
        f = e.get("file") or ""
        parts = _parts(f)
        titles = [e.get("title") or ""]
        # (the whole credit, its first name, and its first name as a list of whole names gives it: "Queen + Paul
        # Rodgers, A Guest" is tried as "Queen" and as "Queen + Paul Rodgers", which is how the library has the
        # song - without the last, splitting at "+" lost songs the old split found, old against new, 30 Nov)
        artists = [e.get("artist") or "", primary_artist(e.get("artist")),
                   _ARTIST_LIST.split(e.get("artist") or "", maxsplit=1)[0]]
        album = e.get("album") or ""
        guessed = not album         # (the album from the file's folder: maybe not an album at all)
        stem = ""
        if parts:
            stem = os.path.splitext(parts[-1])[0]
            titles.append(_TRACKNO.sub("", stem))
            if not album and len(parts) >= 2:
                album = _YEAR.sub("", parts[-2])
            if not e.get("artist"):
                # any path component that is a known artist, e.g. L:\Music\<Artist>\...
                for p in parts[:-1]:
                    if norm(p) in self.by_artist:
                        artists.append(p)
        if e.get("extinf") and " - " in e["extinf"]:
            # also try "Artist - Title"
            a, t = e["extinf"].split(" - ", 1)
            artists.append(a)
            titles.append(t)
        qual = qualifiers(e.get("title") or "", stem)
        # (each title as it's compared - norm(), or a title of no Latin letters by its own: audit 2026-12-11, 3a -
        # with the title as given, the first of each)
        raw = {}
        for t in titles:
            raw.setdefault(_tkey(clean(t)) if t else "", t)
        raw.pop("", None)
        artists = [norm(a) for a in artists if a]
        return (list(raw), list(dict.fromkeys(artists)), norm(clean(album)), qual, guessed and bool(album), raw)

    def _accepts(self, tail, other, own):
        """Is an unbracketed "with" in a title a featured artist's: the words after it name someone either side
        credits (as an artist, or "(feat. ...)": _credit()s), or an act the library has songs by? "Alone With You"
        isn't; "Tik Tik Boom with T.I." by "Britney Spears feat. T.I." is."""
        if _named(tail, other) or _named(tail, own):
            return True
        if not _said(tail):
            return False
        if self._known is None:
            self._known = {}
        if tail not in self._known:
            self._known[tail] = self.knows_artist(tail)
        return self._known[tail]

    def _core_ratio(self, qc, t, ecred):
        """core() of an entry's title against the track's, each cut at an unbracketed "with" only where _accepts
        says so (audit 2026-12-11, 3b): otherwise "Alone With You" was 0.95 of "Alone". The best of the ways each
        side may be cut."""
        c, cuts, keep = qc
        if t.get("_cred") is None:
            t["_cred"] = _credit(t["artist"], t["albumArtist"], t["_feat"])
        theirs = [t["_core"]]
        if t["_wcuts"]:
            theirs = _with_core(t["_wcuts"], lambda tail: self._accepts(tail, ecred, t["_cred"]), theirs, [t["_core_keep"]])
        mine = [c]
        if cuts:
            mine = _with_core(cuts, lambda tail: self._accepts(tail, t["_cred"], ecred), mine, keep)
        return max(_ratio(a, b) for a in mine for b in theirs)

    def _feat_differ(self, efeat, eartist, t):
        """Both titles name who's featured and the names have nothing in common, nor with the other side's artists
        ("(feat. Bravo)" against "(feat. Alpha)": audit 2026-12-11, 3c), AND the library has the asked-for guest as
        an artist in their own right - one it has never heard of may be another name for the same person (Ye,
        Kanye West), as app.in_library takes it. Re-spelt, re-ordered or cut-short lists share a name: never this."""
        tfeat = t["_feat"]
        if not efeat or not tfeat or _alike(efeat, tfeat) or _alike(efeat, t["artist"]) or _alike(tfeat, eartist or ""):
            return False
        return any(self.knows_artist(n) for n in _ARTIST_SPLIT.split(efeat) if n.strip())

    def _fuzzy(self, e):
        titles, artists, album, qual, album_guessed, raw = self._query_fields(e)
        if not titles:
            return self._res("none", "no-title", None, 0.0)
        # (audit 2026-12-11, 3. a: its non-Latin words, which tell "メギツネ (Live)" from "ギミチョコ (Live)"; b: an
        # unbracketed "with" in a title, and who it and the entry's artists name; c: who's featured, the part's number;
        # d: an import line naming no artist anywhere - not even in its path - is sure only with the length too)
        first = e.get("title") or (os.path.splitext((_parts(e.get("file")) or [""])[-1])[0])
        aliens = [_alien(clean(raw[q])) for q in titles]
        efeat, epart = _featured(first), _part_numbers(first)
        ecred = _credit(e.get("artist"), *artists, *(_featured(raw[q]) for q in titles))
        qcores = [(core(q), _with_cuts(raw[q]), [_core_keep(raw[q]), _FEAT_ONLY.sub("", q).strip()]) for q in titles]
        noartist = "file" in e and not (e.get("artist") or "").strip() and not artists
        # (the entry's variant marks: in the brackets of its title - of its file's name, if it has no title - and
        # anywhere in either)
        stem = os.path.splitext((_parts(e.get("file")) or [""])[-1])[0]
        marks = _marks(e.get("title") or stem)
        marks = (marks[0], marks[1] | _marks(stem)[1] | _marks(e.get("extinf") or "")[1])
        cand = set()
        for t in titles:
            c = core(t)
            cand.update(self.by_core.get(c, []))
            words = [w for w in c.split() if w not in _STOP and w in self.by_word]
            if words:
                rarest = min(words, key=lambda w: len(self.by_word[w]))
                if len(self.by_word[rarest]) <= 3000:
                    cand.update(self.by_word[rarest])
        for a in artists:
            cand.update(self.by_artist.get(a, []))

        # A folder taken for the album (the entry has none) counts only if it looks like one of
        # the candidates' albums: a wrong path's folder, such as Downloads, says nothing.
        def like(t_album):          # ("Stone Sour - Hydrograd (2017)" is like "Hydrograd")
            return _ratio(album, t_album) >= 0.6 or (len(t_album) >= 4 and (t_album in album or album in t_album))
        use_album = bool(album) and (not album_guessed or any(like(self.tracks[i]["_album"]) for i in cand))
        dur = e.get("duration")
        scored = []
        for i in cand:
            t = self.tracks[i]
            ts = max(max(_ratio(q, t["_title"]) for q in titles),
                     0.95 * max(self._core_ratio(c, t, ecred) for c in qcores))
            if ts < 0.6:
                continue
            parts = [(ts, 0.5)]
            if artists:
                a = max(max(_ratio(q, t["_artist"]), _ratio(q, t["_aartist"]), 0.97 * _ratio(q, t["_partist"]))
                        for q in artists)
                parts.append((a, 0.3))
            if use_album:
                parts.append((_ratio(album, t["_album"]), 0.1))
            d = _dur_score(dur, t["duration"])
            if d is not None:
                parts.append((d, 0.1))
            score = sum(s * w for s, w in parts) / sum(w for _, w in parts)
            if (qual != t["_qual"] or _marks_differ(marks, t["_marks"]) or _alien_differ(aliens, t["_alien"])
                    or epart and t["_partno"] and not epart & t["_partno"] or self._feat_differ(efeat, e.get("artist"), t)):
                score *= 0.9  # live/remix/demo/... on one side only (or acapella, interlude, part 2... in brackets)
            scored.append((score, ts, parts[1][0] if artists else None, d, i))

        scored.sort(key=lambda x: -x[0])
        if not scored:
            return self._res("none", "fuzzy", None, 0.0)
        # Same recording held twice in the library (e.g. .flac and .m4a): not a real
        # ambiguity, so prefer lossless and judge the gap against the next *different* track.
        top = self.tracks[scored[0][4]]
        same = [x for x in scored if x[0] >= scored[0][0] - 1e-9 and _same_recording(top, self.tracks[x[4]])]
        rest = [x for x in scored if x not in same]
        if len(same) > 1:
            same.sort(key=lambda x: _format_rank(self.tracks[x[4]]["file"]))
        scored = same + rest
        cands = [{"ratingKey": self.tracks[i]["ratingKey"], "score": round(s, 3)} for s, *_, i in scored[:6]]
        best, ts, a, d, i = scored[0]
        gap = best - rest[0][0] if rest else 1.0
        strong = (best >= 0.93 and ts >= 0.9 and (a is None or a >= 0.9)
                  and d != 0.0 and (gap >= 0.03 or (d is not None and d >= 0.8 and rest[0][3] != 1.0))
                  and (not noartist or d == 1.0))
        status = "high" if strong else "review" if best >= 0.7 else "none"
        return self._res(status, "fuzzy", self.tracks[i] if status != "none" else None, best, cands)


_FORMATS = [".flac", ".alac", ".wav", ".aiff", ".ape", ".m4a", ".ogg", ".opus", ".mp3", ".aac", ".wma"]


def _format_rank(path):
    ext = os.path.splitext(path or "")[1].lower()
    return _FORMATS.index(ext) if ext in _FORMATS else len(_FORMATS)


def _same_recording(a, b):
    return (a["_title"] == b["_title"] and a["_artist"] == b["_artist"] and a["_album"] == b["_album"]
            and a.get("_alien") == b.get("_alien")      # ("メギツネ (Live)" and "ギミチョコ (Live)" aren't: 2026-12-11, 3a)
            and abs((a["duration"] or 0) - (b["duration"] or 0)) <= 2000)


_LIVE = {"live", "unplugged"}
_LIVE_STYLE = {"stripped", "acoustic", "session", "rehearsal"}  # "Stripped Live" is still the live take
# Live albums often say so only in the album name: "Live at Wembley", "MTV Unplugged", "... Live".
# Deliberately narrow so studio albums like "Live Through This" don't count.
_LIVE_ALBUM = re.compile(r"\b(live (at|in|from|on)|unplugged|in concert)\b|\blive$")


def is_live(t):
    stem = os.path.splitext(_parts(t.get("file"))[-1])[0] if t.get("file") else ""
    album_tags = " ".join(f"({x})" for x in re.findall(r"[\(\[]([^\)\]]*)[\)\]]", t.get("album") or ""))
    q = qualifiers(t.get("title"), stem, album_tags)
    return bool(q & _LIVE) or bool(_LIVE_ALBUM.search(norm(t.get("album")))), q


_PART = re.compile(r"\b(?:part|pt)\.?\s*(\d+|[ivx]+)\b", re.I)
_ROMAN = {"i": 1, "ii": 2, "iii": 3, "iv": 4, "v": 5, "vi": 6, "vii": 7, "viii": 8, "ix": 9, "x": 10}
_REMASTER = re.compile(r"\bremaster", re.I)
_VOLUME = re.compile(r"\bvol(?:ume)?\.?\s*(\d+|[ivx]+)\b", re.I)


def _part(title):
    """'Tears Don't Fall (Part 2)' -> 2: a different song from part 1, not a copy of it."""
    m = _PART.search(title or "")
    if not m:
        return None
    n = m.group(1).lower()
    return int(n) if n.isdigit() else _ROMAN.get(n, n)


def _volume(t):
    """(series, number) for a track on one of the artist's own numbered albums ("Covers,
    Vol. 2"): each volume is its own recording, so the same title on two is no copy."""
    album = t.get("album") or ""
    m = _VOLUME.search(album)
    if not m or norm(t.get("albumArtist") or t.get("artist")) != norm(t.get("artist")):
        return None
    n = m.group(1).lower()
    return norm(album[:m.start()] + album[m.end():]), _ROMAN.get(n) or (int(n) if n.isdigit() else n)


def _split_volumes(positions, tracks):
    """One 'song' group per volume when it spans several volumes of the same series."""
    vols = {p: _volume(tracks[p]) for p in positions}
    series = {}
    for v in vols.values():
        if v:
            series.setdefault(v[0], set()).add(v[1])
    if not any(len(n) > 1 for n in series.values()):
        return [positions]
    out = {}
    for p in positions:
        v = vols[p]
        out.setdefault(v if v and len(series[v[0]]) > 1 else None, []).append(p)
    return list(out.values())


SAME_SONG_SLACK = 15000      # ms: two lengths on different albums further apart than this (or 10%) are two songs


def _split_lengths(positions, tracks):
    """A 'song' group split where its copies can't be one song: on different albums AND lengths further apart than
    SAME_SONG_SLACK or a tenth ("Intro" of 60 s on one album, "Intro" of 200 s on another: audit 2026-12-11, 34). On
    one album, or a length unknown, they stay together, as before."""
    if len(positions) < 2:
        return [positions]
    up = list(range(len(positions)))

    def top(i):
        while up[i] != i:
            up[i] = up[up[i]]
            i = up[i]
        return i
    ts = [tracks[p] for p in positions]
    for i in range(len(ts)):
        for j in range(i + 1, len(ts)):
            a, b = ts[i], ts[j]
            da, db = a.get("duration"), b.get("duration")
            if (not da or not db or abs(da - db) <= max(SAME_SONG_SLACK, 0.1 * max(da, db))
                    or norm(clean(a.get("album"))) == norm(clean(b.get("album")))):
                up[top(i)] = top(j)
    out = {}
    for i, p in enumerate(positions):
        out.setdefault(top(i), []).append(p)
    return list(out.values())


def find_duplicates(tracks, same_song=True):
    """Groups of positions in `tracks` that repeat a song.

    kind 'exact' = same Plex track twice.
    kind 'song'  = same artist, title and version, different file. A remix, demo, remaster
                   etc. is never grouped with the original, nor live with studio, part 2
                   with part 1, or the artist's "Vol. 2" with their "Vol. 7".
    kind 'live'  = live and studio recordings of the same song; `live` flags which
                   positions are the live ones. Reported separately so either can be kept.
    kind 'version' = an original plus remixes, acoustic, demo... versions of it; `alt` flags
                   the alternative ones and `labels` says what each is.
    """
    seen_key, bases, songs = {}, {}, {}
    for pos, t in enumerate(tracks):
        k = t["ratingKey"]
        if k in seen_key:
            seen_key[k]["positions"].append(pos)
            continue
        seen_key[k] = {"kind": "exact", "positions": [pos]}
        if same_song:
            live, q = is_live(t)
            alt = q - _LIVE - (_LIVE_STYLE if live else set())  # "Stripped Live" is live, not an alt version
            if _REMASTER.search(t.get("title") or ""):
                alt |= {"remastered"}  # a different master: an alternative, though matching ignores it
            # (song_core: "Alone With You" isn't "Alone", nor are two Japanese titles the same: audit 2026-12-11, 3)
            song = (norm(t.get("artist")), song_core(_PART.sub("", clean(t.get("title"))), t.get("artist")),
                    _part(t.get("title")))
            bases.setdefault(song + (alt,), []).append((pos, live, q))
            label = " ".join(sorted(alt) + (["live"] if live else [])) or "original"
            songs.setdefault(song, []).append((pos, bool(alt), label))
    groups = [g for g in seen_key.values() if len(g["positions"]) > 1]
    if same_song:
        for members in bases.values():
            versions = {}
            for pos, live, q in members:
                versions.setdefault((live, q), []).append(pos)
            groups += [{"kind": "song", "positions": s} for p in versions.values()
                       for v in _split_volumes(p, tracks) for s in _split_lengths(v, tracks) if len(s) > 1]
        for members in bases.values():
            if any(m[1] for m in members) and not all(m[1] for m in members):
                groups.append({"kind": "live", "positions": [m[0] for m in members],
                               "live": [m[1] for m in members]})
        for members in songs.values():
            # only when an original is there too, so removing the alternatives always leaves it
            if any(m[1] for m in members) and not all(m[1] for m in members):
                groups.append({"kind": "version", "positions": [m[0] for m in members],
                               "alt": [m[1] for m in members], "labels": [m[2] for m in members]})
    return groups
