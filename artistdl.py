"""Download an artist's releases with Tidarr, from their page (2026-12-07, the user: "download all releases;
download studio albums (skip any live stuff). Also option to skip acoustics").

plan() is the rules alone, with nothing asked of Tidal or Tidarr, so tests/check_artistdl.py can try them on a
made-up discography. app.py tidal_artist_dl reads the artist from Tidal (each release marked inLibrary as the
Tidal pages mark them), Tidarr's queue and tidarr_got, and queues what's left with tidarr_download, which still
leaves out anything downloaded before and Dolby Atmos the person may not have.

The choices:
  "all"     every release of the artist's own: albums, EPs, singles, compilations, live ones
  "studio"  albums only, and none that's live (by its title: Tidal has no "live" type). Singles, EPs and
            compilations only if asked for (include: any of "singles", "eps", "compilations"; 2026-12-07, the
            user: "Add option to include singles, eps, compilations"); a live one of those still never
            goes
  acoustic  (either choice) also leave out any with "Acoustic" in the title
Editions of one release (deluxe, clean, Dolby Atmos) are one: the one to get is picked as on the artist's
"not in Plex" list (tidal.releases_missing): stereo, explicit, the most tracks.

The album over the single (2026-12-09, the user: "prioritise the album version over single versions when avoiding
double ups ... If I have the single version already, still download the full album"):
  - an album or EP counts as in your library only if your copy has all its songs (lib_tracks, against its smallest
    stereo edition, tidal.edition_tracks: a deluxe's extras don't count): the single of its title track, or some of
    its songs, don't, and the album is downloaded, its row saying how many you have ("libTracks" of "of"; 2026-12-09,
    the user asked for incomplete ones on the artist page too, and at first this took half as whole)
  - a single or EP left to get whose songs are all on an album or EP that's being got, or that you have (whole), in
    Tidarr or downloaded before, is left out ("On <album>"): the album's version is the one kept. Its songs are
    compared as release keys (a "Radio Edit" is the album's song; a remix, live or acoustic one isn't), read from
    Tidal (songs_of); one Tidal doesn't answer for is kept
"""
import re

import tidal

# "Live", read from the title. Only where it says the recording is live: "(Live)", "[Live at …]", "- Live",
# "Live at/from/in/on …", "Live!", a title that's just "Live", "Unplugged", "In Concert". Never a title that just
# starts or ends with the word ("Live Through This", "Long Live" are studio albums) or has it inside another ("Alive").
_LIVE = re.compile(r"[\(\[]\s*live\b|\s[-–—:]\s*live\b|\blive\s+(?:at|from|in|on|session|sessions|recording|recordings|"
                   r"album|tour|edition|version|performance)\b|\blive\s*!|^\s*live\s*$|\bunplugged\b|\bin\s+concert\b",
                   re.I)
# a compilation, read from the title (Tidal calls most of them ALBUM)
# a title that starts or ends with the word: live as often as not ("Live After Death", "Greatest Hits Live" are;
# "Live Through This", "Long Live" aren't). Those are decided by their songs (plan's looks_live: app.py asks Tidal for
# the album, and most of its songs being "(Live)" makes it live).
_MAYBE_LIVE = re.compile(r"^\W*live\b|\blive\W*$", re.I)
_COMPILATION = re.compile(r"\b(?:greatest\s+hits|best\s+of|the\s+very\s+best|anthology|the\s+essential|the\s+collection|"
                          r"compilation|b[\s-]?sides|rarities|hits\s+collection|singles\s+collection)\b", re.I)
_ACOUSTIC = re.compile(r"\bacoustic\b", re.I)

CHOICES = ("all", "studio")
INCLUDES = ("singles", "eps", "compilations")
MOST = 300          # (releases looked at: Tidal's artist pages list far fewer)


def is_live(title):
    return bool(_LIVE.search(title or ""))


def maybe_live(title):
    return not is_live(title) and bool(_MAYBE_LIVE.search(title or ""))


def songs_live(titles):
    """An album's songs (their titles, with Tidal's version in brackets as tidal.py gives them) say it's live: at
    least half of them are."""
    titles = [t for t in titles if t]
    return bool(titles) and sum(1 for t in titles if is_live(t) or re.search(r"\blive\b", t, re.I)) * 2 >= len(titles)


def is_compilation(a):
    return (a.get("type") or "").upper() == "COMPILATION" or bool(_COMPILATION.search(a.get("title") or ""))


def is_acoustic(title):
    return bool(_ACOUSTIC.search(title or ""))


def kind_of(a):
    t = (a.get("type") or "").upper()
    return t if t in ("SINGLE", "EP", "COMPILATION") else "ALBUM"


def _pick(eds):
    return min(eds, key=lambda a: (bool(a.get("atmos")), not a.get("explicit"), -(a.get("tracks") or 0)))


def _whole(lib_count, tracks):
    """Your copy (lib_count songs; None: not known) is the release (tracks songs), not just some of it."""
    return lib_count is None or not tracks or lib_count >= tracks


def _song_key(title, artist=""):
    k = tidal._release_key(title, artist)
    return k[0], tuple(sorted(k[1]))


def _had(had, e):
    """had's answer for one edition: falsy (not downloaded), "failed" (asked for as often as it is and failed each
    time: TidarrGot.had), or anything else (downloaded before)."""
    return had(str(e.get("id")))


def plan(albums, artist_id, choice="all", skip_acoustic=False, states=None, had=None, atmos_ok=True, include=(),
         looks_live=None, lib_tracks=None, songs_of=None):
    """(get, skipped): the releases to queue, and those left out, each {"id", "title", "year", "type", "tracks",
    "atmos"} (skipped ones with "why"). Newest first.
    albums: the artist's releases as Tidal's artist page has them (app.py tidal_artist: "inLibrary" marked).
    states: {id: Tidarr's state} (its queue now); had: a function id -> True for one downloaded before
    (tidarr_got), "failed" for one that failed every time it was asked for (said so, not "Downloaded before"); atmos_ok: this person may get a Dolby Atmos-only edition (and Tidarr can); include: with "studio",
    the kinds to take as well ("singles", "eps", "compilations"); looks_live: a function id -> True for a release
    whose songs say it's live, asked (with "studio" only) of one whose title only might be (maybe_live).
    lib_tracks: a function (the library album's key, its inLibrary) -> how many songs your copy has (None: not known);
    songs_of: a function [ids] -> {id: [song titles] or None (Tidal didn't answer)}, for singles and EPs on albums."""
    if choice not in CHOICES:
        raise ValueError(choice)
    states, groups = states or {}, {}
    for a in albums[:MOST]:
        if artist_id and str(a.get("artistId") or "") != str(artist_id):
            continue            # (one they're only a guest on)
        k = tidal._release_key(a.get("title"), a.get("artist"))
        groups.setdefault((k[0], tuple(sorted(k[1])), k[2], kind_of(a)), []).append(a)
    get, skipped = [], []
    for eds in groups.values():
        a = _pick(eds)
        row = {"id": str(a.get("id")), "title": a.get("title") or "", "year": a.get("year") or "",
               "date": min((e.get("date") or "" for e in eds if e.get("date")), default="") or a.get("date") or "",
               "type": kind_of(a), "tracks": a.get("tracks") or 0, "atmos": bool(a.get("atmos"))}
        why, part = None, None
        if choice == "studio" and row["type"] == "SINGLE" and "singles" not in include:
            why = "Single"
        elif choice == "studio" and row["type"] == "EP" and "eps" not in include:
            why = "EP"
        elif choice == "studio" and (is_live(row["title"]) or (looks_live and maybe_live(row["title"])
                                                                and looks_live(row["id"]))):
            why = "Live"
        elif choice == "studio" and is_compilation(a) and "compilations" not in include:
            why = "Compilation"
        elif skip_acoustic and is_acoustic(row["title"]):
            why = "Acoustic"
        elif any(e.get("inLibrary") and (row["type"] == "SINGLE" or not lib_tracks
                                         or _whole(lib_tracks(e["inLibrary"]), tidal.edition_tracks(eds))) for e in eds):
            why = "In your library"
        elif any((states.get(str(e.get("id"))) or "") in ("queued", "downloading", "processing") for e in eds):
            why = "Already in Tidarr"
        elif any(states.get(str(e.get("id"))) == "finished" or (had and _had(had, e) not in (None, False, "failed"))
                 for e in eds):
            why = "Downloaded before"
        elif had and any(_had(had, e) == "failed" for e in eds):
            why = "Failed in Tidarr"        # (tried as often as it is, audit 2026-12-11: never "Downloaded before")
        elif row["atmos"] and not atmos_ok:
            why = "Dolby Atmos only"
        if lib_tracks and row["type"] != "SINGLE" and why not in ("In your library",):
            got = max((lib_tracks(e["inLibrary"]) or 0 for e in eds if e.get("inLibrary")), default=0)
            if got:
                part = {"libTracks": got, "of": tidal.edition_tracks(eds)}
        (skipped if why else get).append({**row, **(part or {}), **({"why": why} if why else {})})
    if songs_of:
        get, skipped = _albums_first(get, skipped, songs_of)
    for xs in (get, skipped):
        xs.sort(key=lambda r: r["date"], reverse=True)
    return get, skipped


def _albums_first(get, skipped, songs_of):
    """Singles and EPs in get whose songs are all on an album (or a bigger EP) being got or already had: moved to
    skipped, "On <album>"."""
    small = [r for r in get if r["type"] in ("SINGLE", "EP")]
    if not small:
        return get, skipped
    have = ("In your library", "Already in Tidarr", "Downloaded before")
    covers = [r for r in get + [x for x in skipped if x["why"] in have] if r["type"] in ("ALBUM", "EP", "COMPILATION")]
    if not covers:
        return get, skipped
    ask = [r["id"] for r in covers] + [r["id"] for r in small if r["type"] == "EP" or r["tracks"] > 1]
    songs = songs_of(list(dict.fromkeys(ask))) or {}
    on = {}                     # song key -> the album it's on (an album before an EP, then the earliest)
    for r in sorted(covers, key=lambda r: (r["type"] != "ALBUM", r["date"]), reverse=False):
        for t in songs.get(r["id"]) or []:
            on.setdefault(_song_key(t), r)
    out = []
    for r in get:
        if r in small:
            mine = [r["title"]] if r["type"] == "SINGLE" and r["tracks"] <= 1 else songs.get(r["id"])
            hits = [on.get(_song_key(t)) for t in mine or []]
            big = [h for h in hits if h and h is not r and h["tracks"] > r["tracks"]]
            if mine and len(big) == len(hits):
                skipped.append({**r, "why": f"On {big[0]['title']}"})
                continue
        out.append(r)
    return out, skipped
