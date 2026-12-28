"""Rip CD, the server's half (ripcd.py, 18 Dec 2026): the disc IDs, looking a disc up (MusicBrainz by disc ID and by
table of contents, gnudb, a search by words), where a track goes in a music folder, the track's details checked, and
making each format with ffmpeg (when it's on this PC). Stand-ins only: MusicBrainz and gnudb are never asked, no
Plex, no CD. The grants (rip, rip.library, rip.folder) through app.grants_of and can_info.

  python tests/check_ripcd.py
"""
import json
import os
import subprocess
import sys
import tempfile

HERE = os.path.dirname(os.path.abspath(__file__))
sys.path[:0] = [HERE, os.path.dirname(HERE)]
import _isolate  # noqa: E402,F401  (a temp data folder, no real Plex: before app)
import infoproviders as ip  # noqa: E402
import mvmove  # noqa: E402
import ripcd  # noqa: E402

fails = []


def check(what, ok, got=None):
    print(("ok   " if ok else "FAIL ") + what + ("" if ok else f"  -> {got!r}"))
    if not ok:
        fails.append(what)


def raises(f, kind=ripcd.RipError):
    try:
        f()
    except kind as e:
        return str(e) or True
    return False


# ---- the disc IDs (MusicBrainz's own example, from its Disc ID Calculation page)
TOC = {"first": 1, "last": 6, "leadout": 95462, "offsets": [150, 15363, 32314, 46592, 63414, 80489]}
t = ripcd.check_toc(TOC)
check("MusicBrainz's example disc ID", ripcd.disc_id(t) == "49HHV7Eb8UKF3aQiNmu1GR8vKTY-", ripcd.disc_id(t))
check("freedb ID: digit sums, length, number of tracks", ripcd.freedb_id(t) == "3404f606", ripcd.freedb_id(t))
check("the toc MusicBrainz is asked with", ripcd.toc_param(t) == "1 6 95462 150 15363 32314 46592 63414 80489")
for bad, why in [({**TOC, "offsets": [150, 100, 32314, 46592, 63414, 80489]}, "out of order"),
                 ({**TOC, "last": 7}, "a track short"), ({**TOC, "leadout": 900000}, "too long for a CD"),
                 ({**TOC, "first": True}, "true isn't a number"), ({**TOC, "offsets": ["150"] * 6}, "text"), ("x", "not a toc")]:
    check(f"a table of contents that can't be a CD's is refused ({why})", raises(lambda: ripcd.check_toc(bad)))

# ---- MusicBrainz, by disc ID, then by table of contents
REL = {"id": "11111111-2222-3333-4444-555555555555", "title": "Kill 'Em All", "date": "1983-07-25", "country": "US",
       "artist-credit": [{"name": "Metallica", "artist": {"id": "65f4f0c5-ef9e-490c-aee3-909e7ae6b2ab"}}],
       "release-group": {"id": "aaaaaaaa-2222-3333-4444-555555555555", "first-release-date": "1983-07-25"},
       "label-info": [{"label": {"name": "Megaforce"}}], "cover-art-archive": {"front": True},
       "media": [{"position": 1, "format": "CD", "track-count": 2, "discs": [{"id": "otherdisc"}], "tracks": [
           {"position": 1, "title": "Wrong Disc", "length": 1000, "recording": {"id": "r0"}}, {"position": 2, "title": "X", "recording": {}}]},
                 {"position": 2, "format": "CD", "track-count": 6, "discs": [{"id": "49HHV7Eb8UKF3aQiNmu1GR8vKTY-"}], "tracks": [
           {"position": 1, "title": "Hit the Lights", "length": 257000, "recording": {"id": "rec-1", "title": "Hit the Lights"}},
           {"position": 2, "title": "The Four Horsemen", "length": 433000, "artist-credit": [{"name": "Metallica"}, {"name": "Guest", "joinphrase": ""}],
            "recording": {"id": "rec-2"}}]}]}
asked = []


def fake_get(pid, url, params=None, **k):
    asked.append((pid, url, dict(params or {})))
    if "/discid/" in url:
        return {"id": "49HHV7Eb8UKF3aQiNmu1GR8vKTY-", "releases": [REL]}
    raise AssertionError(url)


r = ripcd.lookup(TOC, get=fake_get, fetch=lambda u: (_ for _ in ()).throw(AssertionError("gnudb asked")))
check("by disc ID: asked with the disc ID and the toc", asked and asked[0][1].endswith("/discid/49HHV7Eb8UKF3aQiNmu1GR8vKTY-")
      and asked[0][2]["toc"] == ripcd.toc_param(t), asked)
check("by disc ID: only details MusicBrainz takes for a disc (media and discids are a 400)",
      set(asked[0][2]["inc"].split("+")) <= {"recordings", "artist-credits", "release-groups", "labels", "artists"}, asked[0][2])
rel = r["releases"][0] if r["releases"] else {}
check("by disc ID: the release, the disc that has that ID picked (disc 2 of 2)", r["how"] == "disc" and rel.get("disc") == 2 and rel.get("discs") == 2, rel)
check("by disc ID: its tracks, lengths and recordings", [x["title"] for x in rel.get("tracks", [])] == ["Hit the Lights", "The Four Horsemen"]
      and rel["tracks"][0]["secs"] == 257 and rel["tracks"][0]["recording"] == "rec-1", rel.get("tracks"))
check("by disc ID: year, label, artist, group, cover", rel.get("year") == 1983 and rel.get("label") == "Megaforce" and rel.get("artist") == "Metallica"
      and rel.get("group", "").startswith("aaaaaaaa") and rel.get("cover") is True, rel)
check("a track's own artists kept", rel["tracks"][1]["artist"] == "MetallicaGuest" or "Guest" in rel["tracks"][1]["artist"], rel["tracks"][1])


def fuzzy_get(pid, url, params=None, **k):
    return {"release-count": 1, "releases": [REL]}


r = ripcd.lookup(TOC, get=fuzzy_get)
check("by table of contents (no disc ID on MusicBrainz yet): the disc chosen by its number of tracks", r["how"] == "toc"
      and r["releases"][0]["disc"] == 2, r)

# ---- gnudb, when MusicBrainz has nothing
XMCD = "210 Found exact matches, list follows (until terminating `.')\nrock 3404f606 Metallica / Kill 'Em All\n.\n"
READ = "210 rock 3404f606\n# xmcd\nDTITLE=Metallica / Kill 'Em All\nDYEAR=1983\nDGENRE=Thrash\nTTITLE0=Hit the Lights\nTTITLE1=The Four \nTTITLE1=Horsemen\nTTITLE2=Guest / Jump in the Fire\n.\n"
urls = []


def fake_fetch(u):
    urls.append(u)
    return XMCD if "query" in u else READ


def nothing(pid, url, params=None, **k):
    raise ip.LookupError_("MusicBrainz: HTTP 404")


r = ripcd.lookup(TOC, get=nothing, fetch=fake_fetch)
g = r["releases"][0] if r["releases"] else {}
check("MusicBrainz without it: gnudb asked", r["how"] == "gnudb" and g.get("title") == "Kill 'Em All" and g.get("artist") == "Metallica", r)
check("gnudb: titles (one over two lines joined), a track's own artist, the year", [x["title"] for x in g.get("tracks", [])] == ["Hit the Lights", "The Four Horsemen", "Jump in the Fire"]
      and g["tracks"][2]["artist"] == "Guest" and g["year"] == 1983, g.get("tracks"))
check("gnudb: asked by the freedb ID, with no one's email in hello", urls and "3404f606" in urls[0] and "@" not in urls[0] and "hello=stormamp" in urls[0], urls[:1])
r = ripcd.lookup(TOC, get=nothing, fetch=lambda u: "202 No match\n")
check("nothing anywhere: no releases, no fuss", r["releases"] == [] and r["how"] is None, r)


# ---- a search for close matches (28 Dec 2026): one question, closest first; tracks only for the one picked
ID = "0000000%d-2222-3333-4444-555555555555"
credit = lambda n: [{"name": n, "joinphrase": ""}]
HITS = [{"id": ID % 1, "title": "Kill 'Em All", "artist-credit": credit("Metallica"), "date": "1983", "media": [{"format": '12" Vinyl', "track-count": 6}]},
        {"id": ID % 2, "title": "Something Else", "artist-credit": credit("Nobody"), "media": [{"format": "CD", "track-count": 6}]},
        {"id": ID % 3, "title": "Kill \u2019Em All", "artist-credit": credit("Metallica"), "date": "1988", "country": "US", "media": [{"format": "CD", "track-count": 6}],
         "label-info": [{"label": {"name": "Elektra"}}]},
        {"id": ID % 4, "title": "Kill 'Em All", "artist-credit": credit("Metallica"), "media": [{"format": "CD", "track-count": 12}]},
        {"id": "not-an-id", "title": "Kill 'Em All", "media": []}, {"id": ID % 5}]


def search_get(pid, url, params=None, **k):
    asked.append((pid, url, dict(params or {})))
    return {"releases": HITS} if url.endswith("/release") else REL


asked.clear()
r = ripcd.close_matches("Metalica", "Kill Em All", 6, get=search_get)
check("close matches: one question only; a bad id left out", len(asked) == 1 and len(r) == 5, asked)
check("...closest first, a CD before vinyl as close, the wrong number of tracks after, another album last but one with nothing",
      [x["id"][7] for x in r] == ["3", "1", "4", "2", "5"] and r[0]["match"] > 90 > r[3]["match"], [(x["id"][7], x["match"]) for x in r])
check("...with what tells pressings apart", (r[0]["year"], r[0]["country"], r[0]["label"], r[0]["format"], r[0]["counts"]) == (1988, "US", "Elektra", "CD", [6]), r[0])
q = asked[0][2]["query"]
check("...misspellings allowed, the number of tracks a hint and not a must", "metalica~" in q and "tracksmedium:6^2" in q and "[1 TO 99]" in q, q)
asked.clear()
ripcd.close_matches('a") OR id:*', "", None, get=search_get)
check("...the artist alone will do, and typed marks don't reach the search", asked[0][2]["query"] == "artist:(a OR or OR id)", asked)
check("...nothing typed: refused, nobody asked", raises(lambda: ripcd.close_matches(" ", "?!", 6, get=search_get)) and len(asked) == 1)
asked.clear()
r = ripcd.release(REL["id"], TOC, get=search_get)
check("the one picked: its tracks, asked for by its id", r["id"] == REL["id"] and len(r["tracks"]) > 0 and asked[0][1].endswith("/release/" + REL["id"]), asked)
check("...anything but a MusicBrainz id refused", raises(lambda: ripcd.release("../artist/x", TOC, get=search_get)) and raises(lambda: ripcd.release(None, TOC, get=search_get)) and len(asked) == 1)

# ---- (28 Dec 2026) one track by itself, for a mixtape
def rec(n, title, who, ms, **k):
    return {"id": f"{n:08d}-2222-3333-4444-555555555555", "title": title, "length": ms, "artist-credit": [{"name": who, "artist": {"name": who}}], **k}


RECS = [rec(1, "Sandstorm (Live)", "Darude", 400000), rec(2, "Sandstorm", "Darude", 225000, releases=[{"title": "Hits", "status": "Official", "release-group": {"primary-type": "Album", "secondary-types": ["Compilation"]}},
        {"title": "Before the Storm", "status": "Official", "release-group": {"primary-type": "Album"}}], **{"first-release-date": "2000-01-01"}),
        rec(3, "Sandstorm", "Darude", 226000), rec(4, "Sandstorm", "Somebody Else", 226000), rec(5, "Sandstorm", "Darude", None), rec(6, "Sandstorm", "Darude", 226000, video=True), {"id": "../x", "title": "Sandstorm"}]


def rec_get(pid, url, params=None, **k):
    asked.append((pid, url, params))
    return {"recordings": RECS}


asked.clear()
r = ripcd.track_matches("Sandstrom", "Darude", 226.4, get=rec_get)
check("one track: closest first; the same one again, videos and bad ids left out", [int(x["id"][:8]) for x in r] == [2, 5, 1, 4] and len(asked) == 1 and asked[0][1].endswith("/recording"), [(x["id"][:8], x["match"]) for x in r])
check("...with an album it's on rather than a compilation, its year and length", (r[0]["album"], r[0]["year"], r[0]["secs"], r[1]["secs"]) == ("Before the Storm", 2000, 225, None), r[0])
q = asked[0][2]["query"]
check("...misspellings allowed, the length only a hint", "sandstrom~" in q and q.startswith("+(") and "dur:[222400 TO 230400]^2" in q, q)
asked.clear()
ripcd.track_matches("", 'a") OR rid:*', None, get=rec_get)
check("...the artist alone will do, and typed marks don't reach the search", asked[0][2]["query"] == "artist:(a OR or OR rid)" or '"' not in asked[0][2]["query"], asked)
check("...nothing typed: refused, nobody asked", raises(lambda: ripcd.track_matches("?", " ", 200, get=rec_get)) and len(asked) == 1)

# ---- MusicBrainz slow or busy (28 Dec 2026): asked again till the time's up, then said in words
def slow(fails_first, again=True):
    clock, tries = [0.0], []

    def get(pid, url, params=None, timeout=None, **k):
        tries.append(timeout)
        clock[0] += 10
        if len(tries) <= fails_first:
            raise ip.LookupError_("busy", again=again)
        return "got it"
    ask = ripcd.patient(get, 75, now=lambda: clock[0], sleep=lambda s: clock.__setitem__(0, clock[0] + s))
    try:
        return ask("musicbrainz", "u"), tries, clock[0]
    except ip.LookupError_ as e:
        return str(e), tries, clock[0]


got = slow(3)
check("busy three times, then answers: found", got[0] == "got it" and len(got[1]) == 4 and got[1][0] == 25, got)
got = slow(99)
check("never answers: given up on in good time", got[0] == "busy" and 3 < len(got[1]) < 10 and got[2] <= 85, got)
got = slow(99, again=False)
check("a plain no (404): asked once", len(got[1]) == 1, got)
real_open = ip.urllib.request.urlopen


def opens(err):
    def f(req, timeout=None):
        raise err
    return f


for err, want, again in [(ip.urllib.error.URLError(TimeoutError("_ssl.c:1015: The handshake operation timed out")), "took too long to answer", True),
                         (TimeoutError("The read operation timed out"), "took too long to answer", True),
                         (ip.urllib.error.HTTPError("u", 503, "busy", {}, None), "too busy", True),
                         (ip.urllib.error.HTTPError("u", 404, "no", {}, None), "HTTP 404", False)]:
    ip.urllib.request.urlopen = opens(err)
    try:
        ip._get("musicbrainz", "https://musicbrainz.org/x")
        e = None
    except ip.LookupError_ as ex:
        e = ex
    check(f"MusicBrainz {want}: said in words, asked again: {again}", e and want in str(e) and "_ssl" not in str(e) and e.again is again, e)
ip.urllib.request.urlopen = real_open
# ---- a cover of the person's own
import base64  # noqa: E402
JPG = b"\xff\xd8\xff\xe0" + b"x" * 50
check("own cover: a JPEG or PNG taken, by what it is", ripcd.own_cover(base64.b64encode(JPG).decode()) == (JPG, "image/jpeg")
      and ripcd.own_cover(base64.b64encode(b"\x89PNG\r\n\x1a\nzz").decode())[1] == "image/png")
check("own cover: anything else, or a broken send, refused", raises(lambda: ripcd.own_cover(base64.b64encode(b"<svg>").decode())) and raises(lambda: ripcd.own_cover("!!"))
      and raises(lambda: ripcd.own_cover(None)))
check("own cover: too big refused", raises(lambda: ripcd.own_cover(base64.b64encode(JPG + b"x" * ripcd.OWN_LIMIT).decode())))

# ---- a track's details, and where it goes
m = lambda **k: json.dumps({"albumArtist": "AC/DC", "album": "Back: In Black?", "year": 1980, "number": 3, "title": "Hells Bells", "format": "flac", **k})
d = ripcd.meta_of(m())
root = os.path.join(tempfile.gettempdir(), "Music")
check("in the library: Album Artist\\[Year] Album\\NN. Title", ripcd.place(root, d) == os.path.join(root, "AC_DC", "[1980] Back_ In Black_", "03. Hells Bells.flac"),
      ripcd.place(root, d))
d2 = ripcd.meta_of(m(disc=2, discs=2, format="mp3-v0"))
check("a set of discs: D-NN. Title", os.path.basename(ripcd.place(root, d2)) == "2-03. Hells Bells.mp3", ripcd.place(root, d2))
d3 = ripcd.meta_of(m(album="..\\..\\Windows", albumArtist="..", year="1980\\.."))
p3 = ripcd.place(root, d3)
check("details that try to climb out stay inside the music folder", os.path.normpath(p3).startswith(os.path.normpath(root) + os.sep), p3)
check("a bogus year is no year", ripcd.meta_of(m(year="../99"))["year"] is None)
check("an unknown format is refused", raises(lambda: ripcd.meta_of(m(format="exe"))))
check("a track needs a number", raises(lambda: ripcd.meta_of(m(number=0))))
check("a number that's true isn't one", raises(lambda: ripcd.meta_of(m(number=True))))
check("not JSON is refused", raises(lambda: ripcd.meta_of("{")))
check("a list in place of text names nothing", ripcd.meta_of(m(album=["x"]))["album"] == "")

# ---- making each format (ffmpeg on this PC: the formats the server makes)
ff = mvmove.tool("ffmpeg")
probe = mvmove.tool("ffprobe")
if not ff or not probe:
    print("skip formats: no ffmpeg/ffprobe on this PC")
else:
    with tempfile.TemporaryDirectory(prefix="stormamp-ripcheck-") as tmp:
        src = os.path.join(tmp, "in.flac")
        pic = os.path.join(tmp, "c.jpg")
        subprocess.run([ff, "-v", "error", "-f", "lavfi", "-i", "color=c=red:s=64x64:d=1", "-frames:v", "1", pic], check=True)
        subprocess.run([ff, "-v", "error", "-f", "lavfi", "-i", "sine=f=440:d=2:sample_rate=44100", "-ac", "2", "-i", pic,
                        "-map", "0:a", "-map", "1:v", "-c:v", "copy", "-disposition:v", "attached_pic", "-sample_fmt", "s16",
                        "-metadata", "title=Hells Bells", "-metadata", "album=Back in Black", "-metadata", "track=3", src], check=True)

        def tags(f):
            out = subprocess.run([probe, "-v", "error", "-show_entries", "format_tags:stream=codec_name,codec_type:stream_tags", "-of", "json", f],
                                 capture_output=True, text=True).stdout
            j = json.loads(out)
            tg = {k.lower(): v for k, v in (j.get("format", {}).get("tags") or {}).items()}
            for s in j.get("streams", []):
                tg.update({k.lower(): v for k, v in (s.get("tags") or {}).items()})
            return tg, [(s["codec_type"], s["codec_name"]) for s in j.get("streams", [])]
        want = {"alac": "alac", "mp3-320": "mp3", "mp3-v0": "mp3", "aac-256": "aac", "opus-192": "opus", "wav": "pcm_s16le", "flac": "flac"}
        for fmt, codec in want.items():
            dest = os.path.join(tmp, "out", f"{fmt}.{ripcd.FORMATS[fmt][1]}")
            try:
                ripcd.convert(ff, src, dest, fmt)
                tg, streams = tags(dest)
                ok = ("audio", codec) in streams and (fmt == "wav" or tg.get("title") == "Hells Bells")
                cover = fmt in ("alac", "mp3-320", "aac-256", "flac") and any(s[0] == "video" for s in streams)
                check(f"{fmt}: made by ffmpeg, tags carried" + (", cover too" if fmt in ("alac", "mp3-320", "aac-256", "flac") else ""),
                      ok and (cover or fmt not in ("alac", "mp3-320", "aac-256", "flac")), (streams, tg))
            except ripcd.RipError as e:
                check(f"{fmt}: made by ffmpeg", False, str(e))
        # (28 Dec) a better read of a track taking its own file's place: only that file, only as the rip left it
        own, new = os.path.join(tmp, "out", "own.flac"), os.path.join(tmp, "new.flac")
        ripcd.convert(ff, src, own, "flac")
        left = ripcd.stamp(own)
        with open(src, "rb") as f, open(new, "wb") as g:
            g.write(f.read() + b"NEW")
        ripcd.convert(ff, new, own, "flac", over=left)
        check("a better read replaces the rip's own file", open(own, "rb").read().endswith(b"NEW"))
        with open(own, "ab") as f:
            f.write(b"mine")
        check("one changed since is left", raises(lambda: ripcd.convert(ff, src, own, "flac", over=left)) and open(own, "rb").read().endswith(b"mine"))
        check("no .part left by either", not [n for n in os.listdir(os.path.join(tmp, "out")) if n.endswith(".part")])
        os.remove(own)
        ripcd.convert(ff, src, own, "flac", over=left)
        check("one deleted since is simply made", os.path.exists(own))
        e = raises(lambda: ripcd.convert(ff, src, os.path.join(tmp, "out", "flac.flac"), "flac"))
        check("a file already there is never replaced (409)", e and "there already" in str(e), e)
        check("nothing half-made left behind", not [f for f in os.listdir(os.path.join(tmp, "out")) if f.endswith(".part")])
        check("no ffmpeg: only FLAC", raises(lambda: ripcd.convert(None, src, os.path.join(tmp, "out", "x.mp3"), "mp3-320")))
        folder = os.path.join(tmp, "out")
        ripcd.keep_cover(folder, b"\xff\xd8jpeg")
        ripcd.keep_cover(folder, b"\xff\xd8other")
        with open(os.path.join(folder, "cover.jpg"), "rb") as f:
            check("cover.jpg kept once, never replaced", f.read() == b"\xff\xd8jpeg")

# ---- AccurateRip (stand-ins: accuraterip.com is never asked)
check("AccurateRip path: whipper's Ladyhawke test (checked against EAC)",
      ripcd.ar_path(12, "0013bd5a", "00b8d489", "c60af50d") == "a/5/d/dBAR-012-0013bd5a-00b8d489-c60af50d.bin")
check("AccurateRip: IDs that aren't 8 hex digits are refused", raises(lambda: ripcd.ar_path(12, "0013bd5a/..", "00b8d489", "c60af50d"))
      and raises(lambda: ripcd.ar_path(0, "0013bd5a", "00b8d489", "c60af50d")) and raises(lambda: ripcd.ar_path(True, "0013bd5a", "00b8d489", "c60af50d")))


def dbar(n, ids, rows):
    out = bytes([n]) + b"".join(int(x, 16).to_bytes(4, "little") for x in ids)
    for conf, crc in rows:
        out += bytes([conf]) + int(crc, 16).to_bytes(4, "little") + b"\0\0\0\0"
    return out


IDS = ("0000f21c", "00027ef8", "05021002")
# (the values whipper's own test reads from its sample entry dBAR-002-0000f21c-00027ef8-05021002.bin: v1 answer, then v2)
BIN = dbar(2, IDS, [(12, "284fc705"), (20, "9cc1f32e")]) + dbar(2, IDS, [(7, "dc77f9ab"), (7, "dd97d2c3")])
got = ripcd.parse_dbar(BIN)
check("AccurateRip entry: both answers read", len(got) == 2 and got[0]["conf"] == [12, 20] and got[0]["crc"] == ["284fc705", "9cc1f32e"]
      and got[1]["crc"] == ["dc77f9ab", "dd97d2c3"] and got[1]["id1"] == "0000f21c" and got[1]["cddb"] == "05021002", got)
check("AccurateRip entry: an answer for another number of tracks left out", len(ripcd.parse_dbar(BIN + dbar(3, IDS, [(1, "1"), (1, "2"), (1, "3")]), 2)) == 2)
check("AccurateRip entry: a cut-off end is ignored, not a crash", len(ripcd.parse_dbar(BIN + BIN[:20])) == 2)
asked = []
r = ripcd.accuraterip(2, *IDS, fetch=lambda u: asked.append(u) or BIN)
check("AccurateRip: found, from accuraterip.com's path for the disc", r["found"] and len(r["responses"]) == 2
      and asked == ["http://www.accuraterip.com/accuraterip/c/1/2/dBAR-002-0000f21c-00027ef8-05021002.bin"], (r, asked))
r = ripcd.accuraterip(2, *IDS, fetch=lambda u: None)
check("AccurateRip: a disc it hasn't got is not found (not a fault)", r["found"] is False and r["responses"] == [], r)


def ar_ref(x, pos, count):
    # (the AccurateRip reference loop, word for word: the app's AccurateRip.Checksums must give the same; rip-selftest checks these numbers)
    n = len(x)
    a = 5 * 588 if pos == 1 else 0
    b = n - 5 * 588 if pos == count else n
    v1 = v2 = 0
    for i, v in enumerate(x):
        m = i + 1
        if a <= m <= b:
            p = v * m
            v1 = (v1 + p) & 0xffffffff
            v2 = (v2 + (p & 0xffffffff) + (p >> 32)) & 0xffffffff
    return "%08X %08X" % (v1, v2)


X = [(i * 2654435761 + 12345) & 0xffffffff for i in range(10000)]
check("AccurateRip checksums: the numbers rip-selftest expects", [ar_ref(X, *pc) for pc in [(1, 3), (2, 3), (3, 3), (1, 1)]]
      == ["8C888B46 8DE4F7B8", "7134E518 72B2460D", "18D84926 19966D54", "342BEF54 34C91EFF"])

# the drive list (written as accuraterip.com's page writes it: maker padded, " - ", model; [Purged] ones; a model twice)
ROW = ('<tr>\n<td bgcolor="#F4F4F4"><font face="Arial" size="2">{}</font></td>\n<td align="center" bgcolor="#F4F4F4"><font face="Arial" size="2">{}</font></td>\n'
       '<td align="center" bgcolor="#F4F4F4"><font face="Arial" size="2">{}</font></td>\n<td align="center" bgcolor="#F4F4F4"><font face="Arial" size="2">100%</font></td>\n</tr>\n')
PAGE = "<table>" + "".join(ROW.format(*r) for r in [
    ("ASUS     - DRW-24F1MT", "+6", "291"), ("ASUS     - DRW-24F1MT", "+12", "3"), ("PIONEER  - BD-RW   BDR-XD07", "+667", "517"),
    ("HL-DT-ST - DVDRAM GH24NSD1", "+6", "800"), ("CREATIVE - CD5233E", "-472", "4"), ("- CRW-5232AS", "-582", "1"), ("M&amp;S      - X1", "0", "2"),
]) + '<tr>\n<td><font face="Arial" size="2">ASUS - SBC-06D2X-U</font></td>\n<td align="center"><font face="Arial" size="2">[Purged]</font></td>\n</tr>\n' \
    + "".join(ROW.format(f"FILLER   - MODEL{i}", "+1", "1") for i in range(60)) + "</table>"
d = ripcd.parse_drive_offsets(PAGE)
check("drive list: maker and model run together, the one more people sent in kept", d.get("ASUSDRW-24F1MT", [None])[0] == 6 and d["ASUSDRW-24F1MT"][1] == 291, d.get("ASUSDRW-24F1MT"))
check("drive list: spaces inside a model, negative offsets, & in a name", d["PIONEERBD-RWBDR-XD07"][0] == 667 and d["CREATIVECD5233E"][0] == -472 and d["M&SX1"][0] == 0)
check("drive list: [Purged] and nameless ones left out", "ASUSSBC-06D2X-U" not in d and not any(k.startswith("-") or k == "CRW-5232AS" for k in d))
with tempfile.TemporaryDirectory() as td:
    cache = os.path.join(td, "drives.json")
    calls = []
    fetch = lambda u: calls.append(u) or PAGE.encode("cp1252")
    got = ripcd.drive_offset("ASUS DRW-24F1MT", cache, fetch, now=1000)
    check("drive offset: as Windows names it (maker, model)", got == {"found": True, "offset": 6, "count": 291, "name": "ASUS DRW-24F1MT"}, got)
    got = ripcd.drive_offset("HL-DT-ST DVDRAM  GH24NSD1", cache, fetch, now=2000)
    check("drive offset: the list kept, not fetched again", got["offset"] == 6 and calls == [ripcd.AR_DRIVES], calls)
    check("drive offset: one not in the list", ripcd.drive_offset("NOBODY X", cache, fetch, now=3000) == {"found": False})
    ripcd.drive_offset("ASUS DRW-24F1MT", cache, fetch, now=1000 + 31 * 86400)
    check("drive offset: fetched again after a month", len(calls) == 2, calls)
    check("drive offset: a list that didn't read right isn't kept", raises(lambda: ripcd.drive_offset("ASUS DRW-24F1MT", os.path.join(td, "x.json"), lambda u: b"<html>nope</html>"), ip.LookupError_)
          and not os.path.exists(os.path.join(td, "x.json")))
    check("drive offset: no model, nothing asked", ripcd.drive_offset("", cache, lambda u: 1 / 0) == {"found": False})

# ---- the grants (app.py)
import app  # noqa: E402
from auth import OWNER  # noqa: E402

app.users.name = lambda uid: "Friend"
for given, want in [(["rip.library", "rip.folder"], set()), (["rip"], {"rip"}), (["rip", "rip.folder"], {"rip", "rip.folder"})]:
    app.auth.settings["grants"] = {"friend": given}
    got = app.grants_of("friend") & {"rip", "rip.library", "rip.folder"}
    check(f"grants {given} -> {sorted(want)}", got == want, got)
app.auth.settings["grants"] = {"friend": ["rip"]}
c = app.can_info("friend")
check("Rip CDs alone, nowhere to rip to: the app offers nothing", c["rip"] is False and not c["ripLibrary"] and not c["ripFolder"], c)
app.auth.settings["grants"] = {"friend": ["rip", "rip.library"]}
c = app.can_info("friend")
check("Rip CDs + Rip To Library: offered, library only", c["rip"] and c["ripLibrary"] and not c["ripFolder"], c)
c = app.can_info(OWNER)
check("the owner: everything", c["rip"] and c["ripLibrary"] and c["ripFolder"], c)
app.auth.settings["grants"] = None

print("\n" + ("all ok" if not fails else f"{len(fails)} failed"))
sys.exit(1 if fails else 0)
