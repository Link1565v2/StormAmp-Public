"""Offline checks of the Tidal backup (no Tidal account or Plex needed): picking the right
Tidal track, and syncing playlists against a fake Tidal that follows the API's rules.

    python tests\\check_tidal.py
"""
import os
import random
import sys
import tempfile

sys.path.insert(0, os.path.dirname(os.path.dirname(os.path.abspath(__file__))))
sys.stdout.reconfigure(encoding="utf-8", errors="replace")
import tidal  # noqa: E402

fails = 0


def check(what, got, want):
    global fails
    if got != want:
        fails += 1
        print(f"FAIL {what}: got {got!r}, want {want!r}")


def cand(id, title, artist, album, secs, explicit=False):
    return {"ratingKey": id, "title": title, "artist": artist, "albumArtist": artist.split(",")[0], "album": album,
            "albumType": "ALBUM", "duration": secs * 1000, "explicit": explicit, "file": ""}


def plex(title, artist, album, secs):
    return {"ratingKey": "1", "title": title, "artist": artist, "album": album, "duration": secs * 1000}


# ---- choosing
numb = [cand("10", "Numb", "Linkin Park", "Meteora", 185), cand("11", "Numb (Live)", "Linkin Park", "Live in Texas", 190),
        cand("12", "Numb / Encore", "Jay-Z, Linkin Park", "Collision Course", 205)]
r = tidal.choose(plex("Numb", "Linkin Park", "Meteora", 186), numb)
check("plain match", (r["status"], r["id"]), ("auto", "10"))
r = tidal.choose(plex("Numb (Live)", "Linkin Park", "Live in Texas", 190), numb)
check("live version", (r["status"], r["id"]), ("auto", "11"))
# on the single and the album: same recording, not a doubt
both = [cand("20", "Outsiders", "Against The Current", "Outsiders - Single", 200),
        cand("21", "Outsiders", "Against The Current", "Past Lives", 200)]
r = tidal.choose(plex("Outsiders", "Against The Current", "Some Compilation", 200), both)
check("single and album", r["status"], "auto")
r = tidal.choose(plex("Outsiders", "Against The Current", "Past Lives", 200), both)
check("album preferred", r["id"], "21")
# explicit and clean on one album: the explicit one
ec = [cand("30", "Song", "Artist", "Album", 180, False), cand("31", "Song", "Artist", "Album", 180, True)]
check("explicit twin", tidal.choose(plex("Song", "Artist", "Album", 180), ec)["id"], "31")
check("clean asked", tidal.choose(plex("Song (Clean)", "Artist", "Album", 180), ec)["id"], "30")
# nothing like it
r = tidal.choose(plex("Totally Different", "Nobody", "X", 100), numb)
check("no match", (r["status"], r["id"]), ("none", None))
check("nothing found", tidal.choose(plex("A", "B", "C", 1), [])["status"], "none")
# wrong length: not sure
r = tidal.choose(plex("Numb", "Linkin Park", "Meteora", 300), numb[:1])
check("wrong length is not auto", r["status"] != "auto", True)
# remaster tag on Tidal's version field
r = tidal.choose(plex("Hell March", "Frank Klepacki", "Red Alert", 200),
                 [cand("40", "Hell March (Remastered 2020)", "Frank Klepacki", "Red Alert Remastered", 201)])
check("remaster counts as the song", r["status"] in ("auto", "review"), True)
check("query", tidal.query_for({"title": "Song (feat. X) [Explicit]", "artist": "A & B"}), "A Song")
check("seconds", tidal._seconds("PT1H2M3.5S"), 3723.5)


# ---- order
def apply_moves(cur, desired, group=True):
    cur = [dict(x) for x in cur]
    for run, before in tidal.moves(cur, desired):
        for chunk in ([run] if group else [[x] for x in run]):
            ids = {x["itemId"] for x in chunk}
            rest = [x for x in cur if x["itemId"] not in ids]
            at = next(i for i, x in enumerate(rest) if x["itemId"] == before) if before else len(rest)
            cur = rest[:at] + [x for x in chunk] + rest[at:]
    return [x["id"] for x in cur]


rnd = random.Random(7)
for n in range(300):
    ids = [str(i) for i in range(rnd.randint(0, 40))]
    desired = ids[:]
    rnd.shuffle(desired)
    if rnd.random() < 0.5 and ids:  # mostly in order, a few moved
        desired = ids[:]
        for _ in range(rnd.randint(1, 4)):
            desired.insert(rnd.randrange(len(desired)), desired.pop(rnd.randrange(len(desired))))
    cur = [{"type": "tracks", "id": i, "itemId": "it" + i} for i in ids]
    if apply_moves(cur, desired) != desired:
        check(f"moves #{n}", apply_moves(cur, desired), desired)
cur = [{"type": "tracks", "id": i, "itemId": "it" + i} for i in "abcdefghij"]
check("one move only", len(tidal.moves(cur, list("abcdefgjhi"))), 1)
check("no moves when in order", tidal.moves(cur, list("abcdefghij")), [])


# ---- sync against a fake Tidal
class FakeTidal:
    """Playlists in memory, with the API's documented behaviour (PATCH moves the selection
    before positionBefore, or to the end). `reverse_groups` puts a moved group in reverse,
    to check the one-at-a-time fallback."""
    def __init__(self, catalogue, reverse_groups=False):
        self.cat, self.lists, self.n, self.rev, self.calls = catalogue, {}, 0, reverse_groups, []

    def search(self, q):
        words = set(q.lower().split())
        return [i for i, t in self.cat.items() if words & set((t["title"] + " " + t["artist"]).lower().split())]

    def tracks(self, ids):
        return [dict(self.cat[i]) for i in ids if i in self.cat]

    def playlist(self, pid):
        return {"id": pid, "name": self.lists[pid]["name"], "description": self.lists[pid]["desc"]} if pid in self.lists else None

    def create_playlist(self, name, desc):
        self.n += 1
        pid = f"pl{self.n}"
        self.calls.append("create")
        self.lists[pid] = {"name": name, "desc": desc, "items": []}
        return pid

    def update_playlist(self, pid, name, desc):
        self.calls.append("update")
        self.lists[pid]["name"], self.lists[pid]["desc"] = name, desc

    def items(self, pid):
        # YouTube Music answers a read of a brand-new empty playlist with an empty page, which
        # reads as being signed out (15 November 2026): a sync mustn't read one it just made
        if self.calls and self.calls[-1] == "create" and not self.lists[pid]["items"]:
            raise tidal.TidalError("an empty page: read a playlist it had only just made", 401)
        return [dict(x) for x in self.lists[pid]["items"]]

    def add(self, pid, ids):
        self.calls.append("add")
        for i in ids:
            if i in self.cat and not self.cat[i].get("gone"):
                self.n += 1
                self.lists[pid]["items"].append({"type": "tracks", "id": i, "itemId": f"u{self.n}"})
        return [i for i in ids if self.cat.get(i, {}).get("gone")]

    def remove(self, pid, items):
        self.calls.append("remove")
        gone = {x["itemId"] for x in items}
        self.lists[pid]["items"] = [x for x in self.lists[pid]["items"] if x["itemId"] not in gone]

    def move(self, pid, items, before=None):
        self.calls.append("move")
        cur = self.lists[pid]["items"]
        sel = [x for x in cur if x["itemId"] in {y["itemId"] for y in items}]
        sel = sorted(sel, key=lambda x: [y["itemId"] for y in items].index(x["itemId"]))
        if self.rev:
            sel = sel[::-1]
        rest = [x for x in cur if x not in sel]
        at = next(i for i, x in enumerate(rest) if x["itemId"] == before) if before else len(rest)
        self.lists[pid]["items"] = rest[:at] + sel + rest[at:]


class FakePlex:
    def __init__(self, lists):
        self.lists = lists

    def playlist(self, pid):
        return {"id": pid, "title": self.lists[pid][0], "summary": self.lists[pid][2] if len(self.lists[pid]) > 2 else ""}

    def playlist_items(self, pid):
        return [dict(t) for t in self.lists[pid][1]]


catalogue, library = {}, []
for i in range(30):
    catalogue[str(100 + i)] = cand(str(100 + i), f"Song{i} Word{i}", f"Band{i}", f"Album{i}", 150 + i)
    library.append({"ratingKey": str(i), "title": f"Song{i} Word{i}", "artist": f"Band{i}", "album": f"Album{i}",
                    "duration": (150 + i) * 1000})
library.append({"ratingKey": "99", "title": "Not On Tidal", "artist": "Nobody", "album": "None", "duration": 99000})
catalogue["129"]["gone"] = True  # matched, but Tidal won't add it (not available here)


def run(fake, px, path, pid="1"):
    b = tidal.Backup(path, lambda: fake, lambda: px)
    b.sync([pid])
    return b


tmp = tempfile.mkdtemp()
state = os.path.join(tmp, "tidal.json")
for rev in (False, True):
    for f in (state, state + ".prev"):  # (its last copy too, which is read when there's none: a fresh start)
        if os.path.exists(f):
            os.remove(f)
    fake = FakeTidal(catalogue, reverse_groups=rev)
    tracks = [library[i] for i in [0, 1, 2, 3, 4, 5, 6, 7, 29, 30]]
    px = FakePlex({"1": ("ZZ Test", tracks)})
    b = run(fake, px, state)
    res = b.state["playlists"]["1"]
    check(f"first sync ok (rev={rev})", res.get("error"), None)
    tp = res["tidalId"]
    check("first sync contents", [x["id"] for x in fake.items(tp)], [str(100 + i) for i in range(8)])
    check("counts", (res["matched"], res["none"], res["unavailable"]), (9, 1, ["129"]))
    # reorder, remove, add, rename in Plex; sync again
    tracks = [library[i] for i in [7, 2, 3, 4, 5, 6, 10, 0, 11, 12]]
    px.lists["1"] = ("ZZ Test renamed", tracks)
    b = run(fake, px, state)
    res = b.state["playlists"]["1"]
    check(f"second sync ok (rev={rev})", res.get("error"), None)
    check("same Tidal playlist", res["tidalId"], tp)
    check("renamed", fake.lists[tp]["name"], "ZZ Test renamed")
    check("default description", fake.lists[tp]["desc"], tidal.DESCRIPTION)
    check("second sync contents", [x["id"] for x in fake.items(tp)], [str(100 + i) for i in [7, 2, 3, 4, 5, 6, 10, 0, 11, 12]])
    # a duplicate added on Tidal by hand, and a song moved there: put back
    fake.lists[tp]["items"].insert(0, {"type": "tracks", "id": "107", "itemId": "x1"})
    fake.lists[tp]["items"].append(fake.lists[tp]["items"].pop(3))
    fake.calls.clear()
    b = run(fake, px, state)
    check("repair", [x["id"] for x in fake.items(tp)], [str(100 + i) for i in [7, 2, 3, 4, 5, 6, 10, 0, 11, 12]])
    # a description written in Plex goes across; then nothing changed: no writes at all
    px.lists["1"] = ("ZZ Test renamed", tracks, "  Songs for\n the drive  ")
    b = run(fake, px, state)
    check("description", fake.lists[tp]["desc"], "Songs for the drive")
    fake.calls.clear()
    b = run(fake, px, state)
    check("no writes when in step", fake.calls, [])
    # deleted on Tidal: not made again, said, and marked for the service to stop syncing it (2026-12-18, the owner's
    # ask: deleted on one side only, it isn't synced any more - musicservices.Service.sync does that with svcGone)
    del fake.lists[tp]
    n_lists = len(fake.lists)
    b = run(fake, px, state)
    r1 = b.state["playlists"]["1"]
    check("deleted on Tidal: not made again", (len(fake.lists), bool(r1.get("svcGone")), "isn't synced any more" in (r1.get("error") or "")),
          (n_lists, True, True))

# the owner's choices stick, and are used
b = tidal.Backup(state, lambda: fake, lambda: px)
b.choose("99", "101")
check("manual kept", b.match_for(fake, library[30])["status"], "manual")
b.choose("99", None)
check("skip kept", b.match_for(fake, library[30])["status"], "skip")
changed = dict(library[30], title="Renamed In Plex")
check("changed track looked up again", b.match_for(fake, changed)["status"] != "skip", True)

# ---- an artist's releases on Tidal against the library's (their page in the library)
def rel(id, title, date, type="ALBUM", artist="A1", explicit=False, atmos=False, tracks=10, names="A One"):
    return {"id": id, "title": title, "date": date, "year": date[:4], "type": type, "artistId": artist,
            "artist": names, "explicit": explicit, "atmos": atmos, "tracks": tracks}


rels = [rel("1", "Brand New", "2026-09-01"),                                   # missing, new
        rel("2", "Brand New", "2026-09-01", atmos=True),                       # (its Atmos edition)
        rel("3", "Old Favourite (Deluxe Edition)", "2020-05-01", tracks=18),   # had (an edition)
        rel("4", "Old Favourite", "2018-03-01"),
        rel("5", "Old Favourite (Live)", "2021-01-01"),                        # missing: a live album is another
        rel("6", "Hit Song", "2025-12-01", type="SINGLE"),                     # had: the song's in the library
        rel("7", "Other Song", "2026-10-01", type="SINGLE"),                   # missing, new
        rel("8", "Clean One", "2019-01-01"), rel("9", "Clean One", "2019-01-01", explicit=True),   # missing: the explicit one
        rel("10", "Guest Spot", "2026-10-02", artist="B2"),                    # theirs, not A1's: left out
        rel("11", "First EP - EP", "2015-01-01", type="EP"),                   # had ("First EP - EP" in Plex)
        # a collaboration is its own release, whichever of the two the library has (17 Nov 2026:
        # "Hey There Delilah feat. LØLØ" 2026 was taken for the "Hey There Delilah" of 2006)
        rel("12", "Hit Song", "2026-11-01", type="SINGLE", names="A One, Guest"),   # missing: theirs with a guest
        rel("13", "Duet", "2024-01-01", names="A One, Guest"),                 # had ("Duet (feat. Guest)" in Plex)
        rel("14", "Duet", "2023-01-01")]                                       # missing: the one without the guest
LIB_ALBUMS = [("Old Favourite", "A One"), ("First EP - EP", "A One"), ("Duet (feat. Guest)", "A One")]
LIB_SONGS = [("Hit Song", "A One"), ("Another", "A One")]
miss, have, total = tidal.releases_missing(rels, "A1", LIB_ALBUMS, LIB_SONGS, today="2026-11-08")
check("releases missing (with an Atmos edition beside its stereo one)", [(a["id"], a["new"]) for a in miss],
      [("12", True), ("7", True), ("1", True), ("2", True), ("14", False), ("5", False), ("9", False)])
check("releases had", (have, total), (4, 10))
check("first edition's date", next(a for a in miss if a["id"] == "1")["year"], "2026")

# an edition after a colon is the same album (4 Dec 2026: Plex's "Matriarchy: Queen Edition" left Tidal's
# "Matriarchy (Queen Edition)" listed as missing); a title's own words after a colon are not an edition
rels2 = [rel("20", "Matriarchy (Queen Edition)", "2024-05-17", tracks=16), rel("21", "Matriarchy", "2024-03-01"),
         rel("22", "Twin Fantasy (Face to Face)", "2018-02-16")]
miss, have, total = tidal.releases_missing(rels2, "A1", [("Matriarchy: Queen Edition", "A One"), ("Twin Fantasy: Mirror to Mirror", "A One")], [],
                                           today="2026-12-04")
check("edition after a colon: had", ([a["id"] for a in miss], have, total), (["22"], 1, 2))
# (audit 4 Dec: the rule cut everything from the first colon or dash when an edition word came anywhere later, so
# with the plain album in the library these four other releases all read as owned, and left the missing list)
PAIRS = [("Greatest Hits: Volume 2 (Deluxe Edition)", "Greatest Hits"), ("The Wall - Live in Berlin (Remastered)", "The Wall"),
         ("Garage Inc. - Disc 2 (Remastered)", "Garage Inc."), ("Twin Fantasy: Face to Face (Remastered)", "Twin Fantasy")]
for n, (other, plain) in enumerate(PAIRS):
    check(f"another album, not an edition: {other}", tidal.album_core(other) != tidal.album_core(plain), True)
    check(f"...nor the same release: {other}", tidal._release_key(other, "A One") != tidal._release_key(plain, "A One"), True)
    miss, have, total = tidal.releases_missing([rel(str(40 + n), other, "2020-01-01")], "A1", [(plain, "A One")], [], today="2026-12-04")
    check(f"...so it's listed as missing: {other}", ([a["id"] for a in miss], have, total), ([str(40 + n)], 0, 1))
check("a live album keeps 'live' with an edition after it", "live" in tidal._release_key("The Wall - Live in Berlin: Deluxe Edition")[1], True)
check("an edition of that title is still that title", tidal.album_core("Twin Fantasy: Face to Face (Remastered)"),
      tidal.album_core("Twin Fantasy: Face to Face"))
for same in ("Matriarchy: Queen Edition", "Matriarchy (Queen Edition)", "Matriarchy - Queen Edition", "Matriarchy: Deluxe Edition",
             "Matriarchy - 2024 Remaster", "Matriarchy: 10th Anniversary Edition", "Matriarchy - Deluxe"):
    check(f"an edition is the album: {same}", tidal.album_core(same), tidal.album_core("Matriarchy"))
for other in ("Red: Taylor's Version", "Twin Fantasy: Face to Face", "Greatest Hits: Volume 2 Deluxe Edition",
              "The Wall - Live in Berlin Remastered", "The Wall: Live Edition", "Garage Inc. - Disc 2"):
    check(f"not an edition: {other}", tidal.album_core(other) != tidal.album_core(other.split(":")[0].split(" - ")[0]), True)
miss, have, total = tidal.releases_missing([rel("30", "Opinion", "2026-02-01", atmos=True), rel("31", "Opinion", "2026-02-01")],
                                           "A1", [("Opinion", "A One")], [], today="2026-12-04")
check("an Atmos edition of one you have isn't listed", (miss, have, total), ([], 1, 1))
# a release crediting them, not first (2026-12-18, the user: "Tidal not showing the dogfight single": "Carrie Okay,
# salem ilese, Alna, LØLØ" on LØLØ's page, which YouTube Music's section showed); one not crediting them still left out
collab = [dict(rel("50", "Dogfight", "2026-11-20", type="SINGLE", artist="B2", names="B Two, C Three, A One"), artistIds=["B2", "C3", "A1"]),
          dict(rel("51", "Their Own", "2026-11-21", artist="B2", names="B Two"), artistIds=["B2"]),
          rel("52", "Kept From Before", "2026-11-22", artist="B2", names="B Two, A One")]   # (no artistIds: first artist only)
miss, have, total = tidal.releases_missing(collab, "A1", [], [], today="2026-12-18")
check("credited, not first: listed; others' and old first-only ones not", ([a["id"] for a in miss], total), (["50"], 1))
miss, have, total = tidal.releases_missing(collab[:1], "A1", [("Dogfight", "B Two, C Three, A One")], [], today="2026-12-18")
check("...and had when the library has it", (miss, have), ([], 1))

print("all passed" if not fails else f"{fails} failed")
sys.exit(1 if fails else 0)
