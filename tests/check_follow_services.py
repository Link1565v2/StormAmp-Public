"""Following: which services tell each person of new releases, and which comes first (2026-12-18, the user: "I do
want to avoid double ups. But I have a preference for tidal as it's higher quality. So I want to know about tidal
releases even if it already told me about yt"). follows.py's rule: once per service at most; a release told from a
service they put lower is told again, once, from one they put higher ("Now on Tidal"); one told from the higher
isn't told from the lower; a service switched off tells nothing. Stand-ins only: fake Tidal and YouTube Music
answers, a made-up follows.json in a temporary folder - no Plex, Tidal or YouTube Music asked.

  python tests/check_follow_services.py
"""
import os
import sys
import tempfile
import time

sys.path.insert(0, os.path.dirname(os.path.dirname(os.path.abspath(__file__))))
import follows  # noqa: E402

fails = []


def check(what, ok, got=None):
    print(("ok   " if ok else "FAIL ") + what + ("" if ok else f"  -> {got!r}"))
    if not ok:
        fails.append(what)


AID, NAME = "123", "The Warning"
tidal_has, ytm_has = [], []           # (what the fake services answer now)
TODAY, YEAR = time.strftime("%Y-%m-%d"), int(time.strftime("%Y"))


def t_album(i, title, kind="ALBUM"):
    return {"id": f"T{i}", "title": title, "artist": NAME, "artistId": AID, "date": TODAY, "type": kind, "tracks": 10}


def y_album(i, title, kind="Album", year=YEAR):
    return {"id": f"MPREb_{i}", "title": title, "artist": NAME, "artists": [NAME], "year": year, "type": kind}


tmp = tempfile.mkdtemp(prefix="folsvc-")
f = follows.Follows(os.path.join(tmp, "follows.json"), fetch=lambda aid: list(tidal_has),
                    can=lambda uid: True, ytm_fetch=lambda name: list(ytm_has), can_ytm=lambda uid: True)

# ---- defaults, and setting them
d = f.get("tidalfirst")
check("default: Tidal first", d["services"]["order"] == ["tidal", "ytm"], d["services"])
check("default: both on", d["services"]["on"] == {"tidal": True, "ytm": True}, d["services"])
for bad in ({"order": ["spotify"]}, {"order": "tidal"}, {"order": ["tidal", "tidal"]}, {"on": {"tidal": "yes"}},
            {"on": {"deezer": True}}):
    try:
        f.set_services("x", bad.get("order"), bad.get("on"))
        check(f"refused: {bad}", False, "accepted")
    except ValueError:
        check(f"refused: {bad}", True)

PEOPLE = {"tidalfirst": None, "ytmfirst": (["ytm"], None), "notidal": (None, {"tidal": False}),
          "noytm": (None, {"ytm": False})}
for uid, how in PEOPLE.items():
    f.follow(uid, AID, NAME, True)
    if how:
        f.set_services(uid, *how)
check("YouTube Music first: order kept", f.get("ytmfirst")["services"]["order"] == ["ytm", "tidal"])
check("switched off: kept", f.get("notidal")["services"]["on"] == {"tidal": False, "ytm": True})

# ---- first checks: what's out already is only noted
tidal_has[:] = [t_album(0, "Old One")]
ytm_has[:] = [y_album(0, "Old One", year=YEAR - 3)]
f.check_one(AID)
f.check_ytm(AID)
check("first look: nothing is news", all(not f.get(u)["news"] for u in PEOPLE))


def news(uid, title):
    return [x for x in f.get(uid)["news"] if x["title"] == title]


# ---- Alpha: Tidal has it first, then YouTube Music
tidal_has.append(t_album(1, "Alpha"))
f.check_one(AID)
ytm_has.append(y_album(1, "Alpha"))
f.check_ytm(AID)
a = news("tidalfirst", "Alpha")
check("Tidal first, Tidal told first: once, from Tidal", [x["src"] for x in a] == ["tidal"], a)
check("... not 'Now on'", not a[0].get("nowOn"), a)
a = news("ytmfirst", "Alpha")
check("YouTube Music first, Tidal told first: told again from YouTube Music, one row",
      [x["src"] for x in a] == ["ytm"] and a[0].get("nowOn"), a)
check("... Tidal's kept as also", a and a[0].get("also") == [{"src": "tidal", "id": "T1"}], a)
a = news("notidal", "Alpha")
check("Tidal off: told from YouTube Music though Tidal knew it", [x["src"] for x in a] == ["ytm"] and not a[0].get("nowOn"), a)
a = news("noytm", "Alpha")
check("YouTube Music off: from Tidal only", [x["src"] for x in a] == ["tidal"], a)

# ---- Beta (a single): YouTube Music has it first, and it's told (toast dismissed), then Tidal
ytm_has.append(y_album(2, "Beta", kind="Single"))
f.check_ytm(AID)
for u in PEOPLE:
    f.told(u)
b = news("tidalfirst", "Beta")
check("YouTube Music told first", [x["src"] for x in b] == ["ytm"] and b[0].get("told"), b)
before = f.get("tidalfirst")["untold"]
tidal_has.append(t_album(2, "Beta", kind="SINGLE"))
f.check_one(AID)
b = news("tidalfirst", "Beta")
check("Tidal first: told again as Now on Tidal, one row", [x["src"] for x in b] == ["tidal"] and b[0].get("nowOn"), b)
check("... not told yet, so the toast and notifications say it", b and not b[0].get("told") and not b[0].get("seen"), b)
check("... untold went up by one", f.get("tidalfirst")["untold"] == before + 1, f.get("tidalfirst")["untold"])
check("... YouTube Music's kept as also", b and b[0].get("also") == [{"src": "ytm", "id": "MPREb_2"}], b)
b = news("ytmfirst", "Beta")
check("YouTube Music first: Tidal's copy not told", [x["src"] for x in b] == ["ytm"] and b[0].get("told"), b)
check("Tidal off: Tidal's copy not told", [x["src"] for x in news("notidal", "Beta")] == ["ytm"])
b = news("noytm", "Beta")
check("YouTube Music off: told from Tidal, plainly new", [x["src"] for x in b] == ["tidal"] and not b[0].get("nowOn"), b)

# ---- once per service: asked again, nothing comes round again
counts = {u: len(f.get(u)["news"]) for u in PEOPLE}
# (as if Tidal had forgotten it saw Alpha and Beta, and YouTube Music Beta: still told once per service at most)
f._d["known"][AID]["keys"] = [follows.release_key(t_album(0, "Old One"))]
f.check_one(AID)
f._d["known"]["ytm|" + AID]["keys"] = [k for k in f._d["known"]["ytm|" + AID]["keys"] if "beta" not in k]
f.check_ytm(AID)
check("asked again: nothing told twice", {u: len(f.get(u)["news"]) for u in PEOPLE} == counts,
      {u: [(x["title"], x["src"]) for x in f.get(u)["news"]] for u in PEOPLE})

# ---- switching a service off hides what it told; on again brings it back
n_on = len(f.get("noytm")["news"])
f.set_services("tidalfirst", None, {"tidal": False})
check("Tidal switched off: its releases hidden", all(x.get("src") != "tidal" for x in f.get("tidalfirst")["news"]))
check("... and not counted", f.get("tidalfirst")["untold"] == 0, f.get("tidalfirst"))
f.set_services("tidalfirst", None, {"tidal": True})
check("on again: back", any(x.get("src") == "tidal" for x in f.get("tidalfirst")["news"]))

# ---- (audit 18 Dec) Tidal tells, Tidal switched off, YouTube Music tells, Tidal on again: one row, not two
f.follow("offon", AID, NAME, True)
tidal_has.append(t_album(3, "Delta"))
f.check_one(AID)
check("Delta: told from Tidal", [x["src"] for x in news("offon", "Delta")] == ["tidal"])
f.told("offon")
f.set_services("offon", None, {"tidal": False})
ytm_has.append(y_album(3, "Delta"))
f.check_ytm(AID)
d = news("offon", "Delta")
check("Tidal off: YouTube Music tells of it (the only one on)", [x["src"] for x in d] == ["ytm"], d)
f.set_services("offon", None, {"tidal": True})
d = news("offon", "Delta")
check("Tidal on again: one row, Tidal's (they put it first), not two", [x["src"] for x in d] == ["tidal"], [(x["src"], x["id"]) for x in d])
check("... YouTube Music's named in its also", d and {"src": "ytm", "id": "MPREb_3"} in (d[0].get("also") or []), d)
check("... told already, so nothing is counted twice", f.get("offon")["untold"] == 0 and d and d[0].get("told"), f.get("offon")["untold"])
check("... nothing lost from the file: YouTube Music's row is still kept",
      sorted(x["src"] for x in f._d["people"]["offon"]["news"] if x["title"] == "Delta") == ["tidal", "ytm"])
f.seen("offon", "T3")
f.set_services("offon", None, {"tidal": False})
d = news("offon", "Delta")
check("Tidal off once more: YouTube Music's row is back, seen as its twin was",
      [x["src"] for x in d] == ["ytm"] and d[0].get("seen"), d)
f.set_services("offon", ["ytm"], {"tidal": True})
d = news("offon", "Delta")
check("YouTube Music put first: the one row is YouTube Music's", [x["src"] for x in d] == ["ytm"] and {"src": "tidal", "id": "T3"} in (d[0].get("also") or []), d)
f.set_services("offon", ["tidal"], None)
f.forget("offon", "T3")
d = news("offon", "Delta")
check("dismissed: YouTube Music's own row comes up in its place, seen as it was",
      [(x["src"], x.get("seen")) for x in d] == [("ytm", True)], d)
f.forget("offon", "MPREb_3")
check("... that dismissed too: gone", news("offon", "Delta") == [], news("offon", "Delta"))
check("... the other people's rows untouched", len(news("tidalfirst", "Delta")) == 1)

# ---- (2026-12-23) a collaboration naming someone else first: Tidal's copy counts (Alesso & Pendulum's FADE was only
# told from YouTube Music, as Tidal's names Alesso first); a compilation that doesn't credit them still doesn't
f.follow("collab", AID, NAME, True)
ytm_has.append({"id": "MPREb_4", "title": "Epsilon", "artist": "Other Act & " + NAME, "artists": ["Other Act", NAME],
                "year": YEAR, "type": "Single"})
f.check_ytm(AID)
e = news("collab", "Epsilon")
check("collaboration: YouTube Music tells of it", [x["src"] for x in e] == ["ytm"], e)
f.told("collab")
tidal_has.append({"id": "T4", "title": "Epsilon", "artist": "Other Act, " + NAME, "artistId": "999",
                  "artistIds": ["999", AID], "date": TODAY, "type": "SINGLE", "tracks": 1})
tidal_has.append({"id": "T5", "title": "Big Compilation", "artist": "Various Artists", "artistId": "888",
                  "artistIds": ["888"], "date": TODAY, "type": "ALBUM", "tracks": 30})
f.check_one(AID)
e = news("collab", "Epsilon")
check("... then Tidal, naming them second: Now on Tidal, one row", [x["src"] for x in e] == ["tidal"] and e[0].get("nowOn"), e)
check("... YouTube Music's kept as also", e and e[0].get("also") == [{"src": "ytm", "id": "MPREb_4"}], e)
check("a compilation not crediting them on the release: not news", news("collab", "Big Compilation") == [])

# ---- (2026-12-23, the user: "Hide incorrect artists") YouTube Music is searched by name, so others of that name come
# along. A release from a channel not known to be theirs (Tidal's catalogue or the library say which are) is looked up
# on Tidal: left out (and one told of before taken off) only when Tidal credits it to someone else and not them. One
# artist can have two channels (Crossfade's live single): Tidal not knowing it, or crediting them, keeps it.
def yc(i, title, chan, kind="Album", year=YEAR, name=NAME):
    return {**y_album(i, title, kind, year), "artist": name, "artists": [name], "credits": [{"name": name, "id": chan}]}


def ta(i, title, ids, kind="ALBUM"):
    return {"id": f"T{i}", "title": title, "artist": "Pendulum", "artistId": ids[0], "artistIds": ids, "date": TODAY,
            "type": kind, "tracks": 8}


credits = {"MPREb_W": [{"name": "Pendulum", "id": "UC_OTHER"}], "MPREb_R": [{"name": "Pendulum", "id": "UC_REAL"}]}
on_tidal = {"Arc no. 8": [ta(80, "Arc no. 8", ["777"])], "Arc no. 7": [ta(81, "Arc no. 7", ["777"], "EP")],
            "Live One": [ta(82, "Live One", ["555"], "SINGLE")]}
asked = []


def tidal_find(q):
    asked.append(q)
    return next((v for k, v in on_tidal.items() if q.endswith(" " + k)), [])


t2, y2 = [], []
f2 = follows.Follows(os.path.join(tmp, "follows2.json"), fetch=lambda aid: list(t2), can=lambda uid: True,
                     ytm_fetch=lambda name: list(y2), can_ytm=lambda uid: True,
                     ytm_credits=lambda rid: credits[rid], tidal_find=tidal_find)
f2.follow("me", "555", "Pendulum", True)
t2[:] = [{"id": "T50", "title": "Hold Your Colour", "artist": "Pendulum", "artistId": "555", "artistIds": ["555"],
          "date": "2005-07-25", "type": "ALBUM", "tracks": 14}]
y2[:] = [yc(50, "Hold Your Colour", "UC_REAL", year=2005, name="Pendulum")]
f2.check_one("555")
f2.check_ytm("555")
check("their channel known from Tidal's catalogue", f2._d["known"]["ytm|555"].get("channels") == ["UC_REAL"],
      f2._d["known"]["ytm|555"])
# (told of before this: one by the other Pendulum, one by theirs)
for rid, title in (("MPREb_W", "Arc no. 8"), ("MPREb_R", "Old Real")):
    f2._d["people"]["me"]["news"].append({"id": rid, "title": title, "artistId": "555", "artistName": "Pendulum",
                                          "key": follows.release_key({"title": title, "artist": "Pendulum"}),
                                          "src": "ytm", "found": time.time(), "seen": False, "year": str(YEAR),
                                          "type": "ALBUM"})
y2 += [yc(51, "Arc no. 7", "UC_OTHER", kind="EP", name="Pendulum"), yc(52, "Real New", "UC_REAL", kind="Single", name="Pendulum"),
       yc(53, "Live One", "UC_SECOND", kind="Single", name="Pendulum"), yc(54, "Unknown One", "UC_THIRD", name="Pendulum"),
       yc(55, "No Channel", "", name="Pendulum")]
asked.clear()
f2.check_ytm("555")
titles = sorted(x["title"] for x in f2.get("me")["news"])
check("their own channel's release: told", "Real New" in titles, (titles, asked))
check("another artist of that name (Tidal credits someone else): not news", "Arc no. 7" not in titles, titles)
check("... one told of before by them is taken off", "Arc no. 8" not in titles, titles)
check("... one told of before by theirs stays", "Old Real" in titles, titles)
check("their second channel (Tidal credits them): told", "Live One" in titles, titles)
check("... and that channel is theirs now", "UC_SECOND" in f2._d["known"]["ytm|555"]["channels"], f2._d["known"]["ytm|555"])
check("a channel Tidal can't say about: told, as before", "Unknown One" in titles, titles)
check("no channel at all: told, as before", "No Channel" in titles, titles)
check("the other artist's channel noted, so it isn't looked up again", f2._d["known"]["ytm|555"].get("others") == ["UC_OTHER"],
      f2._d["known"]["ytm|555"])
asked.clear()
y2.append(yc(56, "Arc no. 9", "UC_OTHER", name="Pendulum"))
f2.check_ytm("555")
check("... its next release: left out without asking Tidal", "Arc no. 9" not in [x["title"] for x in f2.get("me")["news"]]
      and not any("Arc no. 9" in q for q in asked), asked)
# (followed by name only, no Tidal id: nothing to compare with, so nothing's left out)
f2.follow("me", "y:solo", "Solo", True)
y2[:] = [yc(60, "One", "UC_A", year=2019, name="Solo")]
f2.check_ytm("y:solo")
y2 += [yc(63, "Other Channel", "UC_B", name="Solo")]
f2.check_ytm("y:solo")
check("followed by name only: every channel's told, as before",
      [x["title"] for x in f2.get("me")["news"] if x["artistId"] == "y:solo"] == ["Other Channel"])
# (an answer from before credits were kept: nothing left out)
f2.follow("me", "y:tie", "Tie", True)
y2[:] = [y_album(70, "Tie One", year=2019)]
y2[0].update(artist="Tie", artists=["Tie"])
f2.check_ytm("y:tie")
y2.append({**y_album(71, "Tie New"), "artist": "Tie", "artists": ["Tie"]})
f2.check_ytm("y:tie")
check("rows without credits: told as before", [x["title"] for x in f2.get("me")["news"] if x["artistId"] == "y:tie"] == ["Tie New"])

# ---- (2026-12-23, the user: "If YT music sees it as a new release, make sure it checks against tidal as well, and
# vice-versa. Even if one service isn't 'new'") each service's new release is looked up on the other, and the other's
# copy put with it however old it is there (FADE: out on Tidal in February, news from YouTube Music in December)
t3, y3, tsearch, ysearch = [], [], {}, {}
f3 = follows.Follows(os.path.join(tmp, "follows3.json"), fetch=lambda aid: list(t3), can=lambda uid: True,
                     ytm_fetch=lambda name: list(y3), can_ytm=lambda uid: True,
                     tidal_find=lambda q: next((v for k, v in tsearch.items() if q.endswith(" " + k)), []),
                     ytm_find=lambda q: next((v for k, v in ysearch.items() if q.endswith(" " + k)), []))
for uid in ("tf", "yf"):
    f3.follow(uid, AID, NAME, True)
f3.set_services("yf", ["ytm"])
OLD = time.strftime("%Y-%m-%d", time.localtime(time.time() - 200 * 86400))
fade_t = {"id": "T90", "title": "Fade", "artist": "Alesso, " + NAME, "artistId": "999", "artistIds": ["999", AID],
          "date": OLD, "type": "SINGLE", "tracks": 1}
t3[:] = [t_album(89, "Ancient"), fade_t]
y3[:] = [y_album(89, "Ancient", year=YEAR - 5)]
f3.check_one(AID)
f3.check_ytm(AID)
check("cross: first look, nothing news", not f3.get("tf")["news"] and not f3.get("yf")["news"])
fade_y = {"id": "MPREb_90", "title": "Fade", "artist": "Alesso & " + NAME, "artists": ["Alesso", NAME], "year": YEAR,
          "type": "Single"}
y3.append(fade_y)
tsearch["Fade"] = [fade_t]
f3.check_ytm(AID)
n3 = lambda uid, t: [x for x in f3.get(uid)["news"] if x["title"] == t]
a = n3("tf", "Fade")
check("new on YouTube Music, old on Tidal: told, Tidal's copy first for Tidal-first",
      [x["src"] for x in a] == ["tidal"] and a[0].get("also") == [{"src": "ytm", "id": "MPREb_90"}] and not a[0].get("nowOn"), a)
a = n3("yf", "Fade")
check("... YouTube Music's first for YouTube-Music-first, Tidal's as also",
      [x["src"] for x in a] == ["ytm"] and a[0].get("also") == [{"src": "tidal", "id": "T90"}] and not a[0].get("nowOn"), a)
# (told from YouTube Music before this change: Tidal's next check puts Tidal's copy with it, though Tidal knew it)
for uid in ("tf", "yf"):
    f3._d["people"][uid]["news"] = [dict(x, also=[]) if x.get("src") == "ytm" else x
                                    for x in f3._d["people"][uid]["news"] if x.get("src") == "ytm" or x["title"] != "Fade"]
f3._d["people"]["tf"]["news"].append({**follows._ytm_row(fade_y, a[0]["key"], AID, NAME, time.time() - 9, "x"), "told": True})
f3.check_one(AID)
a = n3("tf", "Fade")
check("told from YouTube Music before: Now on Tidal at Tidal's next check",
      [x["src"] for x in a] == ["tidal"] and a[0].get("nowOn") and a[0].get("also") == [{"src": "ytm", "id": "MPREb_90"}], a)
a = n3("yf", "Fade")
check("... Tidal's named in also for YouTube-Music-first", [x["src"] for x in a] == ["ytm"] and
      a[0].get("also") == [{"src": "tidal", "id": "T90"}], a)
# (vice versa: new on Tidal, YouTube Music's copy looked up)
zeta_y = {**y_album(91, "Zeta", kind="Single"), "credits": [{"name": NAME, "id": "UC_Z"}]}
ysearch["Zeta"] = [zeta_y]
t3.append(t_album(91, "Zeta", "SINGLE"))
f3.check_one(AID)
a = n3("tf", "Zeta")
check("new on Tidal: YouTube Music's copy found and named in also",
      [x["src"] for x in a] == ["tidal"] and a[0].get("also") == [{"src": "ytm", "id": "MPREb_91"}], a)
a = n3("yf", "Zeta")
check("... YouTube-Music-first see its copy, Tidal's as also, not 'Now on'",
      [x["src"] for x in a] == ["ytm"] and a[0].get("also") == [{"src": "tidal", "id": "T91"}] and not a[0].get("nowOn"), a)
y3.append(zeta_y)
f3.check_ytm(AID)
check("... YouTube Music's own check doesn't tell it again", len(n3("tf", "Zeta")) == 1 and len(n3("yf", "Zeta")) == 1)
# (Tidal's told of before, YouTube Music's search couldn't find it then; its own check links it, though not new there)
t3.append(t_album(92, "Eta"))
f3.check_one(AID)
f3._d["known"]["ytm|" + AID]["keys"].append(follows.release_key({"title": "Eta", "artist": NAME}))
y3.append(y_album(92, "Eta"))
f3.check_ytm(AID)
a = n3("tf", "Eta")
check("Tidal's from before: YouTube Music's own check names its copy, not new there",
      [x["src"] for x in a] == ["tidal"] and a[0].get("also") == [{"src": "ytm", "id": "MPREb_92"}], a)
a = n3("yf", "Eta")
check("... YouTube-Music-first: Now on YouTube Music", [x["src"] for x in a] == ["ytm"] and a[0].get("nowOn"), a)
# (Dismiss, 2026-12-26, the user: "need a way to dismiss new releases", then "If I dismiss a YTMusic release I still want
# to see the tidal release if I didn't download the YT one and vice versa": off for good, that service's copy only)
t3.append(t_album(93, "Theta"))
f3.check_one(AID)
th = n3("tf", "Theta")
f3.forget("tf", th[0]["id"] if th else "")
check("dismissed: off their New Releases", bool(th) and not n3("tf", "Theta"), (th, n3("tf", "Theta"), n3("yf", "Theta")))
y3.append(y_album(93, "Theta"))
f3.check_ytm(AID)
a = n3("tf", "Theta")
check("... YouTube Music's copy found later is told, plainly new", [x["src"] for x in a] == ["ytm"]
      and not a[0].get("seen") and not a[0].get("nowOn"), a)
check("... though it is to someone who didn't dismiss it", [x["src"] for x in n3("yf", "Theta")] == ["ytm"], n3("yf", "Theta"))
f3.check_one(AID)
f3.check_ytm(AID)
a = n3("tf", "Theta")
check("... and Tidal's doesn't come back at the next checks, nor as a link", [x["src"] for x in a] == ["ytm"] and not a[0].get("also"), a)
f3.forget("tf", "MPREb_93")
for _ in range(2):
    f3.check_one(AID)
    f3.check_ytm(AID)
check("... both dismissed: neither comes back", not n3("tf", "Theta"), n3("tf", "Theta"))

# (one row for both, the other in its "also": each way round, the other's own row takes its place)
t3.append({**t_album(94, "Iota"), "image": "tidal-pic"})
y3.append({**y_album(94, "Iota"), "image": "yt-pic"})
f3.check_one(AID)
f3.check_ytm(AID)
a = n3("tf", "Iota")
check("on both: one row, and the page isn't sent the other's row", [x["src"] for x in a] == ["tidal"]
      and a[0].get("also") == [{"src": "ytm", "id": "MPREb_94"}], a)
f3.seen("tf")
f3.told("tf")
f3.forget("tf", "T94")
a = n3("tf", "Iota")
check("Tidal's dismissed: YouTube Music's listed, its own picture, not told as new", [(x["src"], x["id"], x["image"]) for x in a]
      == [("ytm", "MPREb_94", "yt-pic")] and a[0]["seen"] and a[0]["told"] and not a[0].get("also"), a)
f3.forget("yf", "MPREb_94")
a = n3("yf", "Iota")
check("YouTube Music's dismissed: Tidal's listed, its own picture and tracks", [(x["src"], x["id"], x["image"], x["tracks"]) for x in a]
      == [("tidal", "T94", "tidal-pic", 10)], a)
for _ in range(2):
    f3.check_one(AID)
    f3.check_ytm(AID)
check("... and still so after more checks", [x["src"] for x in n3("tf", "Iota")] == ["ytm"] and [x["src"] for x in n3("yf", "Iota")] == ["tidal"])
again = follows.Follows(f3.path, fetch=lambda aid: [], can=lambda uid: True)
check("... and after a restart", [x["src"] for x in again.get("tf")["news"] if x["title"] == "Iota"] == ["ytm"])

# (a link kept before rows were: the next check fills it; dismissed before that, what the two share is listed)
t3.append({**t_album(95, "Kappa"), "image": "tidal-pic"})
y3.append({**y_album(95, "Kappa"), "image": "yt-pic"})
f3.check_one(AID)
f3.check_ytm(AID)
old = next(x for x in f3._d["people"]["tf"]["news"] if x["title"] == "Kappa")
old["also"] = [{"src": "ytm", "id": "MPREb_95"}]
f3.check_ytm(AID)
check("an older link gets its row at the next check", (old["also"][0].get("row") or {}).get("image") == "yt-pic", old["also"])
old["also"] = [{"src": "ytm", "id": "MPREb_95"}]
f3.forget("tf", "T95")
a = n3("tf", "Kappa")
check("... dismissed before it: listed with no picture, never Tidal's", [(x["src"], x["id"], x["image"]) for x in a] == [("ytm", "MPREb_95", None)], a)

# (Tidal has it too, but only later and with an old date, so not news of its own: still listed once YouTube Music's is dismissed)
y3.append(y_album(96, "Lambda"))
f3.check_ytm(AID)
f3.forget("tf", "MPREb_96")
check("YouTube Music's only one dismissed: gone", not n3("tf", "Lambda"))
t3.append({**t_album(96, "Lambda"), "date": f"{YEAR - 1}-01-02"})
f3.check_one(AID)
check("... Tidal's found later, however old there, is listed", [x["src"] for x in n3("tf", "Lambda")] == ["tidal"], n3("tf", "Lambda"))
# (unfollowed and followed again: what was out isn't news, so nothing dismissed comes back from the other service)
f3.follow("tf", AID, NAME, False)
f3.follow("tf", AID, NAME, True)
f3.check_one(AID)
f3.check_ytm(AID)
check("followed again: nothing dismissed comes back", not any(n3("tf", t) for t in ("Theta", "Iota", "Kappa", "Lambda")), f3.get("tf")["news"])

# ---- an old entry with no "src" is Tidal's
me = f._d["people"]["ytmfirst"]
me["news"].append({"id": "T9", "title": "Gamma", "key": follows.release_key({"title": "Gamma", "artist": NAME}),
                   "found": time.time(), "seen": True})
ok = follows.Follows._place(me, {"id": "MPREb_9", "title": "Gamma", "key": me["news"][-1]["key"], "src": "ytm",
                                 "found": time.time(), "seen": False}, time.time())
check("an entry from before (no src) counts as Tidal's", ok and [x.get("src") for x in me["news"] if x["title"] == "Gamma"] == ["ytm"])

print("\n" + ("All good" if not fails else f"{len(fails)} failed: " + "; ".join(fails)))
sys.exit(1 if fails else 0)
