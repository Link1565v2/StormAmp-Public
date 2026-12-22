"""Following: a YouTube Music release the library already has isn't a new release (2026-12-15, the user: "following
artists is showing me releases on yt music I already have"). Stand-ins only: a made-up library and fake YouTube Music
rows, no Plex, Tidal or YouTube Music asked.

  python tests/check_follow_owned.py
"""
import os
import sys
import tempfile
import time

sys.path.insert(0, os.path.dirname(os.path.dirname(os.path.abspath(__file__))))
import follows  # noqa: E402
import app  # noqa: E402

fails = []


def check(what, ok, got=None):
    print(("ok   " if ok else "FAIL ") + what + ("" if ok else f"  -> {got!r}"))
    if not ok:
        fails.append(what)


# ---- a stand-in library
n = [0]


def song(title, album, artist="The Warning", album_artist=None):
    n[0] += 1
    return {"ratingKey": str(1000 + n[0]), "title": title, "artist": artist, "albumArtist": album_artist or artist,
            "album": album, "albumKey": f"A-{album}", "duration": 200000 + n[0], "file": f"L:\\Music\\{n[0]}.flac"}


rows = [song("Choke", "Error"), song("Disciple", "Error"), song("Martirio", "Error"),
        song("More", "Keep Me Fed (Deluxe Edition)"), song("Hell You Call a Dream", "Keep Me Fed (Deluxe Edition)"),
        song("Qué Más Quieres", "Qué Más Quieres"),                           # (a single of its own)
        song("Cold", "Cold Songs", artist="Some Band ft. Guest", album_artist="Some Band"),
        song("Dust", "Dust & Bones", artist="Bring Me the Horizon")]
app._lib.update(lib=app.Library(rows), loadedAt=(app._lib.get("loadedAt") or 0) + 1)

own = app.ytm_release_owned
had = [
    ("the album, as YouTube Music names it", {"title": "Error", "artist": "The Warning", "type": "ALBUM"}),
    ("the album without the library's (Deluxe Edition)", {"title": "Keep Me Fed", "artist": "The Warning", "type": "ALBUM"}),
    ("an artist's \"- Topic\" channel", {"title": "Error", "artist": "The Warning - Topic", "type": "ALBUM"}),
    ("other capitals and punctuation", {"title": "ERROR!", "artist": "the warning", "type": "ALBUM"}),
    ("a remaster of an album you have", {"title": "Error (2024 Remaster)", "artist": "The Warning", "type": "ALBUM"}),
    ("a single whose song is on your album", {"title": "Choke", "artist": "The Warning", "type": "SINGLE"}),
    ("a single named \"X - Single\"", {"title": "Disciple - Single", "artist": "The Warning", "type": "SINGLE"}),
    ("a single with (Official Audio)", {"title": "Martirio (Official Audio)", "artist": "The Warning", "type": "SINGLE"}),
    ("a single you have as a single", {"title": "Que Mas Quieres", "artist": "The Warning", "type": "SINGLE"}),
    ("a single from your deluxe album", {"title": "More", "artist": "The Warning - Topic", "type": "SINGLE"}),
    ("an album with \"&\" written \"and\"", {"title": "Dust and Bones", "artist": "Bring Me The Horizon", "type": "ALBUM"}),
]
for what, r in had:
    check(f"have it: {what}", own(r) is True, r)

not_had = [
    ("a new album", {"title": "Into the Void", "artist": "The Warning", "type": "ALBUM"}),
    ("a new single", {"title": "Sick", "artist": "The Warning", "type": "SINGLE"}),
    ("a live single of a song you have", {"title": "Choke (Live)", "artist": "The Warning", "type": "SINGLE"}),
    ("a remix single of a song you have", {"title": "Choke (Remix)", "artist": "The Warning", "type": "SINGLE"}),
    ("an acoustic single of a song you have", {"title": "More (Acoustic)", "artist": "The Warning", "type": "SINGLE"}),
    ("a collaboration single of a song you have", {"title": "Choke", "artist": "The Warning, Someone Else", "type": "SINGLE"}),
    ("a single featuring someone, of a song you have", {"title": "Choke (feat. Lzzy Hale)", "artist": "The Warning", "type": "SINGLE"}),
    ("another artist's single of the same name", {"title": "Choke", "artist": "Royal Blood", "type": "SINGLE"}),
    ("an album named like one of your songs", {"title": "Choke", "artist": "The Warning", "type": "ALBUM"}),
    ("an EP named like one of your songs", {"title": "Martirio", "artist": "The Warning", "type": "EP"}),
    ("a live album of an album you have", {"title": "Error (Live)", "artist": "The Warning", "type": "ALBUM"}),
    ("volume 2 of something", {"title": "Error Vol. 2", "artist": "The Warning", "type": "ALBUM"}),
    ("an empty title", {"title": "", "artist": "The Warning", "type": "ALBUM"}),
]
for what, r in not_had:
    check(f"don't have it: {what}", own(r) is False, r)

# ---- the library not read yet: can't tell, so nothing is hidden (and follows' check isn't stopped)
keep = dict(app._lib)
app._lib.update(lib=None, loadedAt=None)
check("library not read: follow_ytm_owned says no", app.follow_ytm_owned(had[0][1]) is False)
app._lib.update(keep)

# ---- follows.check_ytm: what the library has is noted but never news, now or later
DAY = 86400
now = time.time()
year = int(time.strftime("%Y", time.localtime(now)))


def yrow(id, title, type="Album"):
    return {"id": id, "title": title, "artist": "The Warning", "artists": ["The Warning"], "year": year, "type": type,
            "explicit": False, "image": None}


YTM = {"The Warning": [yrow("MPREb_old", "Old One")]}
tmp = tempfile.mkdtemp(prefix="follow-owned-check-")
F = follows.Follows(os.path.join(tmp, "follows.json"), lambda aid: None, can=lambda uid: False,
                    ytm_fetch=lambda name: YTM.get(name, []), can_ytm=lambda uid: True, ytm_owned=app.follow_ytm_owned)
aid = F.follow("me", follows.ytm_id("The Warning"), "The Warning", True)["id"]
F.check_ytm(aid, now)                                   # (first: only noted)
YTM["The Warning"] += [yrow("MPREb_err", "Error"), yrow("MPREb_choke", "Choke - Single", "Single"),
                       yrow("MPREb_new", "Into the Void"), yrow("MPREb_live", "Choke (Live)", "Single")]
F.check_ytm(aid, now + 10)
got = sorted(x["title"] for x in F.get("me")["news"])
check("check_ytm: owned album and single aren't news, new and live ones are", got == ["Choke (Live)", "Into the Void"], got)
check("check_ytm: owned ones are still noted (never news later)",
      all(follows.release_key({"title": t, "artist": "The Warning", "type": k}) in F._d["known"]["ytm|" + aid]["keys"]
          for t, k in (("Error", "ALBUM"), ("Choke - Single", "SINGLE"))))

# ---- follow_info: news from before the fix that the library has is left out, counts too
app.fol = F
with F._lock:
    F._d["people"]["me"]["news"].append({"id": "MPREb_err", "title": "Error", "artist": "The Warning", "artistId": aid,
                                         "artistName": "The Warning", "date": "", "year": str(year), "type": "ALBUM",
                                         "found": now, "seen": False, "key": "x", "src": "ytm"})
    F._d["people"]["me"]["news"].append({"id": "T1", "title": "Error", "artist": "The Warning", "artistId": "123",
                                         "artistName": "The Warning", "date": "2026-12-01", "type": "ALBUM",
                                         "found": now, "seen": False, "key": "y", "src": "tidal"})
d = app.follow_info("me")
titles = sorted((x["title"], x.get("src")) for x in d["news"])
check("follow_info: an owned YT Music one is left out, Tidal's stays (marked)",
      titles == [("Choke (Live)", "ytm"), ("Error", "tidal"), ("Into the Void", "ytm")], titles)
check("follow_info: Tidal's owned one marked in library", [x["inLibrary"] for x in d["news"] if x["src"] == "tidal"] == ["A-Error"], d["news"])
check("follow_info: unseen/untold counted from what's shown", (d["unseen"], d["untold"]) == (3, 3), (d["unseen"], d["untold"]))

print(f"\n{len(fails)} failed" if fails else "\nall ok")
sys.exit(1 if fails else 0)
