"""Checks audiobooks.py (Books: each person's own Audiobookshelf) against tests/fake_abs.py.

  python tests/check_books.py
"""
import json
import os
import sys
import tempfile
import time

HERE = os.path.dirname(os.path.abspath(__file__))
sys.path.insert(0, os.path.dirname(HERE))
sys.path.insert(0, HERE)
import audiobooks  # noqa: E402
import fake_abs    # noqa: E402

tmp = tempfile.mkdtemp(prefix="books-check-")
srv = fake_abs.start(0, os.path.join(tmp, "audio"), access_ttl=2)   # (a free port, audit 2026-11-20)
PORT = srv.server_address[1]
st = srv.state
URLV = {"url": f"http://127.0.0.1:{PORT}"}
path = os.path.join(tmp, "books.json")
B = audiobooks.Books(path, lambda: URLV["url"])
B1, B2 = "3f9c2a1e-0b7d-4c55-9a10-aa01b2c3d4e5", "li_short02"


def raises(f, status):
    try:
        f()
    except audiobooks.BooksError as e:
        assert e.status == status, (e.status, str(e))
        return str(e)
    raise AssertionError("didn't raise")


# ---- signing in: each person their own
assert B.status("owner") == {"url": URLV["url"], "on": False, "user": ""}
raises(lambda: B.home("owner"), 401)
print("  wrong password:", raises(lambda: B.signin("owner", "alice", "nope"), 400))
assert B.signin("owner", "alice", fake_abs.PEOPLE["alice"])["on"]
assert B.signin("plex:2", "bob", fake_abs.PEOPLE["bob"])["user"] == "bob"
raises(lambda: B.home("plex:3"), 401)                        # (someone who hasn't signed in)
saved = open(path, encoding="utf-8").read()
assert "test-pass" not in saved and not any(t in saved for t in list(st.access) + list(st.refresh)), "kept in the clear"
assert set(json.loads(saved)) == {"owner", "plex:2"}
print("signin ok")

# ---- My books: picked from the shared library, kept in StormAmp's prefs (auth.Prefs)
from auth import Prefs  # noqa: E402
pf = Prefs(os.path.join(tmp, "prefs.json"))
assert pf.shelf("owner") == []
pf.shelf_set("owner", B1, True); pf.shelf_set("owner", B2, True); pf.shelf_set("owner", B1, True)
assert pf.shelf("owner") == [B1, B2], pf.shelf("owner")                 # (picked again: first, once)
pf.shelf_set("owner", "gone_book_1", True)
assert pf.shelf("plex:2") == [] and Prefs(os.path.join(tmp, "prefs.json")).shelf("owner")[0] == "gone_book_1"
for bad in (("../x", True), (B1, "yes"), (None, True)):
    try:
        pf.shelf_set("owner", *bad)
        raise AssertionError("took " + repr(bad))
    except ValueError:
        pass
sh = B.shelf("owner", pf.shelf("owner") + ["bad id!"])
assert [b["id"] for b in sh["books"]] == [B1, B2] and sh["gone"] == ["gone_book_1"], sh
assert all(k in sh["books"][0] for k in ("title", "author", "progress", "finished")), sh["books"][0]
pf.shelf_set("owner", B2, False)
assert pf.shelf("owner") == ["gone_book_1", B1]
sr = B.library("owner", fake_abs.LIB, view="series")["series"]
assert sr[0]["books"] == [B1, "li_back03"], sr          # (a whole series' books, in order: the series' star)
pf.shelf_set_many("owner", sr[0]["books"], True)
assert pf.shelf("owner")[:2] == [B1, "li_back03"] or pf.shelf("owner")[0] == "li_back03", pf.shelf("owner")
pf.shelf_set_many("owner", sr[0]["books"], False)
assert B1 not in pf.shelf("owner") and "li_back03" not in pf.shelf("owner")
print("my books ok")

# ---- their books
h = B.home("owner")
assert [lb["name"] for lb in h["libraries"]] == ["Audiobooks"] and h["going"] == [], h   # (podcasts: not yet)
lib = B.library("owner", h["libraries"][0]["id"])
assert [b["title"] for b in lib["books"]] == ["Short Stories", "The Long Road", "The Road Back"], lib
L = h["libraries"][0]["id"]
# search: by title, and by author, narrator and series (Audiobookshelf finds those as such)
f = B.search("owner", L, "long")
assert [b["title"] for b in f["books"]] == ["The Long Road"] and not f["authors"] and not f["series"], f
f = B.search("owner", L, "writer")
assert f["books"] == [] and [(a["name"], [b["title"] for b in a["books"]]) for a in f["authors"]] == [("A. Writer", ["The Long Road", "The Road Back"])], f
f = B.search("owner", L, "voice")
assert [(a["name"], [b["title"] for b in a["books"]]) for a in f["narrators"]] == [("Q. Voice", ["The Road Back"])], f
f = B.search("owner", L, "saga")
assert [(s["name"], s["count"], s["cover"]) for s in f["series"]] == [("Road Saga", 2, B1)], f
# series: the library's, and one's books in order with their place in it
sl = B.library("owner", L, view="series")
assert [(s["id"], s["name"], s["count"], s["done"]) for s in sl["series"]] == [("ser-road", "Road Saga", 2, 0)], sl
se = B.series("owner", L, "ser-road")
assert se["name"] == "Road Saga" and [(b["title"], b["seq"]) for b in se["books"]] == [("The Long Road", "1"), ("The Road Back", "2")], se
raises(lambda: B.series("owner", L, "../x"), 400)
# All Libraries: every book library as one (here a second with one of Road Saga's books in it)
fake_abs.SECOND.add("li_back03")
B._libs.clear()
assert [lb["name"] for lb in B.home("owner")["libraries"]] == ["Audiobooks", "More Books"]
assert [b["title"] for b in B.library("owner", L)["books"]] == ["Short Stories", "The Long Road"]
al = B.library("owner", "all")
assert al["total"] == 3 and [b["title"] for b in al["books"]] == ["Short Stories", "The Long Road", "The Road Back"], al
assert [b["title"] for b in B.library("owner", "all", sort="author")["books"]] == ["The Long Road", "The Road Back", "Short Stories"]
sa = B.library("owner", "all", view="series")["series"]
assert [(x["name"], x["count"]) for x in sa] == [("Road Saga", 2)], sa
assert [b["title"] for b in B.series("owner", "all", "ser-road")["books"]] == ["The Long Road", "The Road Back"]
f = B.search("owner", "all", "road")
assert [b["title"] for b in f["books"]] == ["The Long Road", "The Road Back"] and [(x["name"], x["count"]) for x in f["series"]] == [("Road Saga", 2)], f
f = B.search("owner", "all", "writer")
assert [(a["name"], [b["title"] for b in a["books"]]) for a in f["authors"]] == [("A. Writer", ["The Long Road", "The Road Back"])], f
fake_abs.SECOND.clear()
B._libs.clear()
print("all libraries ok")
it = B.item("owner", B1)
assert [t["ratingKey"] for t in it["tracks"]] == [f"abs-1001-{B1}", f"abs-1002-{B1}"], it["tracks"]
assert [t["start"] for t in it["tracks"]] == [0, 60] and it["tracks"][1]["duration"] == 60000
assert it["tracks"][0]["albumKey"] == f"abs-{B1}" and it["tracks"][0]["title"] == "Track 1" and it["duration"] == 120
assert [c["title"] for c in it["chapters"]] == ["Opening", "The Middle", "The End"]
assert B.item("owner", B2)["tracks"][0]["title"] == "Short Stories"     # (one file: the book's title)
# (its series' name on each of its tracks, for the visualiser's themes; none in one: no series field)
assert [t.get("series") for t in it["tracks"]] == ["Road Saga", "Road Saga"], it["tracks"]
assert "series" not in B.item("owner", B2)["tracks"][0]
raises(lambda: B.item("owner", "../x"), 400)
for rk in (f"abs-1001-{B1}", f"abs-1002-{B1}"):
    assert audiobooks.RK.fullmatch(rk)
print("books ok")

# ---- the file, Range and all, as the one listening
with B.open_file("plex:2", B1, "1002", "bytes=100-199") as r:
    assert r.status == 206 and len(r.read()) == 100 and r.headers["Content-Range"].startswith("bytes 100-199/")
assert st.files[-1] == ("bob", B1, "1002", "bytes=100-199")
data, ctype = B.cover("owner", B1, 240)
assert data.startswith(b"\x89PNG")
print("file ok")

# ---- can they see this book now (has_file, 2026-11-20: read-along text is only for a book they can)
ino1 = B.item("owner", B1)["tracks"][0]["ratingKey"].split("-")[1]
assert B.has_file("owner", B1) and B.has_file("owner", B1, ino1) and not B.has_file("owner", B1, "999999")
print("  not a book:", raises(lambda: B.has_file("owner", "li_nothere9"), 404))
print("  not signed in:", raises(lambda: B.has_file("plex:9", B1), 401))
assert ("owner", B1) in B._can
# (signed in again: what was kept as the account before is gone - what they could see, their lists)
B._all[("owner", "books")] = (time.time(), [])
B.signin("owner", "alice", fake_abs.PEOPLE["alice"])
assert ("owner", B1) not in B._can and ("owner", "books") not in B._all and ("plex:2", B1) not in B._can
# with Audiobookshelf out of reach, what it last said stands (a book it never said yes to: still no)
assert B.has_file("owner", B1, ino1)
real_item, audiobooks.CAN_SECS = B.item, -1
def gone(uid, iid):
    raise audiobooks.BooksError("Couldn't reach Audiobookshelf", 502)
B.item = gone
assert B.has_file("owner", B1, ino1)
raises(lambda: B.has_file("owner", B2), 502)
def refused(uid, iid):
    raise audiobooks.BooksError("Refused", 403)
B.item = refused
raises(lambda: B.has_file("owner", B1, ino1), 403)            # (it says no now: no, whatever it said before)
B.item, audiobooks.CAN_SECS = real_item, 300
print("has_file ok")

# ---- an old sign-in being renewed can't undo a new one (2026-11-20)
real_http = B._http
def slow(url, method, path, *a, **k):
    r = real_http(url, method, path, *a, **k)
    if path == "/auth/refresh":                               # (while that was away: signed in as someone else)
        B._http = real_http
        B.signin("owner", "bob", fake_abs.PEOPLE["bob"])
    return r
B._http = slow
B._renew("owner", B._tokens("owner")[1]["access"])
B._http = real_http
assert B.status("owner")["user"] == "bob" and B.req("owner", "GET", "/api/me")["username"] == "bob"
def ended(url, method, path, *a, **k):
    if path == "/auth/refresh":
        B._http = real_http
        B.signin("owner", "alice", fake_abs.PEOPLE["alice"])
        raise audiobooks.BooksError("Refused (HTTP 401)", 401)
    return real_http(url, method, path, *a, **k)
B._http = ended
B._renew("owner", B._tokens("owner")[1]["access"])            # (the old one had ended: the new one isn't wiped)
B._http = real_http
assert B.status("owner")["on"] and B.req("owner", "GET", "/api/me")["username"] == "alice"
print("renew against a new sign-in ok")

# ---- where they're up to: from the players' Now Playing reports
n0 = len(st.patches)
B.report("owner", f"abs-1002-{B1}", "playing", 1500, 60000); B.wait_idle()
assert len(st.patches) == n0, "a file's first seconds count"           # (a resume reports 0 before it seeks)
B.report("owner", f"abs-1002-{B1}", "playing", 20000, 60000); B.wait_idle()
user, item, body = st.patches[-1]
assert (user, item) == ("alice", B1) and abs(body["currentTime"] - 80) < 0.01 and not body["isFinished"], st.patches[-1]
assert abs(body["progress"] - 80 / 120) < 0.001 and body["duration"] == 120
B.report("owner", f"abs-1002-{B1}", "playing", 25000, 60000); B.wait_idle()
assert len(st.patches) == n0 + 1, "sent again within the 8 s"
B.report("owner", f"abs-1002-{B1}", "paused", 26000, 60000); B.wait_idle()
assert abs(st.patches[-1][2]["currentTime"] - 86) < 0.01, "a pause goes at once"
assert st.progress["bob"] == {}, "bob's isn't touched by alice's"
h = B.home("owner")
assert [(b["title"], round(b["at"])) for b in h["going"]] == [("The Long Road", 86)], h["going"]
assert B.home("plex:2")["going"] == []
B.report("plex:2", f"abs-2001-{B2}", "stopped", 45000, 90000); B.wait_idle()
assert st.patches[-1][:2] == ("bob", B2) and st.patches[-1][2]["currentTime"] == 45
B.report("owner", f"abs-1002-{B1}", "stopped", 60000, 60000); B.wait_idle()
assert st.patches[-1][2]["isFinished"] is True and st.patches[-1][2]["currentTime"] == 120, "the end: finished"
assert B.report("owner", "abs-x", "playing", 9000, 1) is False
assert B.item("owner", B1)["finished"] is True
print("progress ok")

# ---- places kept on a device with no connection, sent later ("when": then): only if newer
ms = lambda: int(time.time() * 1000)
n0 = len(st.patches)
B.report("owner", f"abs-2001-{B2}", "stopped", 30000, 90000, ms() - 60000); B.wait_idle()
assert len(st.patches) == n0 + 1 and st.patches[-1][2]["currentTime"] == 30, "nothing there yet: it goes in"
time.sleep(0.05)
B.report("owner", f"abs-2001-{B2}", "paused", 40000, 90000); B.wait_idle()       # (another device, since)
before = ms()
time.sleep(0.05)
B.report("owner", f"abs-2001-{B2}", "stopped", 50000, 90000, before - 30000); B.wait_idle()
assert len(st.patches) == n0 + 2 and st.patches[-1][2]["currentTime"] == 40, "an older one: left"
B.report("owner", f"abs-2001-{B2}", "stopped", 55000, 90000, ms()); B.wait_idle()
assert st.patches[-1][2]["currentTime"] == 55, "a newer one: in"
B.report("owner", f"abs-2001-{B2}", "playing", 56000, 90000, ms()); B.wait_idle()
assert st.patches[-1][2]["currentTime"] == 56, "a kept one isn't held back by the 8 s"
cfi = "epubcfi(/6/4!/4/2/1:0)"
B.ebook_place("owner", B2, cfi, 0.25)
r = B.ebook_place("owner", B2, "epubcfi(/6/2!/4/2/1:0)", 0.1, ms() - 60000)
assert r.get("skipped") and st.patches[-1][2].get("ebookLocation") == cfi, r
r = B.ebook_place("owner", B2, "epubcfi(/6/8!/4/2/1:0)", 0.5, ms())
assert not r.get("skipped") and st.patches[-1][2]["ebookProgress"] == 0.5
# Audiobookshelf away: a kept one says so (the device keeps it to send again), not lost quietly
real_http = B._http


def away(*a, **k):
    raise audiobooks.BooksError("Couldn't reach Audiobookshelf (test)", 502)


B._http = away
n1 = len(st.patches)
raises(lambda: B.report("owner", f"abs-2001-{B2}", "stopped", 70000, 90000, ms()), 502)
raises(lambda: B.ebook_place("owner", B2, cfi, 0.6, ms()), 502)
assert B.report("owner", f"abs-2001-{B2}", "playing", 71000, 90000) is True   # (a live one: queued, as before)
B.wait_idle()
B._http = real_http
assert len(st.patches) == n1
B.report("owner", f"abs-2001-{B2}", "stopped", 70000, 90000, ms())        # (back: it goes)
assert st.patches[-1][2]["currentTime"] == 70
print("kept places ok")

# ---- the books either side in its series (next / back past a book's ends)
B3 = "li_back03"
assert B.near("owner", B1) == {"prev": None, "next": {"id": B3, "title": "The Road Back"}, "series": "Road Saga"}, B.near("owner", B1)
assert B.near("owner", B3)["prev"] == {"id": B1, "title": "The Long Road"} and B.near("owner", B3)["next"] is None
assert B.near("owner", B2) == {"prev": None, "next": None, "series": ""}          # (not in a series)
raises(lambda: B.near("owner", "no-such"), 404)
print("near ok")

# ---- marking finished, and not
B.report("owner", f"abs-3001-{B3}", "paused", 12000, 30000); B.wait_idle()
assert B.finish("owner", B3, True) == {"id": B3, "finished": True, "at": 12}
assert st.patches[-1][2] == {"currentTime": 12, "duration": 30, "isFinished": True, "progress": 1}, st.patches[-1]
assert B.item("owner", B3)["finished"] is True and B.item("owner", B3)["at"] == 12, "where they're up to stays"
B.report("owner", f"abs-3001-{B3}", "paused", 15000, 30000); B.wait_idle()
assert st.patches[-1][2]["isFinished"] is True, "listening on after marking it unmarked it"
B.report("owner", f"abs-3001-{B3}", "paused", 18000, 30000); B.wait_idle()
assert st.patches[-1][2]["isFinished"] is True
B.finish("owner", B3, False)
assert st.patches[-1][2]["isFinished"] is False and st.patches[-1][2]["currentTime"] == 18
assert B.item("owner", B3)["finished"] is False
B.report("owner", f"abs-3001-{B3}", "paused", 19000, 30000); B.wait_idle()
assert st.patches[-1][2]["isFinished"] is False, "unmarked: a report marked it again"
# finished at the end, then started again: unmarked once it's played from the start
B.report("owner", f"abs-1002-{B1}", "stopped", 60000, 60000); B.wait_idle()
assert st.patches[-1][2]["isFinished"] is True
B.report("owner", f"abs-1002-{B1}", "paused", 59000, 60000); B.wait_idle()
assert st.patches[-1][2]["isFinished"] is True, "a report after the end unmarked it"
B.report("owner", f"abs-1001-{B1}", "paused", 5000, 60000); B.wait_idle()
assert st.patches[-1][2]["isFinished"] is False, "playing it again kept it finished"
assert B.finish("plex:2", B3, True)["at"] == 0 and st.progress["alice"][B3]["isFinished"] is False, "bob's mark touched alice's"
raises(lambda: B.finish("owner", "bad id!", True), 400)
print("finish ok")

# ---- audit 2026-12-11 L5: the "marked finished" hold lapses when set before it was started, and goes with a sign-in
B.report("plex:2", f"abs-3001-{B3}", "paused", 15000, 30000); B.wait_idle()       # (bob marked it finished at 0, above)
assert st.patches[-1][:2] == ("bob", B3) and st.patches[-1][2]["isFinished"] is False, \
    "marked finished before it was started: listening to it kept it finished"
B.report("owner", f"abs-3001-{B3}", "paused", 12000, 30000); B.wait_idle()
B.finish("owner", B3, True)
B.signin("owner", "bob", fake_abs.PEOPLE["bob"])                                 # (another account, same StormAmp person)
B.report("owner", f"abs-3001-{B3}", "paused", 14000, 30000); B.wait_idle()
assert st.patches[-1][:2] == ("bob", B3) and st.patches[-1][2]["isFinished"] is False, \
    "the hold from the account before sent another account's place as finished"
B.signin("owner", "alice", fake_abs.PEOPLE["alice"])
B.finish("owner", B3, False)
print("finish hold ok")

# ---- audit 2026-12-11 L6: one book they can no longer see leaves the rest of My Books showing
real_req = B.req


def hidden(uid, method, path, *a, **k):
    if path == "/api/items/li_hidden01":
        raise audiobooks.BooksError("Refused (HTTP 403)", 403)
    if path.startswith("/api/items/") and ALL_DOWN:
        raise audiobooks.BooksError("Couldn't reach Audiobookshelf (test)", 502)
    return real_req(uid, method, path, *a, **k)


ALL_DOWN = False
B.req = hidden
try:
    sh = B.shelf("owner", [B1, "li_hidden01", B2])
    assert [b["id"] for b in sh["books"]] == [B1, B2] and sh["gone"] == [], sh
    ALL_DOWN = True                                                              # (Audiobookshelf itself in trouble: said)
    raises(lambda: B.shelf("owner", [B1, B2]), 502)
finally:
    B.req = real_req
print("my books with one hidden ok")

# ---- refreshing a library: Audiobookshelf admins only; done when its scan task is
assert B.home("owner")["admin"] is True and B.home("plex:2")["admin"] is False
print("  not an admin:", raises(lambda: B.scan("plex:2", L), 403))
assert st.scans == [] and B.scanning("plex:2", L) is False
assert B.scans("owner") == []
st.unscanned = {"li_back03"}                                 # (a book put in its folder, not found yet)
assert B.library("owner", L)["total"] == 2
assert B.scan("owner", L) == {"scanning": True} and B.scanning("owner", L) is True
assert B.scanning("plex:2", L) is True                       # (anyone can see it's going)
B.scan("owner", L)
assert len(st.scans) == 1, "a second scan started while one was going"
sc = B.scans("owner")
assert [(x["lib"], x["name"], x["by"], x["going"], x["added"]) for x in sc] == [(L, "Audiobooks", "owner", True, None)], sc
time.sleep(fake_abs.SCAN_SECS + 0.3)
assert B.scanning("owner", L) is False
sc = B.scans("plex:3")                                       # (not signed in there: asked as someone who is)
assert [(x["by"], x["going"], x["added"]) for x in sc] == [("owner", False, 1)] and sc[0]["end"] >= sc[0]["start"], sc
# one Audiobookshelf starts itself (its schedule, a folder change): seen going, then done
st.unscanned = {"li_short02"}
st.scans.append(("(schedule)", L, time.time(), time.time() + fake_abs.SCAN_SECS))
sc = B.scans("owner")
assert [(x["by"], x["going"]) for x in sc] == [(None, True)], sc
time.sleep(fake_abs.SCAN_SECS + 0.3)
sc = B.scans("owner")
assert [(x["by"], x["going"], x["added"]) for x in sc] == [(None, False, 1)], sc
assert B.scans("owner", recent=0) == [], "finished ones weren't let go"
raises(lambda: B.scan("owner", "bad lib!"), 400)
raises(lambda: B.scan("owner", "lib-nope"), 404)
# (a second copy of Books shares B's sign-in: if the 2-second token ran out just here it would renew it, and B's
# own - used once - would be refused. The tokens are given their time again first, so that's not left to timing,
# second follow-up audit 2026-11-20)
for _k, (_u, _exp) in list(st.access.items()):
    st.access[_k] = (_u, time.time() + 2)
B3rd = audiobooks.Books(path, lambda: URLV["url"])           # (after a restart: known again from /api/me)
assert B3rd.admin("owner") is False and B3rd.home("owner")["admin"] is True
print("scan ok")

# ---- ebooks: an ebook-only book, and a PDF beside a book's audio
fake_abs.add_ebooks()
P = fake_abs.PAPER
cards = {b["id"]: b for b in B.library("owner", L)["books"]}
assert (cards[P]["audio"], cards[P]["ebook"]) == (False, "epub") and (cards[B2]["audio"], cards[B2]["ebook"]) == (True, "pdf"), cards
assert (cards[B1]["audio"], cards[B1]["ebook"]) == (True, ""), cards[B1]
it = B.item("owner", P)
assert it["tracks"] == [] and it["ebookFile"]["format"] == "epub" and it["ebookFile"]["name"] == "Paper Moons.epub" and it["ebookAt"] == "", it
assert B.item("owner", B1)["ebookFile"] is None
with B.open_ebook("owner", P) as r:
    assert r.read() == fake_abs.EBOOKS[P][1] and r.headers["Content-Type"] == "application/epub+zip"
raises(lambda: B.open_ebook("owner", B1).close(), 404)          # (no ebook)
raises(lambda: B.open_ebook("owner", "bad id!"), 400)
cfi = "epubcfi(/6/4!/4/2/1:0)"
assert B.ebook_place("owner", P, cfi, 0.4) == {"id": P, "at": cfi, "progress": 0.4}
assert B.item("owner", P)["ebookAt"] == cfi and B.item("plex:2", P)["ebookAt"] == "", "someone else's place"
assert B.home("owner")["going"][0]["id"] == P, "an ebook part read isn't in Continue"
# (reading the PDF's book: its listening place stays)
before = dict(st.progress["alice"].get(B2) or {})
B.ebook_place("owner", B2, "", 0.5)
after = st.progress["alice"][B2]
assert after["currentTime"] == before.get("currentTime", 0) and after["isFinished"] == before.get("isFinished", False), (before, after)
for bad in ("javascript:alert(1)", "x" * 2000):
    raises(lambda: B.ebook_place("owner", P, bad, 0.1), 400)
raises(lambda: B.ebook_place("owner", P, cfi, "lots"), 400)
assert B.ebook_place("owner", P, cfi, 7)["progress"] == 1.0
assert B.finish("owner", P, True)["finished"] and B.item("owner", P)["finished"] and B.item("owner", P)["ebookAt"] == cfi
B.finish("owner", P, False)
print("ebook ok")

# ---- the sign-in renews itself (Audiobookshelf 2.26+: short access, refresh used once)
r0 = st.refreshes
time.sleep(2.5)                                              # (the fake's access tokens last 2 s)
assert B.home("owner")["libraries"] and st.refreshes == r0 + 1
B2nd = audiobooks.Books(path, lambda: URLV["url"])           # (StormAmp restarted: from books.json)
time.sleep(2.5)
assert B2nd.home("owner")["libraries"] and st.refreshes == r0 + 2, "the renewed refresh token wasn't kept"
assert B2nd.home("plex:2")["libraries"]
print("renew ok")

# ---- signed out there (refresh token no longer good): says so, and is signed out here
st.refresh.clear()
time.sleep(2.5)
print("  ended:", raises(lambda: B2nd.home("owner"), 401))
assert B2nd.status("owner")["on"] is False and B2nd.status("owner")["user"] == "alice"   # (the name stays, for signing in again)
assert B2nd.signin("owner", "alice", fake_abs.PEOPLE["alice"])["on"]
B2nd.signout("plex:2")
assert B2nd.status("plex:2")["on"] is False and "plex:2" not in json.load(open(path))
print("signout ok")

# ---- another server: everyone signs in to it
URLV["url"] = "http://127.0.0.1:1"
assert B2nd.status("owner")["on"] is False
raises(lambda: B2nd.home("owner"), 401)
B2nd.forget_all()
assert json.load(open(path)) == {}
for bad in ("ftp://x", "http://a b", "javascript:alert(1)", ""):
    raises(lambda: audiobooks.check_url(bad), 400)
assert audiobooks.check_url("http://192.168.1.10:13378/") == "http://192.168.1.10:13378"
print("server change ok")
srv.shutdown()
print("all ok")
