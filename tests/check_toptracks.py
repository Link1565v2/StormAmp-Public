"""toptracks.py (Top Tracks on an artist's page) and Plex's popularity read into the library: fakes only, no Plex or Tidal.
    python -I check_toptracks.py C:\\path\\to\\StormAmp
"""
import sys

sys.path.insert(0, sys.argv[1])
import toptracks  # noqa: E402
from plex import track_from_meta  # noqa: E402

fails = 0


def check(name, cond, extra=""):
    global fails
    fails += 0 if cond else 1
    print(f"{'PASS' if cond else 'FAIL'}  {name} {extra}")


def lib(rk, title, dur=200000, popular=None, album="Album"):
    return {"ratingKey": rk, "title": title, "artist": "Band", "album": album, "duration": dur,
            **({"popular": popular} if popular else {})}


def td(tid, title, dur=200000, libt=None):
    return {"id": tid, "title": title, "artist": "Band", "album": "Tidal Album", "duration": dur, "lib": libt}


# ---- the same song, however it's written
k = toptracks._title_key
check("feat. dropped", k("Crazy in Love (feat. Jay-Z)") == k("Crazy in Love"))
check("subtitle dropped", k("Single Ladies (Put a Ring on It)") == k("single ladies"))
check("remaster dropped", k("Yesterday - Remastered 2009") == k("Yesterday") == k("Yesterday [2015 Remaster]"))
check("live kept apart", k("Numb (Live)") != k("Numb") and k("Numb - Live at Wembley") != k("Numb"))
check("remix kept apart", k("Halo (Olly Remix)") != k("Halo"))
check("'olive' isn't 'live'", k("Song (Olive Edit)") == k("Song"))

# ---- the order: Tidal's list, then Plex's popularity, then plays; each song once
A = lib("1", "Hit One", popular=500)
B = lib("2", "Deep Cut", popular=900)
C = lib("3", "Fan Fave")
D = lib("4", "Hit One", album="Greatest Hits", popular=800)      # (the same song on a compilation)
E = lib("5", "Never Played")
F = lib("6", "Big Single", dur=241000)
G = lib("7", "Numb (Live)", popular=100)
songs = [A, B, C, D, E, F, G]
plays = {"3": 7, "2": 1}
top = [td("t1", "Hit One", libt=A), td("t2", "Tidal Only"), td("t3", "Big Single (feat. Someone)", dur=236000)]
got = toptracks.rank(top, songs, plays)
names = [(x["title"], x["why"], (x["lib"] or {}).get("ratingKey")) for x in got]
print("     ", names)
check("Tidal's first, in its order", [x["id"] for x in got[:3]] == ["t1", "t2", "t3"])
check("Tidal's song played from the library's copy", got[0]["lib"] is A)
check("Tidal's own when the library hasn't it", got[1]["lib"] is None)
check("unmatched Tidal song found by title within 15 s", got[2]["lib"] is F)
check("then Plex's popularity", [x["lib"]["ratingKey"] for x in got[3:5]] == ["2", "7"])
check("the compilation copy of a song already listed left out", all((x["lib"] or {}).get("ratingKey") != "4" for x in got))
check("then this person's plays", got[5]["lib"]["ratingKey"] == "3" and got[5]["why"] == "plays")
check("nothing nobody played and Plex hasn't rated", all((x["lib"] or {}).get("ratingKey") != "5" for x in got))
check("each song once", len({(x["lib"] or {}).get("ratingKey") or x["id"] for x in got}) == len(got))
check("no Tidal: the library's alone", [x["lib"]["ratingKey"] for x in toptracks.rank([], songs, {})] == ["2", "4", "7"])
check("too far off in length isn't the same", toptracks.rank([td("t9", "Big Single", dur=300000)], [F], {})[0]["lib"] is None)
many = [lib(str(100 + i), f"S{i}", popular=1000 - i) for i in range(40)]
check("at most 25", len(toptracks.rank([], many, {})) == 25)
check("nothing at all: empty", toptracks.rank(None, [E], {}) == [])

# ---- Plex's ratingCount read into the library as "popular" (only when there is one)
meta = {"ratingKey": 9, "title": "x", "Media": [{"Part": [{"file": "a.flac"}], "audioCodec": "flac"}]}
check("popular read", track_from_meta({**meta, "ratingCount": "123456"}).get("popular") == 123456)
check("popular as a number", track_from_meta({**meta, "ratingCount": 77}).get("popular") == 77)
check("no popular when Plex has none", "popular" not in track_from_meta(meta))
check("no popular for 0 or rubbish", "popular" not in track_from_meta({**meta, "ratingCount": "0"}) and
      "popular" not in track_from_meta({**meta, "ratingCount": "abc"}))

# ---- which Tidal artist is the library's (2026-12-16: Top Tracks showed unrelated artists). Stand-in Tidal answers only.
import tidal  # noqa: E402

ak = toptracks.artist_key
check("The as a word dropped", ak("The Beatles") == ak("Beatles") == ak("beatles"))
check("'Them' isn't 'M'", ak("Them") != ak("M") and ak("Theory of a Deadman") != ak("ory of a Deadman"))
check("'The The' stays itself", ak("The The") == "thethe" and ak("The") == "the")
check("accents folded", ak("Beyoncé") == ak("Beyonce") and ak("Sigur Rós") == ak("Sigur Ros") and ak("LØLØ") == ak("LOLO"))
check("& + and the same", ak("Florence + the Machine") == ak("Florence and the Machine") == ak("Florence & The Machine"))
check("marks dropped", ak("AC/DC") == ak("ACDC") and ak("Guns N' Roses") == ak("Guns N Roses"))
check("no Latin letters: never ''", ak("きゃりーぱみゅぱみゅ") and ak("きゃりーぱみゅぱみゅ") != ak("宇多田ヒカル")
      and ak("!!!") != ak("") and ak("!!!") != ak("???"))


def tt(tid, title, aid, others=()):
    return {"ratingKey": tid, "id": tid, "title": title, "artist": "x", "artistId": aid, "artistIds": [aid, *others]}


def page(aid, albums, top):
    return {"id": aid, "albums": [{"title": t, "artistId": aid} for t in albums], "top": top}


# two bands called Ghost: the library's is the one with Opus Eponymous and Square Hammer
PAGES = {
    "1": page("1", ["Ghost Stories", "Lost Tapes"], [tt("a1", "Haunted", "1"), tt("a2", "Boo", "1")]),
    "2": page("2", ["Opus Eponymous", "Meliora (Deluxe Edition)"], [tt("b1", "Square Hammer", "2"), tt("b2", "Mary on a Cross", "2")]),
    "3": page("3", ["Greatest Hits"], [tt("c1", "Square Hammer", "3")]),
    "9": page("9", ["Somebody Else's"], [tt("d1", "Other Song", "9")]),
}
asked = []


def page_of(aid):
    asked.append(aid)
    return PAGES.get(aid)


ghost = [{"id": "1", "name": "Ghost"}, {"id": "2", "name": "Ghost"}, {"id": "7", "name": "Ghostface Killah"}]
lib_al, lib_tr = ["Opus Eponymous", "Meliora"], ["Square Hammer", "Cirice", "Dance Macabre"]
a, why = toptracks.pick_artist("Ghost", ghost, page_of, lib_al, lib_tr)
check("same name twice: the one the library agrees with, not Tidal's first", a and a["id"] == "2" and why == "best", (a, why))
check("a longer name never a candidate", "7" not in asked)
a, why = toptracks.pick_artist("Ghost", ghost[:1], page_of, lib_al, lib_tr)
check("the only one of that name, but nothing of theirs in the library: none", a is None and why == "unsure", (a, why))
a, why = toptracks.pick_artist("Ghost", ghost[1:2], page_of, lib_al, lib_tr)
check("the only one, and the library agrees: it", a and a["id"] == "2" and why == "only", (a, why))
a, why = toptracks.pick_artist("Ghost", [{"id": "9", "name": "Ghostly"}, {"id": "7", "name": "Ghostface Killah"}], page_of, lib_al, lib_tr)
check("only other names: none", a is None and why == "noName", (a, why))
a, why = toptracks.pick_artist("Ghost", [], page_of, lib_al, lib_tr)
check("Tidal found nobody: none", a is None and why == "noName")
# (both agree equally: one song each, nothing to choose by)
tie = [{"id": "2x", "name": "Ghost"}, {"id": "3", "name": "Ghost"}]
PAGES["2x"] = page("2x", ["Something"], [tt("e1", "Square Hammer", "2x")])
a, why = toptracks.pick_artist("Ghost", tie, page_of, lib_al, lib_tr)
check("two agree equally: none guessed", a is None and why == "tied", (a, why))
a, why = toptracks.pick_artist("Ghost", tie, page_of, lib_al, lib_tr, stored=[{"id": "3", "name": "Ghost"}])
check("two agree equally, one is followed: that one", a and a["id"] == "3" and why == "followed", (a, why))
a, why = toptracks.pick_artist("Ghost", ghost[:1], page_of, lib_al, lib_tr, stored=[{"id": "2", "name": "Ghost"}])
check("a followed artist the search missed is still looked at", a and a["id"] == "2", (a, why))
a, why = toptracks.pick_artist("Ghost", ghost[1:2], page_of, lib_al, lib_tr, stored=[{"id": "9", "name": "Somebody"}])
check("a followed artist of another name isn't a candidate", a and a["id"] == "2", (a, why))
a, why = toptracks.pick_artist("Ghost", tie, page_of, lib_al, lib_tr, stored=[{"id": "1", "name": "Ghost"}])
check("a followed artist the library disagrees with doesn't win", a is None and why == "tied", (a, why))
# (a guest spot on someone else's album isn't theirs: albums by another id don't count)
PAGES["4"] = {"id": "4", "albums": [{"title": "Opus Eponymous", "artistId": "99"}], "top": []}
a, why = toptracks.pick_artist("Ghost", [{"id": "4", "name": "Ghost"}], page_of, lib_al, lib_tr)
check("another artist's album on their page doesn't count", a is None, (a, why))
# The, accents, a common name
PAGES["5"] = page("5", ["Is This It"], [tt("f1", "Last Nite", "5")])
a, _ = toptracks.pick_artist("Strokes", [{"id": "5", "name": "The Strokes"}], page_of, ["Is This It"], [])
check("'Strokes' in the library is Tidal's 'The Strokes'", a and a["id"] == "5")
PAGES["6"] = page("6", ["Ágætis byrjun"], [])
a, _ = toptracks.pick_artist("Sigur Ros", [{"id": "6", "name": "Sigur Rós"}], page_of, ["Agaetis byrjun"], [])
check("accents in the name and album", a and a["id"] == "6")
PAGES["8"] = page("8", ["Album"], [])
a, why = toptracks.pick_artist("Them", [{"id": "8", "name": "M"}], page_of, ["Album"], [])
check("'Them' never takes Tidal's 'M'", a is None and why == "noName")
a, why = toptracks.pick_artist("きゃりーぱみゅぱみゅ", [{"id": "8", "name": "宇多田ヒカル"}], page_of, ["Album"], [])
check("a non-Latin name never meets another", a is None and why == "noName")
many = [{"id": f"m{i}", "name": "John Smith"} for i in range(10)]
asked.clear()
toptracks.pick_artist("John Smith", many, page_of, [], [])
check("a common name: at most 4 pages asked", len(asked) == toptracks.CANDIDATES == 4, asked)

# ---- only the songs crediting them
top = [tt("g1", "Mine", "2"), tt("g2", "Guest Spot", "50", others=["2"]), tt("g3", "Someone Else's", "50"),
       {"ratingKey": "g4", "title": "Old Cache, Mine", "artistId": "2"}, {"ratingKey": "g5", "title": "Old Cache, Not", "artistId": "50"}]
own = [t["ratingKey"] for t in toptracks.own_tracks(top, "2")]
check("main or credited kept, others dropped", own == ["g1", "g2", "g4"], own)
check("agreement ignores songs not crediting them",
      toptracks.agreement({"albums": [], "top": [tt("h1", "Square Hammer", "50")]}, "2", [], ["Square Hammer"]) == 0)

# ---- Tidal's track (a stand-in JSON:API answer) carries every artist it credits
res = {"id": "t1", "attributes": {"title": "Song", "duration": "PT3M"},
       "relationships": {"artists": {"data": [{"id": "10", "type": "artists"}, {"id": "11", "type": "artists"}]},
                         "albums": {"data": [{"id": "a", "type": "albums"}]}}}
inc = {("artists", "10"): {"name": "Lead"}, ("artists", "11"): {"name": "Guest"}, ("albums", "a"): {"title": "LP"}}
tr = tidal._track(res, inc)
check("track: artistId the lead, artistIds all", tr["artistId"] == "10" and tr["artistIds"] == ["10", "11"], tr.get("artistIds"))

# ---- Meter (16 Dec, "still not right"): Tidal credited a Polish band's EP songs to Meter's id; not Meter's own release
mpage = {"albums": [{"id": "al1", "title": "Testing My Patience", "artistId": "m"}, {"id": "al2", "title": "Summer", "artistId": "m"},
                    {"id": "al9", "title": "Someone's Comp", "artistId": "va"}]}
marked = [{"id": "1", "title": "Watch Me Bleed", "albumId": "al1", "lib": {"ratingKey": "5"}},
          {"id": "2", "title": "New One", "albumId": "al2", "lib": None},
          {"id": "3", "title": "PUZZEL", "albumId": "pl", "lib": None},
          {"id": "4", "title": "FILTR", "albumId": "al9", "lib": None},
          {"id": "5", "title": "Dreaming (Radio Edit)", "albumId": "x", "lib": None},
          {"id": "6", "title": "Headlock", "albumId": "x", "lib": None},
          {"id": "7", "title": "Old Cache", "lib": None}]
kept = [x["id"] for x in toptracks.on_own_releases(marked, mpage, "m", ["Headlock", "Dreaming"])]
check("songs off another's release left out; yours and their own releases' kept", kept == ["1", "2", "5", "6"], kept)
check("no page: only what you have", [x["id"] for x in toptracks.on_own_releases(marked, None, "m", [])] == ["1"])

# ---- the weekly run's order (16 Dec, "Prioritise actually played")
rows = [(1, "s1", "a", 0), (2, "s2", "b", 0), (3, "s2", "a", 0), (4, "duet", "a", 0)]
of = {"s1": ["A"], "s2": ["B"], "duet": ["B", "C"]}
check("most played first, the never-played after in their order",
      toptracks.played_first(["A", "B", "C", "D", "E"], rows, lambda rk: of.get(rk, [])) == ["B", "A", "C", "D", "E"])
check("no plays read yet: the order as given", toptracks.played_first(["x", "y"], None, lambda rk: []) == ["x", "y"])

print(f"\n{'ALL PASS' if not fails else f'{fails} FAILED'}")
sys.exit(1 if fails else 0)
