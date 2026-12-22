r"""Edit Info, the owner's (metaedit.py, infoproviders.py, app.py /api/edit/*, 2026-11-17),
with stand-ins only: no provider is ever asked anything, the owner's Tidal sign-in is stood in
before it can be reached, no key is read, and nothing is written anywhere. (Importing app.py
connects to the Plex server on this PC once, as every check that imports it does; nothing here
asks Plex for anything after that.) Run:

    python -I tests\check_editinfo.py            (or: python tests\run_all.py editinfo)

What's checked: the exact request Plex is sent for a plain field, a tag field and a lock;
that a value Plex has already is left alone; that an album's song list and a song's album
can't be edited here; the bad values that are refused; that a change Plex doesn't take is
reported rather than shown as done; pictures from a file and from a provider; each
provider's answers being read correctly and its picture addresses being the only ones
allowed; the whole-album preview lining songs up by disc and track number; and that every
/api/edit route is the owner's only and out of an API key's reach.
"""
import os
import sys

HERE = os.path.dirname(os.path.abspath(__file__))
sys.path[:0] = [HERE, os.path.dirname(HERE)]
import _isolate  # noqa: E402,F401  (a temp data folder, no real Plex: tests/_isolate.py; before app)
os.environ["PPE_PORT"] = str(_isolate.free_port())
import infoproviders              # noqa: E402
import metaedit                   # noqa: E402
from plex import Plex             # noqa: E402

fails = 0


def check(name, cond, extra=""):
    global fails
    fails += 0 if cond else 1
    print(f"{'PASS' if cond else 'FAIL'}  {name} {extra}")


def raises(fn, what=metaedit.EditError):
    try:
        fn()
    except what as e:
        return str(e)
    except Exception as e:                                  # noqa: BLE001
        return f"!! {type(e).__name__}: {e}"
    return None


# ---------------------------------------------------------------- what Plex is sent
class Req:
    """A Plex with no server behind it: every request it would make is just written down."""

    def __init__(self):
        self.sent = []

    def _req(self, method, path, params=None, timeout=120):
        self.sent.append((method, path, dict(params or {})))
        return {}


px = object.__new__(Plex)
px.url, px._token = "http://127.0.0.1:32400", "tok"
px.sent = []
px._req = Req._req.__get__(px)

px.edit_item(3, "album", 77, fields={"title": {"value": "Real Name", "locked": True},
                                     "year": {"value": None, "locked": False}},
             tags={"genre": {"add": ["Rock", "Indie"], "remove": ["Unknown"], "locked": True}})
method, path, q = px.sent[0]
check("one PUT to the library section", (method, path) == ("PUT", "/library/sections/3/all"), f"{method} {path}")
check("the item and its type", (q.get("id"), q.get("type"), q.get("includeExternalMedia")) == ("77", 9, 1), q)
check("a plain field is <field>.value", q.get("title.value") == "Real Name")
check("an edited field is locked", q.get("title.locked") == 1)
check("a cleared field sends an empty value", q.get("year.value") == "")
check("unlocking sends .locked=0", q.get("year.locked") == 0)
check("tags are added one index each", (q.get("genre[0].tag.tag"), q.get("genre[1].tag.tag")) == ("Rock", "Indie"), q)
check("tags are removed with [].tag.tag-", q.get("genre[].tag.tag-") == "Unknown")
check("a tag field's lock has no index", q.get("genre.locked") == 1 and "genre[0].locked" not in q)
check("nothing else is sent", set(q) == {"id", "type", "includeExternalMedia", "title.value", "title.locked",
                                         "year.value", "year.locked", "genre[0].tag.tag", "genre[1].tag.tag",
                                         "genre[].tag.tag-", "genre.locked"}, sorted(q))

# ---------------------------------------------------------------- saving, with a stand-in Plex
SONG = {"ratingKey": 11, "type": "track", "librarySectionID": 3, "title": "Hey Thre Delilah",
        "originalTitle": "", "grandparentTitle": "Plain White T's", "parentTitle": "Hey There Delilah",
        "index": 1, "parentIndex": 1, "year": 2006, "Genre": [{"tag": "Pop"}],
        "Field": [{"name": "title", "locked": True}]}
ALBUM = {"ratingKey": 10, "type": "album", "librarySectionID": 3, "title": "Hey There Delilah",
         "parentTitle": "Plain White T's", "year": 2006, "originallyAvailableAt": "",
         "thumb": "/library/metadata/10/thumb/1",
         "Genre": [{"tag": "Pop"}], "Field": [{"name": "thumb", "locked": True}]}
ARTIST = {"ratingKey": 910, "type": "artist", "librarySectionID": 3, "title": "Plain White T's",
          "summary": "", "thumb": None, "Genre": [], "Field": []}
KIDS = [{"ratingKey": 11, "type": "track", "title": "Hey Thre Delilah", "index": 1, "parentIndex": 1,
         "originalTitle": "", "parentTitle": "Hey There Delilah", "year": 2006, "Genre": [], "Field": []},
        {"ratingKey": 12, "type": "track", "title": "Hate (I Really Don't Like You)", "index": 2, "parentIndex": 1,
         "originalTitle": "", "parentTitle": "Hey There Delilah", "year": 2006, "Genre": [], "Field": []},
        {"ratingKey": 13, "type": "track", "title": "Our Time Now", "index": 9, "parentIndex": 1,
         "originalTitle": "", "parentTitle": "Hey There Delilah", "year": 2006, "Genre": [], "Field": []}]


class FakePlex:
    """Takes an edit the way Plex does - the plain fields and tags it is told about change -
    unless `stubborn` names a field it quietly keeps as it was (Plex does that with an album's
    artist)."""

    def __init__(self, items, stubborn=(), fail=()):
        self.items = {str(k): dict(v) for k, v in items.items()}
        self.kids = {}
        self.stubborn, self.sent, self.posters, self.rated = set(stubborn), [], [], []
        self.fail = list(fail)          # requests that fail, in turn: "edit", "rate", "poster" (once each)

    def _maybe_fail(self, what):
        if what in self.fail:
            self.fail.remove(what)
            from plex import PlexError
            raise PlexError(f"{what} -> HTTP 500", 500)

    def details(self, rk):
        if str(rk) not in self.items:
            from plex import PlexError
            raise PlexError("Plex has nothing with that id", 404)
        return dict(self.items[str(rk)]), [dict(k) for k in self.kids.get(str(rk), [])]

    def edit_item(self, section, kind, rk, fields=None, tags=None):
        self._maybe_fail("edit")
        self.sent.append((section, kind, str(rk), fields or {}, tags or {}))
        it = self.items[str(rk)]
        for name, f in (fields or {}).items():
            if "value" in f and name not in self.stubborn and name != "artist.id":
                # (Plex keeps an album's artist as its parent's title; a cleared value is no value)
                it[{"artist.title": "parentTitle"}.get(name, name)] = None if f["value"] in (None, "") else f["value"]
            if f.get("locked"):
                it["Field"] = [x for x in it.get("Field") or [] if x["name"] != name] + [{"name": name, "locked": True}]
            elif "locked" in f:
                it["Field"] = [x for x in it.get("Field") or [] if x["name"] != name]
        for name, t in (tags or {}).items():
            lst = metaedit.TAG_LIST[name]
            have = [g["tag"] for g in it.get(lst) or []]
            have = [h for h in have if h not in (t.get("remove") or [])] + list(t.get("add") or [])
            it[lst] = [{"tag": h} for h in have]
            if t.get("locked"):
                it["Field"] = [x for x in it.get("Field") or [] if x["name"] != name] + [{"name": name, "locked": True}]
            elif "locked" in t:
                it["Field"] = [x for x in it.get("Field") or [] if x["name"] != name]

    def rate(self, rk, rating):
        self._maybe_fail("rate")
        self.rated.append((str(rk), rating))
        self.items[str(rk)]["userRating"] = None if rating == -1 else float(rating)

    def upload_poster(self, rk, data, ctype, which="posters"):
        self._maybe_fail("poster")
        self.posters.append(("bytes", str(rk), len(data), ctype, which))
        self.items[str(rk)]["thumb" if which == "posters" else "art"] = f"/library/metadata/{rk}/{which}/99"

    def poster_from_url(self, rk, url, which="posters"):
        self._maybe_fail("poster")
        self.posters.append(("url", str(rk), url, which))
        self.items[str(rk)]["thumb" if which == "posters" else "art"] = f"/library/metadata/{rk}/{which}/98"


# ---- a song
fp = FakePlex({11: SONG})
res = metaedit.save(fp, 11, {"title": "Hey There Delilah", "artist": "Plain White T's", "track": 1,
                             "disc": 1, "year": 2006, "genres": ["Pop", "Pop Rock"]})
check("a song's typo is fixed", res["values"]["title"] == "Hey There Delilah")
check("the song's own artist goes in originalTitle", fp.sent[0][3].get("originalTitle", {}).get("value") == "Plain White T's")
check("only what changed is sent", sorted(fp.sent[0][3]) == ["originalTitle", "title"], fp.sent[0][3])
check("a genre is added, none removed", fp.sent[0][4]["genre"] == {"add": ["Pop Rock"], "remove": [], "locked": True})
check("the edited fields come back locked", res["locked"].get("title") and res["locked"].get("genres"), res["locked"])
check("nothing is reported as refused", res["notApplied"] == [], res["notApplied"])
check("the changes are listed for the owner", {c["key"] for c in res["changed"]} == {"title", "artist", "genres"},
      [c["key"] for c in res["changed"]])

fp2 = FakePlex({11: SONG})
res2 = metaedit.save(fp2, 11, {"title": SONG["title"], "year": 2006, "genres": ["Pop"]})
check("a form saved with nothing altered sends nothing", fp2.sent == [] and res2["changed"] == [])

check("a song's album can't be edited here", "album" in (raises(lambda: metaedit.save(FakePlex({11: SONG}), 11, {"album": "Other"})) or "").lower())
check("a year has to be a year", "between" in (raises(lambda: metaedit.clean("song", "year", 12)) or ""))
check("a year has to be a number", "number" in (raises(lambda: metaedit.clean("song", "year", "soon")) or ""))
check("a title that's too long is refused", "too long" in (raises(lambda: metaedit.clean("song", "title", "x" * 300)) or ""))
check("tags are trimmed, de-duplicated and kept in order",
      metaedit.clean("album", "genres", " Rock ,Indie,  rock ") == ["Rock", "Indie"])
check("tags can come as a list", metaedit.clean("album", "genres", ["Rock", "", "Indie"]) == ["Rock", "Indie"])
check("a field this kind hasn't got is refused", raises(lambda: metaedit.clean("song", "summary", "hi")) is not None)

# ---- a song with no year of its own follows the album's, and the editor says so in the box
# (every song on Meteora is like this: year null, parentYear 2003 - real-library check 2026-11-17)
NO_YEAR = {**SONG, "year": None, "parentYear": 2006}
cur_ny = metaedit.current(NO_YEAR, "song")
check("a song with no year of its own shows an empty box", cur_ny["values"]["year"] is None)
check("and the box is greyed with the album's year", cur_ny["hints"].get("year", "").startswith("2006"),
      cur_ny["hints"])
check("a song with its own year gets no hint", not metaedit.current(SONG, "song")["hints"].get("year"))
check("only songs get it", "year" not in (metaedit.current(ALBUM, "album")["hints"] or {}))
fp9 = FakePlex({11: NO_YEAR})
check("saving a form where the year was left alone sets no year",
      (metaedit.save(fp9, 11, {"year": None})["changed"], fp9.sent) == ([], []))

# ---- an album, with an artist Plex won't move
fp3 = FakePlex({10: ALBUM}, stubborn=("artist.title",))
res3 = metaedit.save(fp3, 10, {"title": "Hey There Delilah", "albumArtist": "Plain White Tees",
                               "released": "2006-05-02", "genres": ["Pop", "Rock"]})
check("the album's release date goes in", res3["values"]["released"] == "2006-05-02")
check("and it's sent as Plex's own date field",
      fp3.sent[0][3].get("originallyAvailableAt", {}).get("value") == "2006-05-02", fp3.sent[0][3])
check("an album artist Plex keeps is reported, not claimed",
      [x["key"] for x in res3["notApplied"]] == ["albumArtist"], res3["notApplied"])
check("what Plex still has is said too", res3["notApplied"][0]["got"] == "Plain White T's")
check("the album artist isn't locked (Plex reports no lock for it)",
      "locked" not in fp3.sent[0][3]["artist.title"], fp3.sent[0][3])
check("a genre both sides have isn't sent again", fp3.sent[0][4]["genre"]["add"] == ["Rock"])

# ---- pictures
fp4 = FakePlex({10: ALBUM})
import base64                                                # noqa: E402
png = base64.b64encode(b"\x89PNG\r\n\x1a\n" + b"0" * 40).decode()
res4 = metaedit.save(fp4, 10, {}, {"data": png, "type": "image/png"})
check("a picture from a file is uploaded", fp4.posters and fp4.posters[0][0] == "bytes", fp4.posters)
check("and the cover is locked after it", fp4.sent[0][3].get("thumb") == {"locked": True}, fp4.sent)
check("the cover shows as changed", [c["key"] for c in res4["changed"]] == ["cover"])
fp5 = FakePlex({910: ARTIST})
metaedit.save(fp5, 910, {}, {"url": "https://upload.wikimedia.org/x.jpg"})
check("a picture from a provider is fetched by Plex itself", fp5.posters[0][:2] == ("url", "910"), fp5.posters)
check("a picture that isn't a picture is refused",
      "JPEG" in (raises(lambda: metaedit.art_bytes({"data": png, "type": "image/svg+xml"})) or ""))
check("a picture that isn't base64 is refused", raises(lambda: metaedit.art_bytes({"data": "@@@", "type": "image/png"})) is not None)

# ---- Plex keeps a tag field in its own order, and won't lock every field it takes
# (both found by the real-library check on Linkin Park's Meteora, 2026-11-17)
class Reorders(FakePlex):
    """Plex as it really behaves: it gives a tag field back in its own order, and it takes a
    value for `drops` while quietly ignoring the lock (an album's year is one of those)."""
    def __init__(self, items, drops=()):
        super().__init__(items)
        self.drops = set(drops)

    def edit_item(self, section, kind, rk, fields=None, tags=None):
        fields = {n: ({k: v for k, v in f.items() if k != "locked"} if n in self.drops else f)
                  for n, f in (fields or {}).items()}
        super().edit_item(section, kind, rk, fields, tags)
        it = self.items[str(rk)]
        it["Genre"] = sorted(it.get("Genre") or [], key=lambda g: g["tag"])

fp8 = Reorders({10: ALBUM}, drops=("originallyAvailableAt",))
res8 = metaedit.save(fp8, 10, {"genres": ["Pop", "Nu Metal"], "released": "2006-05-02"})
check("a tag field Plex hands back in its own order isn't called refused",
      [x["key"] for x in res8["notApplied"]] == [], res8["notApplied"])
check("and the genres really are both there", sorted(res8["values"]["genres"]) == ["Nu Metal", "Pop"])
check("a lock Plex didn't keep is reported", [x["key"] for x in res8["notLocked"]] == ["released"], res8["notLocked"])
check("a lock that did stick isn't", "genres" not in [x["key"] for x in res8["notLocked"]])
check("no padlock is shown for it either", "released" not in res8["locked"], res8["locked"])
check("tags that differ only in order are no change at all",
      metaedit.plan("album", {"values": {"genres": ["Pop", "Rock"]}}, {"genres": ["rock", "POP"]})[2] == [])
check("same_tags ignores order and case", metaedit.same_tags(["Pop/Rock", "Nu Metal"], ["nu metal", "pop/rock"])
      and not metaedit.same_tags(["Pop"], ["Pop", "Rock"]))

# ---- an artist, and taking a lock off
fp6 = FakePlex({910: ARTIST})
res6 = metaedit.save(fp6, 910, {"title": "Plain White T's", "summary": "A band from Chicago.", "genres": ["Pop Rock"]})
check("an artist's biography goes in summary", fp6.sent[0][3].get("summary", {}).get("value") == "A band from Chicago.")
check("the biography is locked", res6["locked"].get("summary") is True, res6["locked"])
fp7 = FakePlex({11: SONG})
metaedit.save(fp7, 11, {}, None, ["title"])
check("Unlock hands the field back to Plex", fp7.sent[0][3] == {"title": {"locked": False}}, fp7.sent)
check("a lock Plex doesn't keep can't be taken off",
      raises(lambda: metaedit.save(FakePlex({10: ALBUM}), 10, {}, None, ["albumArtist"])) is not None)

# ---- only songs, albums and artists
check("a film can't be edited here", raises(lambda: metaedit.kind_of("movie")) is not None)
check("the editor's fields are offered for each kind", set(metaedit.spec()) == {"song", "album", "artist"}
      and {f["key"] for f in metaedit.spec()["album"]} == {
          "title", "titleSort", "albumArtist", "released", "studio", "rating", "summary", "genres", "styles",
          "moods", "collections", "labels", "cover", "background", "addedAt", "criticRating", "audienceRating"}
      and {f["key"] for f in metaedit.spec()["song"]} == {
          "title", "artist", "album", "albumArtist", "track", "disc", "year", "rating", "genres", "moods",
          "collections", "labels", "addedAt", "criticRating", "audienceRating"})
check("an album has no Year to edit: Plex keeps no lock on it",
      raises(lambda: metaedit.clean("album", "year", 2006)) is not None)

# ---- a release date is a whole date, never a year padded out to the 1st of January
check("a whole date is taken", metaedit.clean("album", "released", " 2003-03-24 ") == "2003-03-24")
check("a year on its own is refused, and says why",
      "1st of January" in (raises(lambda: metaedit.clean("album", "released", "2003")) or ""))
check("a date that isn't one is refused", "no such date" in (raises(lambda: metaedit.clean("album", "released", "2003-02-30")) or ""))
check("something that isn't a date at all is refused",
      "has to be a date" in (raises(lambda: metaedit.clean("album", "released", "March 2003")) or ""))
check("empty clears it", metaedit.clean("album", "released", "") is None)

# ---------------------------------------------------------------- every field Plex takes (2026-11-20)
# The fields are python-plexapi's TrackEditMixins and AlbumEditMixins (plexapi/mixins/__init__.py):
# each one must reach Plex under Plex's own name, through the real Plex.edit_item and Plex.rate,
# with its lock. Nothing below has a server behind it: every request is written down instead.
class Recorder(Plex):
    """The real Plex client's own request-building, with `items` in place of a server."""

    def __init__(self, items):                              # noqa: D107  (no connection made)
        self.url, self._token, self.items, self.sent = "http://127.0.0.1:32400", "tok", items, []

    def _req(self, method, path, params=None, timeout=120):
        self.sent.append((method, path, dict(params or {})))
        return {}

    def details(self, rk):
        return dict(self.items[str(rk)]), []


TRACK = {"ratingKey": 21, "type": "track", "librarySectionID": 3, "title": "Old", "originalTitle": "",
         "parentTitle": "Some Album", "grandparentTitle": "Some Artist", "parentRatingKey": 20,
         "grandparentRatingKey": 920, "index": 1, "parentIndex": 1, "year": None, "userRating": None,
         "addedAt": 1700000000, "Genre": [], "Mood": [{"tag": "Calm"}], "Field": []}
rp = Recorder({"21": TRACK})
metaedit.save(rp, 21, {"title": "New", "artist": "Guest", "track": 4, "disc": 2, "year": 1999, "rating": 7,
                       "genres": ["Rock"], "moods": ["Calm", "Angry"], "collections": ["Road Trip"],
                       "labels": ["Kids"], "addedAt": "2024-05-01", "criticRating": 8.5,
                       "audienceRating": "6,5"})
puts = [q for meth, path, q in rp.sent if (meth, path) == ("PUT", "/library/sections/3/all")]
check("a song's fields go in one edit request", len(puts) == 1, rp.sent)
q = puts[0] if puts else {}
check("as a track (type 10), with its id", (q.get("type"), q.get("id")) == (10, "21"), q)
for name, val in [("title", "New"), ("originalTitle", "Guest"), ("index", "4"), ("parentIndex", "2"),
                  ("year", "1999"), ("rating", "8.5"), ("audienceRating", "6.5")]:
    check(f"song: {name}.value is sent, and locked", q.get(f"{name}.value") == val and q.get(f"{name}.locked") == 1,
          (q.get(f"{name}.value"), q.get(f"{name}.locked")))
for tag, val in [("genre", "Rock"), ("mood", "Angry"), ("collection", "Road Trip"), ("label", "Kids")]:
    check(f"song: the {tag} tag is added, and locked", q.get(f"{tag}[0].tag.tag") == val and q.get(f"{tag}.locked") == 1,
          {k: v for k, v in q.items() if k.startswith(tag)})
check("song: a mood it already had isn't sent again", "mood[1].tag.tag" not in q)
import datetime                                             # noqa: E402
was = datetime.datetime.fromtimestamp(1700000000)
got = datetime.datetime.fromtimestamp(int(q.get("addedAt.value") or 0))
check("song: Date Added goes in as a timestamp on that day", got.date().isoformat() == "2024-05-01", got)
check("song: at the same time of day it had", got.time() == was.time(), (got.time(), was.time()))
check("song: Date Added is locked", q.get("addedAt.locked") == 1)
rate = [q2 for meth, path, q2 in rp.sent if path == "/:/rate"]
check("song: your rating goes the way the stars do everywhere (PUT /:/rate)",
      rate == [{"key": 21, "identifier": "com.plexapp.plugins.library", "rating": 7}], rate)
check("song: and it isn't sent as a field too", "userRating.value" not in q)
check("song: nothing else is sent", not [k for k in q if k.split(".")[0].split("[")[0] not in {
    "type", "id", "includeExternalMedia", "title", "originalTitle", "index", "parentIndex", "year", "rating",
    "audienceRating", "addedAt", "genre", "mood", "collection", "label"}], sorted(q))

ALB2 = {"ratingKey": 20, "type": "album", "librarySectionID": 3, "title": "Some Albm", "parentTitle": "Some Artist",
        "parentRatingKey": 920, "titleSort": "", "studio": "", "summary": "", "originallyAvailableAt": "",
        "userRating": 4.0, "addedAt": 1700000000, "Genre": [{"tag": "Pop"}], "Style": [], "Field": []}
rp = Recorder({"20": ALB2})
metaedit.save(rp, 20, {"title": "Some Album", "titleSort": "Album, Some", "released": "2001-02-03",
                       "studio": "Island", "summary": "A fine record.", "rating": None, "genres": ["Rock"],
                       "styles": ["Shoegaze"], "moods": ["Dreamy"], "collections": ["Best Of"], "labels": ["Owner"]})
q = [q2 for meth, path, q2 in rp.sent if path == "/library/sections/3/all"][0]
check("as an album (type 9), with its id", (q.get("type"), q.get("id")) == (9, "20"), q)
for name, val in [("title", "Some Album"), ("titleSort", "Album, Some"), ("originallyAvailableAt", "2001-02-03"),
                  ("studio", "Island"), ("summary", "A fine record.")]:
    check(f"album: {name}.value is sent, and locked", q.get(f"{name}.value") == val and q.get(f"{name}.locked") == 1,
          (q.get(f"{name}.value"), q.get(f"{name}.locked")))
for tag, val in [("genre", "Rock"), ("style", "Shoegaze"), ("mood", "Dreamy"), ("collection", "Best Of"),
                 ("label", "Owner")]:
    check(f"album: the {tag} tag is added, and locked", q.get(f"{tag}[0].tag.tag") == val and q.get(f"{tag}.locked") == 1)
check("album: the genre it no longer has is taken off", q.get("genre[].tag.tag-") == "Pop")
check("an album's new title goes with its artist's id, as python-plexapi sends it",
      q.get("artist.id.value") == "920" and "artist.id.locked" not in q, q.get("artist.id.value"))
check("album: clearing your rating sends -1",
      [q2.get("rating") for meth, path, q2 in rp.sent if path == "/:/rate"] == [-1])

# ---- an album renamed, and an album's artist changed (a fake that takes edits as Plex does)
ALB3 = {**ALB2, "Field": []}
fpa = FakePlex({20: ALB3})
ra = metaedit.save(fpa, 20, {"title": "Some Album"})
check("an album is renamed", ra["values"]["title"] == "Some Album" and not ra["notApplied"], ra)
check("and the rename is locked", ra["locked"].get("title") is True)
fpb = FakePlex({20: ALB3})
rb = metaedit.save(fpb, 20, {"albumArtist": "Other Artist"})
check("an album's artist is changed by artist.title", fpb.sent[0][3].get("artist.title") == {"value": "Other Artist"},
      fpb.sent[0][3])
check("and no artist id goes with it (that would hold it to the old one)", "artist.id" not in fpb.sent[0][3])
check("the album now says the new artist", rb["values"]["albumArtist"] == "Other Artist" and not rb["notApplied"])
fpc = FakePlex({20: ALB3})
metaedit.save(fpc, 20, {"title": "Renamed", "albumArtist": "Other Artist"})
check("renamed and moved at once: the artist's name, not the old id", "artist.id" not in fpc.sent[0][3]
      and fpc.sent[0][3]["artist.title"]["value"] == "Other Artist")

# ---- a song's album and album artist: shown, never written on the song
cur_t = metaedit.current(TRACK, "song")
check("a song shows its album and album artist", (cur_t["values"]["album"], cur_t["values"]["albumArtist"])
      == ("Some Album", "Some Artist"))
for key in ("album", "albumArtist"):
    fpt = FakePlex({21: TRACK})
    check(f"a song's {key} can't be written on the song",
          raises(lambda: metaedit.save(fpt, 21, {key: "Elsewhere"})) is not None and fpt.sent == [])

# ---- pictures: an album's cover and background, each where Plex keeps it
fpp = FakePlex({20: ALB3})
rpp = metaedit.save(fpp, 20, {}, None, (), None, {"cover": {"data": png, "type": "image/png"},
                                                  "background": {"url": "https://coverartarchive.org/release-group/x/front-500"}})
check("the cover goes to posters and the background to arts",
      [(p[0], p[-1]) for p in fpp.posters] == [("bytes", "posters"), ("url", "arts")], fpp.posters)
check("and both are locked", fpp.sent[0][3] == {"thumb": {"locked": True}, "art": {"locked": True}}, fpp.sent)
check("both show as changed", [c["key"] for c in rpp["changed"]] == ["cover", "background"])
fpq = FakePlex({20: ALB3})
check("a bad picture is refused before anything is sent",
      raises(lambda: metaedit.save(fpq, 20, {"title": "X"}, None, (), None,
                                   {"background": {"url": "https://evil.test/x.jpg"}})) is not None
      and fpq.sent == [] and fpq.posters == [])
check("a song has no picture of its own to change",
      raises(lambda: metaedit.save(FakePlex({21: TRACK}), 21, {}, {"data": png, "type": "image/png"})) is not None)

# ---- bad values: refused, and nothing sent
for kind, key, val, why in [("song", "rating", 11, "between"), ("song", "criticRating", 10.5, "between"),
                            ("album", "audienceRating", "lots", "number"), ("song", "addedAt", "", "empty"),
                            ("song", "addedAt", "2099-01-01", "future"), ("album", "addedAt", "2020", "whole date")]:
    check(f"{kind} {key} = {val!r} is refused", why in (raises(lambda: metaedit.clean(kind, key, val)) or ""),
          raises(lambda: metaedit.clean(kind, key, val)))
fpv = FakePlex({21: TRACK})
check("one bad value in a save sends nothing at all",
      raises(lambda: metaedit.save(fpv, 21, {"title": "Fine", "rating": 99})) is not None
      and fpv.sent == [] and fpv.rated == [])
fpu = FakePlex({20: {**ALB3, "Field": [{"name": "style", "locked": True}]}})
metaedit.save(fpu, 20, {}, None, ["styles"])
check("Unlock works on the new tag fields too", fpu.sent[0][4] == {"style": {"locked": False}}, fpu.sent)

# ---- a save that fails part-way leaves nothing half-done, and says so
ORIG = {**TRACK, "title": "Old", "Field": [{"name": "year", "locked": True}]}
fpf = FakePlex({21: ORIG}, fail=["rate"])
msg = raises(lambda: metaedit.save(fpf, 21, {"title": "New", "genres": ["Rock"], "rating": 8}))
after_f = fpf.items["21"]
check("a failed save says so", "put back" in (msg or "") and "nothing was changed" in (msg or ""), msg)
check("the title that had gone in is put back", after_f["title"] == "Old", after_f["title"])
check("so are the tags", after_f.get("Genre") == [], after_f.get("Genre"))
check("and the locks are as they were", sorted(x["name"] for x in after_f["Field"]) == ["year"], after_f["Field"])
check("the stars were never changed", after_f.get("userRating") is None and fpf.rated == [])
fpg = FakePlex({20: dict(ALB3)}, fail=["poster"])
msg = raises(lambda: metaedit.save(fpg, 20, {"studio": "Island", "rating": 9}, None, (), None,
                                   {"background": {"data": png, "type": "image/png"}}))
check("a picture that fails puts the details and stars back too",
      "put back" in (msg or "") and fpg.items["20"]["studio"] in ("", None) and fpg.items["20"]["userRating"] == 4.0,
      (msg, fpg.items["20"].get("studio"), fpg.items["20"].get("userRating")))
fph = FakePlex({21: dict(ORIG)}, fail=["edit"])
msg = raises(lambda: metaedit.save(fph, 21, {"title": "New"}), Exception)
check("when Plex refuses the edit itself, the error comes through and nothing changed",
      "500" in (msg or "") and fph.items["21"]["title"] == "Old", msg)


class FailsTwice(FakePlex):
    """The edit goes in, the stars fail, and putting the edit back fails as well."""
    calls = 0

    def edit_item(self, *a, **k):
        FailsTwice.calls += 1
        if FailsTwice.calls == 2:
            from plex import PlexError
            raise PlexError("undo -> HTTP 503", 503)
        return super().edit_item(*a, **k)


fpi = FailsTwice({21: dict(ORIG)}, fail=["rate"])
msg = raises(lambda: metaedit.save(fpi, 21, {"title": "New", "rating": 8}))
check("when putting it back fails too, it says so and says to look", "putting the rest back failed" in (msg or "")
      and "Open Edit Info again" in (msg or ""), msg)

# ---------------------------------------------------------------- the providers
check("only the providers' own picture addresses are allowed",
      all(infoproviders.IMAGE_URL.fullmatch(u) for u in [
          "https://coverartarchive.org/release-group/abc/front-500",
          "https://ia800207.us.archive.org/0/items/mbid-abc/mbid-abc-123_thumb500.jpg",
          "https://upload.wikimedia.org/wikipedia/commons/a/b/Band.jpg",
          "https://www.theaudiodb.com/images/media/album/thumb/x.jpg",
          "https://lastfm.freetls.fastly.net/i/u/300x300/x.png",
          "https://i.discogs.com/abc/rs:fit/x.jpeg"]))
check("anything else is not",
      not any(infoproviders.IMAGE_URL.fullmatch(u) for u in [
          "http://coverartarchive.org/x.jpg",               # (not https)
          "https://coverartarchive.org.evil.test/x.jpg",
          "https://127.0.0.1/x.jpg", "https://plex.tv/x.jpg",
          "https://upload.wikimedia.org.evil.test/x.jpg"]))
check("the user agent says who it is", infoproviders.AGENT == "StormAmp")
check("MusicBrainz is kept to one request a second", infoproviders.PACE["musicbrainz"].gap >= 1)

ASKED = []


def fake_get(pid, url, params=None, headers=None, name=None):
    ASKED.append((pid, url, dict(params or {}), dict(headers or {})))
    return FAKE[(pid, url.rsplit("/", 1)[-1] if pid != "wikipedia" else "api")]


FAKE = {
    ("musicbrainz", "artist"): {"artists": [
        {"id": "mb1", "name": "Plain White T's", "disambiguation": "US rock band", "type": "Group",
         "area": {"name": "United States"}, "tags": [{"name": "rock", "count": 5}, {"name": "pop punk", "count": 3}]}]},
    ("musicbrainz", "release-group"): {"release-groups": [
        {"id": "rg1", "title": "Every Second Counts", "first-release-date": "2006-09-12", "primary-type": "Album",
         "artist-credit": [{"name": "Plain White T's"}], "tags": [{"name": "pop rock", "count": 2}]}]},
    ("musicbrainz", "recording"): {"recordings": [
        {"id": "rec1", "title": "Hey There Delilah", "artist-credit": [{"name": "Plain White T's"}],
         "releases": [{"title": "Every Second Counts", "date": "2006-09-12",
                       "media": [{"position": 1, "track": [{"number": "3", "title": "Hey There Delilah"}]}]}],
         "tags": [{"name": "pop rock", "count": 1}]}]},
    ("musicbrainz", "release"): {"releases": [
        {"date": "2006-09-12", "media": [{"position": 1, "tracks": [
            {"number": "1", "title": "Our Time Now", "artist-credit": [{"name": "Plain White T's"}]},
            {"number": "2", "title": "Hate (I Really Don't Like You)"},
            {"number": "3", "title": "Hey There Delilah"}]}]},
        {"date": "2016-01-01", "media": [{"position": 1, "tracks": [{"number": "1", "title": "Wrong Edition"}]}]}]},
    ("wikipedia", "api"): None,                              # (set below: two calls, search then extracts)
    ("theaudiodb", "search.php"): {"artists": [
        {"idArtist": "1", "strArtist": "Plain White T's", "strBiographyEN": "<b>A band</b> from Chicago.",
         "strGenre": "Rock", "strStyle": "Pop Rock", "intFormedYear": "1997", "strCountry": "USA",
         "strArtistThumb": "https://www.theaudiodb.com/images/media/artist/thumb/a.jpg"}]},
    ("theaudiodb", "searchalbum.php"): {"album": [
        {"idAlbum": "2", "strAlbum": "Every Second Counts", "strArtist": "Plain White T's",
         "intYearReleased": "2006", "strGenre": "Rock", "strLabel": "Hollywood",
         "strAlbumThumb": "https://www.theaudiodb.com/images/media/album/thumb/b.jpg"}]},
    ("lastfm", "2.0/"): None,                                # (set below)
    ("discogs", "search"): {"results": [
        {"id": 9, "title": "Plain White T's - Every Second Counts", "year": "2006", "genre": ["Rock"],
         "style": ["Pop Rock"], "label": ["Hollywood"], "uri": "/release/9",
         "cover_image": "https://i.discogs.com/abc/x.jpeg"}]},
}

infoproviders._get = fake_get

mb = infoproviders.look_up("musicbrainz", "artist", {"artist": "Plain White Ts"})
check("MusicBrainz: an artist's name and tags", mb[0]["fields"]["title"] == "Plain White T's"
      and mb[0]["fields"]["genres"][:2] == ["rock", "pop punk"], mb and mb[0])
check("MusicBrainz: who it is, to tell two artists of a name apart", "US rock band" in mb[0]["note"])
check("MusicBrainz: the query is quoted", ASKED[-1][2]["query"] == 'artist:"Plain White Ts"', ASKED[-1][2])

mb = infoproviders.look_up("musicbrainz", "album", {"album": "Every Second Counts", "artist": "Plain White T's"})
check("MusicBrainz: an album's year and artist", (mb[0]["fields"]["year"], mb[0]["fields"]["albumArtist"]) == (2006, "Plain White T's"))
check("MusicBrainz: a whole release date becomes the album's Release Date",
      mb[0]["fields"].get("released") == "2006-09-12", mb[0]["fields"])
check("MusicBrainz: the cover comes from the Cover Art Archive",
      mb[0]["image"] == "https://coverartarchive.org/release-group/rg1/front-500")

mb = infoproviders.look_up("musicbrainz", "song", {"title": "Hey There Delilah", "artist": "Plain White T's"})
check("MusicBrainz: a song's track and disc number", (mb[0]["fields"]["track"], mb[0]["fields"]["disc"]) == (3, 1), mb[0]["fields"])

tl = infoproviders.tracklist("musicbrainz", "rg1", expect=3)
check("MusicBrainz: a running order, the edition with as many songs as this album",
      [t["title"] for t in tl] == ["Our Time Now", "Hate (I Really Don't Like You)", "Hey There Delilah"], tl)

adb = infoproviders.look_up("theaudiodb", "artist", {"artist": "Plain White T's"}, "KEY")
check("TheAudioDB: a biography with its HTML taken out", adb[0]["fields"]["summary"] == "A band from Chicago.")
check("TheAudioDB: genre and style together", adb[0]["fields"]["genres"] == ["Rock", "Pop Rock"])
check("TheAudioDB: the artist's picture", adb[0]["image"].endswith("/artist/thumb/a.jpg"))
check("TheAudioDB: the key goes in the address, nowhere else", "KEY" in ASKED[-1][1] and not ASKED[-1][3])

adb = infoproviders.look_up("theaudiodb", "album", {"album": "Every Second Counts", "artist": "Plain White T's"}, "KEY")
check("TheAudioDB: an album's year", adb[0]["fields"]["year"] == 2006)

dc = infoproviders.look_up("discogs", "album", {"album": "Every Second Counts", "artist": "Plain White T's"}, "TOK")
check("Discogs: genres and styles together", dc[0]["fields"]["genres"] == ["Rock", "Pop Rock"])
check("Discogs: the album's own title, without the artist in front", dc[0]["fields"]["title"] == "Every Second Counts")
check("Discogs: the token is a header, not part of the address",
      ASKED[-1][3].get("Authorization") == "Discogs token=TOK" and "TOK" not in ASKED[-1][1])

check("a provider that isn't there", raises(lambda: infoproviders.look_up("nosuch", "album", {"title": "x"}),
                                           infoproviders.LookupError_) is not None)
check("Wikipedia has nothing to say about albums",
      raises(lambda: infoproviders.look_up("wikipedia", "album", {"title": "x"}), infoproviders.LookupError_) is not None)
check("a provider that needs a key says so",
      "Settings" in (raises(lambda: infoproviders.look_up("lastfm", "artist", {"artist": "x"}), infoproviders.LookupError_) or ""))
check("nothing to look up", raises(lambda: infoproviders.look_up("musicbrainz", "artist", {}), infoproviders.LookupError_) is not None)

# Wikipedia asks twice: a search, then the articles' opening words
WIKI = [{"query": {"search": [{"title": "Plain White T's"}]}},
        {"query": {"pages": {"1": {"pageid": 1, "title": "Plain White T's",
                                   "extract": "Plain White T's are an American rock band. They formed in 1997.",
                                   "original": {"source": "https://upload.wikimedia.org/wikipedia/commons/a/b/Band.jpg"}}}}}]
infoproviders._get = lambda *a, **k: WIKI.pop(0)
wk = infoproviders.look_up("wikipedia", "artist", {"artist": "Plain White T's"})
check("Wikipedia: the article's opening words as a biography", wk[0]["fields"]["summary"].startswith("Plain White T's are"))
check("Wikipedia: the article's picture", wk[0]["image"].startswith("https://upload.wikimedia.org/"))

LFM = [{"results": {"artistmatches": {"artist": [{"name": "Plain White T's", "listeners": "900000",
                                                  "url": "https://www.last.fm/music/x"}]}}},
       {"artist": {"name": "Plain White T's", "bio": {"content": "A band. <a href=\"x\">Read more on Last.fm</a>"},
                   "tags": {"tag": [{"name": "pop punk"}, {"name": "rock"}]},
                   "image": [{"#text": "https://lastfm.freetls.fastly.net/i/u/300x300/x.png"}]}}]
infoproviders._get = lambda *a, **k: LFM.pop(0)
lf = infoproviders.look_up("lastfm", "artist", {"artist": "Plain White T's"}, "K")
check("Last.fm: tags as genres", lf[0]["fields"]["genres"] == ["pop punk", "rock"])
check("Last.fm: the biography without its “Read more” tail", lf[0]["fields"]["summary"] == "A band.")

# ---------------------------------------------------------------- the app's own side
import app                        # noqa: E402

# Stood in before anything can reach them (2026-11-17: another check was found using the owner's live
# Tidal sign-in). Since 2026-11-20 app.py starts here on a temp data folder with no Plex (tests/_isolate.py),
# so these are a second line. Nothing below needs any of them.
app.SERVICES["tidal"].signed_in = lambda: False
# (saving reads the library again in the background: there's no Plex here to read it from)
app._load_library = lambda force=False: None
app.provider_tidal = lambda: None
app.provider_key = lambda pid: None

routes = [r for r in app.API_ROUTES if "edit" in str(r[1])]
check("there are Edit Info routes", len(routes) >= 5, len(routes))
check("every one of them is the owner's only", all(len(r) > 3 and r[3] is True for r in routes), routes)
paths = {str(r[1]) for r in routes}
check("no API key can reach any of them",
      not any("edit" in p for scope in app.API_KEY_PATHS.values() for _, p in scope))

app._lib["browse"] = None
app._lib["lib"] = None
check("a picture address that isn't a provider's is refused",
      raises(lambda: app.provider_image("https://evil.test/x.jpg"), app.ApiError) is not None)
check("the look-up words come from what Plex has",
      app.edit_query({"values": {"title": "Hey There Delilah", "artist": "Plain White T's", "album": "Every Second Counts"},
                      "artist": "Plain White T's"}, "song")
      == {"title": "Hey There Delilah", "artist": "Plain White T's", "album": "Every Second Counts"})
check("and the owner can type different ones",
      app.edit_query({"values": {"title": "x"}, "artist": ""}, "song", {"title": "  Hey  There  Delilah "})["title"]
      == "Hey There Delilah")

# the whole-album preview: lined up by disc and track number, against the fake above
app.owner_plex = lambda: ALBUM_PX
ALBUM_PX = FakePlex({10: ALBUM})
ALBUM_PX.kids["10"] = KIDS
infoproviders._get = fake_get
pv = app.edit_bulk_preview(10, "musicbrainz", "rg1",
                           {"title": "Every Second Counts", "albumArtist": "Plain White T's",
                            "released": "2006-09-12", "year": 2006, "genres": ["Pop Rock"]},
                           art_url="https://coverartarchive.org/release-group/rg1/front-500")
rows = {(it["ratingKey"], it["changes"][0]["key"]): it["changes"][0]["to"] for it in pv["items"]}
check("the preview renames the album", rows.get(("10", "title")) == "Every Second Counts", rows)
check("it sets the album's release date, not a year", rows.get(("10", "released")) == "2006-09-12"
      and ("10", "year") not in rows, rows)
check("the preview fixes the song whose title is wrong", rows.get(("11", "title")) == "Our Time Now", rows)
check("it leaves the song that already matches alone", ("12", "title") not in rows, rows)
check("a song whose number has no match in the running order is left alone", ("13", "title") not in rows, rows)
check("and it says so", any("line up" in n for n in pv["notes"]), pv["notes"])
check("the cover is offered too", any(it.get("art") for it in pv["items"]))
check("nothing is written by a preview", ALBUM_PX.sent == [] and ALBUM_PX.posters == [])
check("every row carries what to save", all("want" in it or it.get("art") for it in pv["items"]))
# applying: rows about the same thing go to Plex in one write
APPLY_PX = FakePlex({10: dict(ALBUM), 11: dict(SONG)})
app.owner_plex = lambda: APPLY_PX
out = app.edit_apply([{"ratingKey": "10", "want": {"title": "Every Second Counts"}},
                      {"ratingKey": "10", "want": {"released": "2006-05-02"}},
                      {"ratingKey": "11", "want": {"title": "Our Time Now"}},
                      {"ratingKey": "nope", "want": {"title": "x"}}])
check("each thing is written to Plex once, however many of its fields changed",
      [(x[2], sorted(x[3])) for x in APPLY_PX.sent] == [("10", ["originallyAvailableAt", "title"]), ("11", ["title"])],
      APPLY_PX.sent)
check("both are reported as saved", len(out["saved"]) == 2)
check("a row with a bad id is reported, and doesn't stop the rest", [f["ratingKey"] for f in out["failed"]] == ["nope"])
app.owner_plex = lambda: ALBUM_PX

check("the preview doesn't propose a genre change that is only a reordering",
      app._change("album", "genres", ["Pop/Rock", "Nu Metal"], ["nu metal", "pop/rock"]) is None)

check("a song isn't a whole album", raises(lambda: app.edit_bulk_preview(11, "musicbrainz", "x", {}), app.ApiError) is not None)

# a provider that knows only the year has nothing to put in Release Date (never 1 January)
check("a year-only release date isn't padded out", infoproviders._full_date("2006") is None
      and infoproviders._full_date("2006-09") is None and infoproviders._full_date("2006-09-12") == "2006-09-12")

# the song editor opens with its album, for Edit This Album (the album's own details may be wrong too)
app.owner_plex = lambda: FakePlex({21: TRACK})
st_t = app.edit_item_state(21)
check("a song's editor knows its album, to open the album's editor",
      st_t["album"] == {"ratingKey": "20", "title": "Some Album", "artist": "Some Artist", "artistKey": "920"}, st_t["album"])
check("every field has a group to be drawn in", all(f.get("group") for f in st_t["fields"]))
app.owner_plex = lambda: FakePlex({20: ALB3})
check("an album's editor has no album of its own", app.edit_item_state(20)["album"] is None)

print(f"\n{'all good' if not fails else f'{fails} failed'}")
sys.exit(1 if fails else 0)
