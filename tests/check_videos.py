"""Checks videos.py's versions of a song's video (the original, a live one...): what each is
(from its .nfo, else its title) and which a song gets first. Made-up files only.

  python tests/check_videos.py
"""
import os
import sys
import tempfile

sys.path.insert(0, os.path.dirname(os.path.dirname(os.path.abspath(__file__))))
import videos  # noqa: E402

tmp = tempfile.mkdtemp(prefix="videos-check-")


def video(rk, title, secs, album=None, year=None):
    path = os.path.join(tmp, title + ".mp4")
    if album:
        with open(os.path.splitext(path)[0] + ".nfo", "w", encoding="utf-8") as f:
            f.write('\ufeff<?xml version="1.0"?>\n<musicvideo>\n    <title>x</title>\n'
                    f"    <album>{album.replace('&', '&amp;')}</album>\n" + (f"    <year>{year}</year>\n" if year else "")
                    + "</musicvideo>")
    return {"ratingKey": rk, "title": title, "duration": secs * 1000, "file": path, "nfo": videos.nfo(path)}


def track(rk, title, album, secs):
    return {"ratingKey": rk, "title": title, "album": album, "duration": secs * 1000}


orig = video("v1", "Kiss - Psycho Circus", 252, "Psycho Circus", 1998)
alive = video("v2", "Psycho Circus (Kiss Alive IV)", 330, "KISS Symphony: Alive IV", 2003)
unplug = video("v3", "Kiss - Rock And Roll All Nite (MTV Unplugged)", 250)
rr75 = video("v4", "Kiss - Rock And Roll All Nite (1975)", 170, "Dressed To Kill", "45342")   # (a bad year)
rralive = video("v5", "Rock And Roll All Nite (Kiss Alive IV)", 460, "KISS Symphony: Alive IV", 2003)
dated = video("v6", "KISS 2000 Man (NYC ~ Aug 9, 1995)", 300)

assert orig["nfo"] == {"title": "x", "album": "Psycho Circus", "year": "1998"}, orig["nfo"]
assert videos.describe(orig, "KISS") == {"variant": "Psycho Circus · 1998", "live": False, "album": "Psycho Circus", "year": "1998"}
assert videos.describe(alive, "KISS")["live"] is True
assert videos.describe(unplug, "KISS") == {"variant": "MTV Unplugged", "live": True, "album": "", "year": ""}, videos.describe(unplug, "KISS")
assert videos.describe(rr75, "KISS")["variant"] == "Dressed To Kill", "a year that isn't one was kept"
assert videos.describe(dated, "KISS")["live"] is True and videos.describe(dated, "KISS")["variant"] == "NYC ~ Aug 9, 1995"
assert videos.describe({"title": "Kiss - Lick It Up (Official Video) [HD]"}, "KISS") == {"variant": "", "live": False, "album": "", "year": ""}
print("describe ok")

songs = [track("t1", "Psycho Circus", "Psycho Circus", 330), track("t2", "Psycho Circus", "KISS Symphony: Alive IV", 332),
         track("t3", "Psycho Circus", "KISSWORLD: The Best of KISS", 291), track("t4", "Psycho Circus", "Alive: The Millennium Concert", 318),
         track("t5", "Rock and Roll All Nite", "MTV Unplugged", 256), track("t6", "Rock and Roll All Nite", "Dressed to Kill", 169),
         track("t7", "Rock and Roll All Nite (live)", "Killers", 238), track("t8", "Rock and Roll All Nite", "KISS Symphony: Alive IV", 466),
         track("t9", "Rock and Roll All Nite", "Greatest Hits", 169)]
m = videos.match([orig, alive, unplug, rr75, rralive], songs, "KISS")
first = {rk: vs[0]["ratingKey"] for rk, vs in m.items()}
assert first == {"t1": "v1", "t2": "v2", "t3": "v1", "t4": "v2", "t5": "v3", "t6": "v4", "t7": "v3", "t8": "v5", "t9": "v4"}, first
assert [v["ratingKey"] for v in m["t2"]] == ["v2", "v1"] and len(m["t5"]) == 3
assert not any("_d" in v for v in (orig, alive)), "working notes left on the videos"
one = videos.match([orig], songs[:1], "KISS")
assert one == {"t1": [orig]}
print("rank ok")
print("all ok")
