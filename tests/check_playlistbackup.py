"""Playlist backups (playlistbackup.py) against a stand-in Plex, in a scratch folder.

    python tests\\check_playlistbackup.py         (a few seconds)

Checks the files are in the backup format (columns, names, ANSI, CRLF),
each person's go in their own folder, Plex's own and empty playlists are left out, one
person failing doesn't stop the others, and the nightly run's timing.
"""
import os
import shutil
import sys
import tempfile
import time
from datetime import datetime

HERE = os.path.dirname(os.path.abspath(__file__))
sys.path.insert(0, os.path.dirname(HERE))
import playlistbackup as pb  # noqa: E402

fails = []
sys.stdout.reconfigure(errors="replace")    # (a console that can't show ☕ still shows the rest)


def ok(cond, what):
    print(("ok   " if cond else "FAIL ") + what)
    if not cond:
        fails.append(what)


def t(rk, title, artist, file, item, dur=1000):
    return {"ratingKey": rk, "title": title, "albumArtist": artist, "file": file, "itemId": item, "duration": dur}


class FakePlex:
    def __init__(self, lists):
        self.lists = lists          # {title: [tracks]}

    def playlists(self):
        return [{"id": str(i), "title": k} for i, k in enumerate(self.lists)]

    def playlist_items(self, pid):
        return list(self.lists.values())[int(pid)]


class Broken:
    def playlists(self):
        raise RuntimeError("Plex is down")


def main():
    d = tempfile.mkdtemp(prefix="pbk-check-")
    try:
        cfg = {"csv": os.path.join(d, "CSVs", "PC"), "m3u": os.path.join(d, "M3Us", "PC"), "on": True}
        owner = FakePlex({
            "Rock, Loud": [t("1", "Song, One", "Band A", r"L:\Music\Band A\01 Song, One.flac", "11", 200000),
                           t("2", "Café ☕", "Bänd", r"L:\Music\Bänd\Café.flac", "12"),
                           t("7", "Rose\u2011Colored", "Łódź", r"L:\7.flac", "15"),
                           t("3", "Gone", "X", "", "13")],                 # (no file: left out)
            "All Music": [t("4", "x", "y", r"L:\x.flac", "14")],           # (Plex's own: left out)
            "Recently  Added": [t("4", "x", "y", r"L:\x.flac", "14")],     # (still Plex's, spaced oddly)
            "Empty": [],
            "Smart?: <Mix>": [t("5", "Five", "", r"L:\5.mp3", "smart-0")],
        })
        sam = FakePlex({"Sam's": [t("6", "Six", "Six Band", r"L:\6.flac", "21")]})
        people = [("owner", "Alex"), ("plex:2", "Pat: The/Bad*Name"), ("plex:3", "Sam")]
        px = {"owner": owner, "plex:2": Broken(), "plex:3": sam}
        B = pb.Backups(os.path.join(d, "state.json"), lambda: cfg, lambda: people, lambda u: px[u])

        ok(pb.file_part('a/b\\c?*:"<>|#d  e\n.') == "abcd e", f"file names lose what Windows won't have ({pb.file_part('a/b\\c?*:\"<>|#d  e\n.')})")
        ok(pb.folder_part("Pat: The/Bad*Name", "plex:2") == "Pat TheBadName" and pb.folder_part("..", "plex:9") == "plex-9",
           "people's folders are safe names")

        r = B.backup_person("owner", "Alex")
        ok(r["playlists"] == 2 and r["songs"] == 4 and r["skipped"] == 1, f"Alex: 2 playlists, 4 songs, the empty one skipped ({r})")
        csvs = sorted(os.listdir(os.path.join(cfg["csv"], "Alex")))
        m3us = sorted(os.listdir(os.path.join(cfg["m3u"], "Alex")))
        ok(len(csvs) == 2 and len(m3us) == 2, f"two of each, in Alex's own folders ({csvs})")
        ok(all(len(n) > 16 and datetime.strptime(n[:15], "%y-%m-%d_%H%M%S") and n[15] == "_" for n in csvs),
           "named yy-mm-dd_HHMMss_<name>")
        ok(any(n.endswith("_Rock, Loud.csv") for n in csvs) and any(n.endswith("_Smart Mix.csv") for n in csvs),
           "the playlist's name, without ? : < >")
        ok(not any(".tmp" in n for n in csvs + m3us), "no half-written files left")

        rock = next(n for n in csvs if "Rock" in n)
        raw = open(os.path.join(cfg["csv"], "Alex", rock), "rb").read()
        ok(raw.startswith(b"playlist_order,metadata_id,title,metadata_type,duration_ms,file_path\r\n"), "the CSV's header, CRLF")
        lines = raw.decode("cp1252").split("\r\n")
        ok(lines[1] == r"11,1,Song One,track,200000,L:\Music\Band A\01 Song One.flac", f"a row, commas taken out ({lines[1]})")
        ok(lines[2] == "12,2,Café ?,track,1000,L:\\Music\\Bänd\\Café.flac", f"ANSI: é kept, ☕ is ? ({lines[2]})")
        if os.name == "nt":
            ok(lines[3] == r"15,7,Rose-Colored,track,1000,L:\7.flac", f"as Windows writes ANSI: ‑ is - ({lines[3]})")
        ok(len([x for x in lines if x]) == 4, "the song with no file left out")
        smart = open(os.path.join(cfg["csv"], "Alex", next(n for n in csvs if "Smart" in n)), encoding="cp1252").read().splitlines()
        ok(smart[1].startswith(",5,Five,track,"), f"a smart playlist: no item order ({smart[1]})")
        m3u = open(os.path.join(cfg["m3u"], "Alex", rock[:-4] + ".m3u"), "rb").read().decode("cp1252").split("\r\n")
        ok(m3u[:5] == ["#EXTM3U", "#EXTINF:-1,Song, One - Band A", r"L:\Music\Band A\01 Song, One.flac",
                       "#EXTINF:-1,Café ? - Bänd", r"L:\Music\Bänd\Café.flac"], f"the M3U ({m3u[:5]})")
        sm = open(os.path.join(cfg["m3u"], "Alex", next(n for n in m3us if "Smart" in n)), encoding="cp1252").read().splitlines()
        ok(sm[1] == "#EXTINF:-1,Five", "no album artist: just the title")

        # two playlists of the same name (Plex allows it), backed up in the same second: a file each,
        # neither written over (audit 2026-11-17)
        class Twins(FakePlex):
            def playlists(self):
                return [{"id": "0", "title": "Twin"}, {"id": "1", "title": "Twin"}]

            def playlist_items(self, pid):
                return [t("8", "Eight", "", r"L:\8.flac", "31")] if pid == "0" else [t("9", "Nine", "", r"L:\9.flac", "32")]
        px["plex:4"] = Twins({})
        r = B.backup_person("plex:4", "Twins")
        tw = os.listdir(os.path.join(cfg["csv"], "Twins"))
        both = "".join(open(os.path.join(cfg["csv"], "Twins", n), encoding="cp1252").read() for n in tw)
        ok(r["playlists"] == 2 and len(tw) == 2 and any(n.endswith("_Twin (2).csv") for n in tw) and "Eight" in both and "Nine" in both,
           f"two playlists of one name: both kept ({tw})")

        # everyone, in the background; one failing doesn't stop the rest
        shutil.rmtree(os.path.join(d, "CSVs"))
        ok(B.run() is True, "run: started")
        ok(B.run() is False, "and not twice at once")
        t0 = time.time()
        while B.job and time.time() - t0 < 10:
            time.sleep(0.05)
        v = B.view()
        last = {p["uid"]: p["last"] for p in v["people"]}
        ok(last["owner"]["ok"] and last["plex:3"]["ok"] and last["plex:3"]["playlists"] == 1, "Alex's and Sam's done")
        ok(not last["plex:2"]["ok"] and "Plex is down" in last["plex:2"]["error"], f"Pat's failed, with why ({last['plex:2']})")
        ok(os.listdir(os.path.join(cfg["csv"], "Sam")) and os.listdir(os.path.join(cfg["m3u"], "Sam")), "Sam's own folders")
        ok(v["lastRun"] == datetime.now().strftime("%Y-%m-%d"), "the nightly mark set (everyone ran)")
        ok(os.path.exists(os.path.join(d, "state.json")), "kept in its state file")

        # the night's failed for Pat: Pat alone is tried again later that day, not every minute, and not
        # forever (audit 2026-11-27 L3)
        today = datetime.now().strftime("%Y-%m-%d")
        late = datetime.now().replace(hour=23, minute=0)

        def done():
            t0 = time.time()
            while B.job and time.time() - t0 < 10:
                time.sleep(0.05)

        r = B.state.get("retry") or {}
        ok(r.get("day") == today and r.get("uids") == ["plex:2"] and r.get("tries") == 1
           and r.get("at") and r["at"] - time.time() > 1700, f"Pat's failure: tried again in half an hour ({r})")
        sams = len(os.listdir(os.path.join(cfg["csv"], "Sam")))
        B.state["retry"]["at"] = late.timestamp() + 60
        B.nightly(late)
        ok(not B.job, "not before it's due")
        B.state["retry"]["at"] = late.timestamp() - 1
        B.nightly(late)
        done()
        r = B.state.get("retry") or {}
        ok(r.get("tries") == 2 and r.get("uids") == ["plex:2"] and r["at"] - time.time() > 3500,
           f"due: tried, failed again, next in an hour ({r})")
        ok(len(os.listdir(os.path.join(cfg["csv"], "Sam"))) == sams, "only Pat tried again: no second copy of Sam's")
        ok(B.state["lastRun"] == today, "still the night's mark")
        B.state["retry"].update(tries=len(pb.RETRY), at=late.timestamp() - 1)
        B.nightly(late)
        done()
        r = B.state.get("retry") or {}
        ok(r.get("tries") == len(pb.RETRY) + 1 and r.get("at") is None, f"the last try failed: not again today ({r})")
        B.nightly(late)
        ok(not B.job, "...and none started")
        B.state["retry"].update(tries=1, at=late.timestamp() - 1)
        px["plex:2"] = FakePlex({"Pat's": [t("10", "Ten", "", r"L:\10.flac", "41")]})
        B.nightly(late)
        done()
        ok("retry" not in B.state and B.view()["people"][1]["last"]["ok"], "Pat's Plex back: done, the retry gone")
        px["plex:2"] = Broken()

        # a retry that ends after midnight (here: last night's, ending today) doesn't mark today as done:
        # today's run is still made, for everyone (review 2026-11-27)
        from datetime import timedelta
        yday = (datetime.now() - timedelta(days=1)).strftime("%Y-%m-%d")
        last_night = (datetime.now() - timedelta(days=1)).replace(hour=23, minute=59)
        B.state["lastRun"] = yday
        B.state["retry"] = {"day": yday, "tries": 1, "at": last_night.timestamp() - 1, "uids": ["plex:2"]}
        B.nightly(last_night)
        done()
        r = B.state.get("retry") or {}
        ok(B.state["lastRun"] == yday, f"a retry ending the next day: that day's run not used up ({B.state['lastRun']})")
        ok(r.get("day") == yday and r.get("tries") == 2, f"...and it's still last night's retry ({r})")
        sams = len(os.listdir(os.path.join(cfg["csv"], "Sam")))
        B.nightly(late)
        done()
        ok(B.state["lastRun"] == today and len(os.listdir(os.path.join(cfg["csv"], "Sam"))) > sams,
           "...so today's is made, for everyone")
        r = B.state.get("retry") or {}
        ok(r.get("day") == today and r.get("tries") == 1, f"...with its own retry for Pat ({r})")
        B.state.pop("retry", None)

        # a nightly run begun before midnight that ends after it is the night it began (2026-11-27): the new day's
        # run is still made. (The module's clock: "yesterday" as it begins, the real one once it has.)
        class Clock(datetime):
            begun = False

            @classmethod
            def now(cls, tz=None):
                if not cls.begun:
                    cls.begun = True
                    return last_night
                return datetime.now(tz)
        B.state["lastRun"] = "2000-01-01"
        pb.datetime = Clock
        try:
            B.run()
            while B.job:
                time.sleep(0.05)
        finally:
            pb.datetime = datetime
        ok(B.state["lastRun"] == yday, f"a nightly run ending after midnight is the night it began ({B.state['lastRun']})")
        B.state.pop("retry", None)

        # just one person, by hand: not the nightly mark
        B.state["lastRun"] = "2000-01-01"
        B.run(["plex:3"])
        while B.job:
            time.sleep(0.05)
        ok(B.state["lastRun"] == "2000-01-01", "one by hand doesn't count as the night's")

        # the nightly timing
        ran = []
        B.run = lambda uids=None: ran.append(uids) or True
        B.nightly(datetime(2026, 11, 8, 3, 59))
        ok(ran == [], "not before 4 am")
        B.nightly(datetime(2026, 11, 8, 4, 1))
        ok(ran == [None], "after 4 am: everyone")
        B.state["lastRun"] = "2026-11-08"
        B.nightly(datetime(2026, 11, 8, 22, 0))
        ok(len(ran) == 1, "once a day")
        cfg["on"] = False
        B.state["lastRun"] = "2026-11-07"
        B.nightly(datetime(2026, 11, 8, 5, 0))
        ok(len(ran) == 1, "not when turned off")

        # no folders: said so
        B2 = pb.Backups(os.path.join(d, "s2.json"), lambda: {"csv": "", "m3u": "", "on": True}, lambda: people, lambda u: px[u])
        try:
            B2.backup_person("owner", "Alex")
            ok(False, "no folders: refused")
        except pb.BackupError as e:
            ok("folders" in str(e), "no folders: refused, saying so")

        # (audit 2026-12-11, item 34) a title starting with an unbalanced " doesn't swallow the rows after it when
        # the backup is read back (Import, parsers.py)
        import parsers
        quoted = FakePlex({"Quotes": [t("31", '"Heroes', "Bowie", r"L:\Music\Bowie\Heroes.flac", "41"),
                                      t("32", "Second", "Band", r"L:\Music\Band\Second.flac", "42"),
                                      t("33", 'Mid "quote', "Band", r"L:\Music\Band\Third.flac", "43"),
                                      t("34", "Line\nbreak", "Band", r"L:\Music\Band\Fourth.flac", "44")]})
        px["plex:4"] = quoted
        B.backup_person("plex:4", "Quinn")
        qdir = os.path.join(cfg["csv"], "Quinn")
        name = next(n for n in os.listdir(qdir) if n.endswith("_Quotes.csv"))
        with open(os.path.join(qdir, name), "rb") as f:
            kind, got = parsers.parse_file(name, f.read())
        ok(kind == "backup-csv" and [e["title"] for e in got] == ['"Heroes', "Second", 'Mid "quote', "Line break"]
           and got[1]["file"] == r"L:\Music\Band\Second.flac" and got[1]["idHint"] == "32",
           f"a title starting with a quote doesn't swallow the rows after it ({kind}, {[e['title'] for e in got]})")
        # (review 2026-12-11 item 4) characters str.splitlines takes as line breaks (form feed, U+0085, U+2028/2029,
        # \x1c-\x1e, \x0b) in a title: written as spaces, and a file that has them (written elsewhere, UTF-8) is
        # still read one song a line
        odd = FakePlex({"Odd": [t("71", "Form\x0cFeed", "B", r"L:\o1.flac", "81"), t("72", "Next\u2028Line", "B", r"L:\o2.flac", "82"),
                                t("73", "Sep\x1cX", "B", r"L:\o3.flac", "83"), t("74", "Last", "B", r"L:\o4.flac", "84")]})
        px["plex:7"] = odd
        B.backup_person("plex:7", "Odette")
        for folder, ext in ((cfg["csv"], ".csv"), (cfg["m3u"], ".m3u")):
            fn = next(n for n in os.listdir(os.path.join(folder, "Odette")) if n.endswith(ext))
            with open(os.path.join(folder, "Odette", fn), "rb") as f:
                kind, got = parsers.parse_file(fn, f.read())
            ok([e["file"] for e in got] == [r"L:\o1.flac", r"L:\o2.flac", r"L:\o3.flac", r"L:\o4.flac"],
               f"{ext}: titles with form feed / U+2028 / \\x1c are one song each ({[e['title'] for e in got]})")
        utf8 = ("playlist_order,metadata_id,title,metadata_type,duration_ms,file_path\r\n"
                "1,71,Next\u2028Line,track,1000,L:\\o2.flac\r\n2,72,Form\x0cFeed\x85X,track,1000,L:\\o1.flac\r\n").encode("utf-8")
        kind, got = parsers.parse_file("u.csv", utf8)
        ok([(e["title"], e["file"]) for e in got] == [("Next\u2028Line", r"L:\o2.flac"), ("Form\x0cFeed\x85X", r"L:\o1.flac")],
           f"a UTF-8 backup CSV with those in a title: one song each ({[(e['title'], e['file']) for e in got]})")
        m3u = "#EXTM3U\n#EXTINF:-1,Next\u2028Line - B\nL:\\o2.flac\n#EXTINF:-1,Last - B\nL:\\o4.flac\n".encode("utf-8")
        kind, got = parsers.parse_file("u.m3u", m3u)
        ok([e["file"] for e in got] == [r"L:\o2.flac", r"L:\o4.flac"], f"...and an M3U ({[e['file'] for e in got]})")
        # a backup CSV written by hand with proper quoting is still read
        kind, got = parsers.parse_file("x.csv", b'playlist_order,metadata_id,title,metadata_type,duration_ms,file_path\r\n'
                                       b'1,9,"A, B",track,1000,"L:\\x, y.flac"\r\n2,10,C,track,1000,L:\\z.flac\r\n')
        ok([(e["title"], e["file"]) for e in got] == [("A, B", r"L:\x, y.flac"), ("C", r"L:\z.flac")],
           f"a properly quoted backup CSV is still read ({[(e['title'], e['file']) for e in got]})")

        # (item 34) one playlist that can't be backed up doesn't stop that person's others
        class OneBad(FakePlex):
            bad = True

            def playlist_items(self, pid):
                if self.bad and self.playlists()[int(pid)]["title"] == "Broken One":
                    raise RuntimeError("Plex failed on this playlist")
                return super().playlist_items(pid)
        px["plex:5"] = OneBad({"Good A": [t("51", "A", "X", r"L:\a.flac", "61")], "Broken One": [t("52", "B", "X", r"L:\b.flac", "62")],
                               "Good C": [t("53", "C", "X", r"L:\c.flac", "63")]})
        try:
            r = B.backup_person("plex:5", "Robin")
        except Exception as e:      # noqa: BLE001
            r = {"raised": repr(e)}
        ok(r.get("playlists") == 2 and [x["title"] for x in r.get("failed", [])] == ["Broken One"],
           f"one bad playlist: the others still backed up, the bad one listed ({r})")
        ok(len([n for n in os.listdir(os.path.join(cfg["csv"], "Robin")) if n.endswith(".csv")]) == 2, "...their files are there")
        people.append(("plex:5", "Robin"))
        B.state.pop("retry", None)
        pb.Backups.run(B, ["plex:5"], retry=True)     # (B.run was stood in for above)
        while B.job:
            time.sleep(0.05)
        rec = B.state["people"]["plex:5"]
        ok(not rec["ok"] and "Broken One" in rec.get("error", "") and "2 playlists backed up" in rec.get("error", ""),
           f"...and said in the person's last backup ({rec.get('error')})")
        robin = lambda: sorted(n for n in os.listdir(os.path.join(cfg["csv"], "Robin")) if n.endswith(".csv"))
        r = B.state.get("retry") or {}
        ok("plex:5" in (r.get("uids") or []) and r.get("lists", {}).get("plex:5") == ["1"],
           f"...tried again later, just the one that failed (review 2026-12-11 item 5: {r})")
        # (a Plex hiccup: it works on the next pass, and only it is backed up then - the others aren't copied twice)
        px["plex:5"].bad = False
        n_before = len(robin())
        pb.Backups.run(B, ["plex:5"], retry=True)
        while B.job:
            time.sleep(0.05)
        made = len(robin()) - n_before
        rec = B.state["people"]["plex:5"]
        ok(made == 1 and any(n.endswith("_Broken One.csv") for n in robin()),
           f"...the retry backs up the one that failed, and only it ({made} new file(s))")
        ok(rec["ok"] and rec["playlists"] == 3 and not rec.get("error"),
           f"...and the person's record is fine again, the night's 2 and this 1 ({rec})")
        ok("plex:5" not in ((B.state.get("retry") or {}).get("uids") or []), "...and not tried again after that")
        # (one that keeps failing: tried on each pass, the others still not copied again)
        px["plex:5"].bad = True
        B.state.pop("retry", None)
        pb.Backups.run(B, ["plex:5"], retry=True)
        while B.job:
            time.sleep(0.05)
        n_before = len(robin())
        pb.Backups.run(B, ["plex:5"], retry=True)
        while B.job:
            time.sleep(0.05)
        r = B.state.get("retry") or {}
        ok(len(robin()) == n_before and r.get("lists", {}).get("plex:5") == ["1"] and r.get("tries") == 2,
           f"...one that keeps failing is tried again on its own: nothing else copied again ({r})")
        px["plex:6"] = OneBad({"Broken One": [t("52", "B", "X", r"L:\b.flac", "62")]})
        try:
            B.backup_person("plex:6", "Sky")
            ok(False, "every playlist failing: the person's backup fails (and is retried as before)")
        except RuntimeError:
            ok(True, "every playlist failing: the person's backup fails (and is retried as before)")
    finally:
        shutil.rmtree(d, ignore_errors=True)
    print("\nALL OK" if not fails else f"\n{len(fails)} FAILED")
    return 1 if fails else 0


if __name__ == "__main__":
    sys.exit(main())
