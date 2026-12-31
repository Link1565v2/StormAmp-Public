"""Offline: the TV icon in the song lists (4 Dec 2026), a song that has a music video. All stand-ins: no Plex, no real
folders, nothing of the owner's.

- videos.py: folder_artists (who a music videos folder names) and SongSet (each artist's songs with a video).
- app.py: mv_songs_build looks at the folder's artists through artist_videos (the same matching as Now Playing's),
  drops an artist gone from the library, keeps what it knew of one Plex couldn't answer for; mv_songs_now; one
  artist's change (_mv_songs_artist); the route is the signed-in GET /api/videos/songs, not /api/videos/<artist>.
- app.js mvTag/mvRk/mvPaint, run in node: a library song in the set gets the TV (with its label), others don't; a
  phone's song, a Tidal song and a book never; a Tidal/YouTube Music row by its library copy; a placeholder before
  the set is known, filled in (or left hidden) once it is.
- every web list named in the task calls mvTag; the TV pages (tv*.js) don't.

    python tests/check_mvsongs.py
"""
import json
import os
import re
import subprocess
import sys
import tempfile

HERE = os.path.dirname(os.path.abspath(__file__))
ROOT = os.path.dirname(HERE)
sys.path[:0] = [HERE, ROOT]
import _isolate  # noqa: E402,F401  (a temp data folder, no real Plex; before app)
os.environ["PPE_PORT"] = str(_isolate.free_port())
sys.stdout.reconfigure(encoding="utf-8", errors="replace")
import videos  # noqa: E402
import app  # noqa: E402

fails = 0


def check(name, cond, extra=""):
    global fails
    fails += 0 if cond else 1
    print(f"{'PASS' if cond else 'FAIL'}  {name} {'' if cond else extra}")


# ---------------------------------------------------------------- videos.py
got = videos.folder_artists([("AC DC", True), ("The All-American Rejects", True), ("Kiss - Psycho Circus (Official Video).mp4", False),
                             ("Linkin Park ft. Jay-Z - Numb Encore.mkv", False), ("notes.txt", False), ("NoDash.mp4", False),
                             ("Kiss - Detroit Rock City.nfo", False)])
check("folder_artists: folders, and a loose file's 'Artist - Song'", got == {"acdc", "theallamericanrejects", "kiss", "linkinpark"}, got)

ss = videos.SongSet()
ss.put("10", {"101": ["v"], "102": ["v"]})
ss.put(20, {"201": ["v"]})
check("SongSet: every artist's songs", ss.songs() == ["101", "102", "201"], ss.songs())
ss.put("10", {"103": ["v"]})
check("SongSet: an artist's put replaces theirs", ss.songs() == ["103", "201"], ss.songs())
ss.put("20", {})
check("SongSet: none left drops the artist", ss.artists() == {"10"}, ss.artists())
ss.for_server("A"); ss.put("10", {"1": []}); ss.for_server("A")
check("SongSet: the same server keeps them", ss.songs() == ["1"])
ss.for_server("B")
check("SongSet: another server starts again", ss.songs() == [] and ss.at == 0)

# ---------------------------------------------------------------- app.py, with stand-ins
vdir = tempfile.mkdtemp(prefix="mvsongs-check-")
for d in ("KISS", "AC DC", "Nobody Here"):
    os.makedirs(os.path.join(vdir, d))
open(os.path.join(vdir, "Linkin Park - Numb.mp4"), "w").close()


class FakeBrowser:
    artist_by_key = {"1": {"title": "Kiss"}, "2": {"title": "AC/DC"}, "3": {"title": "Linkin Park"}, "4": {"title": "Abba"}}


asked = []
answers = {"1": {"101": ["v1"], "102": ["v1"]}, "2": {}, "3": {"301": ["v3"]}}


def fake_artist_videos(px, rk):
    asked.append(rk)
    if rk == "3" and fake_artist_videos.down:
        raise app.PlexError("Plex is down (stand-in)")
    tr = answers.get(rk, {})
    return {"videos": [{"ratingKey": v} for l in tr.values() for v in l], "tracks": tr}


fake_artist_videos.down = False
app._lib["lib"] = {}
app.browser = lambda: FakeBrowser()
app._lib_artist_keys = lambda: {videos.key(a["title"]): {"key": rk, "title": a["title"]} for rk, a in FakeBrowser.artist_by_key.items()}
app.video_folder = lambda: {"plex": "/videos", "path": vdir, "ok": True}
app.owner_plex = lambda: object()
app.current_server_id = lambda: "server-1"
app.artist_videos = fake_artist_videos
app.mv_songs = videos.SongSet()

app.mv_songs_build()
check("build: asks only the folder's artists in the library (not Abba, not 'Nobody Here')", sorted(asked) == ["1", "2", "3"], asked)
now = app.mv_songs_now()
check("build: the songs with a video", now == {"songs": ["101", "102", "301"], "ready": True}, now)

# Only Songs With Videos (30 Dec 2026): the albums and artists those songs are on, and a search kept to them before its limits
from browse import Browser  # noqa: E402
ts = [{"ratingKey": str(5000 + i), "title": f"Tune {i}", "artist": "Many", "albumArtist": "Many", "artistKey": "7", "album": "Lots", "albumKey": "70",
       "track": i, "duration": 1000} for i in range(150)]
ts += [{"ratingKey": "101", "title": "Tune Zed", "artist": "Zed", "albumArtist": "Zed", "artistKey": "8", "album": "Zs", "albumKey": "80", "track": 1, "duration": 1000}]
B = Browser([{"key": "7", "title": "Many", "sort": "Many"}, {"key": "8", "title": "Zed", "sort": "Zed"}],
            [{"key": "70", "title": "Lots", "artist": "Many", "artistKey": "7"}, {"key": "80", "title": "Zs", "artist": "Zed", "artistKey": "8"}], ts)
was, app.browser = app.browser, lambda: B
check("where: the album and artist of the song with a video, no others", app.mv_songs_where() == {"albums": ["80"], "artists": ["8"]}, app.mv_songs_where())
s = B.search("tune", only=app._mv_only({"mv": ["1"]}))
check("search kept to songs with videos: found though it's past the first 100", [t["ratingKey"] for t in s["tracks"]] == ["101"] and s["totals"][2] == 1
      and "101" not in [t["ratingKey"] for t in B.search("tune")["tracks"]], s["totals"])
check("search without it: as before", app._mv_only({}) is None and B.search("tune")["totals"][2] == 151)
w = B.within("7", "tune", only=app._mv_only({"mv": ["1"]}))
check("an artist's own search: none of theirs has one", w["tracks"] == [] and w["totals"] == [0, 0] and B.within("7", "tune")["totals"][1] == 150, w["totals"])
app.browser = was

fake_artist_videos.down = True
answers["1"] = {"101": ["v1"]}
app.mv_songs_build()
check("build again: Plex not answering for one keeps what was known of them", app.mv_songs.songs() == ["101", "301"], app.mv_songs.songs())
fake_artist_videos.down = False

answers["4"] = {"401": ["v4"]}
app._mv_songs_artist("4")
check("one artist's change: theirs now (Abba's video, no folder)", "401" in app.mv_songs.songs())
del FakeBrowser.artist_by_key["4"]
app.mv_songs_build()
check("an artist gone from the library is dropped", "401" not in app.mv_songs.songs() and "4" not in app.mv_songs.artists(),
      app.mv_songs.songs())

# a server that can't see the folder (31 Dec 2026: the Linux one showed only artists already looked at)
FakeBrowser.artist_by_key["4"] = {"title": "Abba"}
app.video_folder = lambda: {"plex": "/videos", "path": "/videos", "ok": False}
real_key, app.artist_keys = app.artist_keys, lambda k: [str(k)]


def fresh():
    app.mv_songs, _ = videos.SongSet(), asked.clear()
    app._mv_all.update(server=None, at=0.0, have=set())


fresh(); app.mv_songs_build()
check("no folder: every artist asked, Abba's found", sorted(asked) == ["1", "2", "3", "4"] and "401" in app.mv_songs.songs(), asked)
asked.clear(); app.mv_songs_build()
check("no folder, again soon: only the artists with videos", sorted(asked) == ["1", "3", "4"], asked)
app._mv_all["at"] -= app.MV_SONGS_ALL_EVERY + 1
asked.clear(); app.mv_songs_build()
check("no folder, half a day on: every artist again", sorted(asked) == ["1", "2", "3", "4"], asked)
app.current_server_id = lambda: "server-2"
asked.clear(); app.mv_songs_build()
check("no folder, another Plex server: every artist again", len(asked) == 4, asked)
app.current_server_id = lambda: "server-1"

many = {str(k): {"title": f"Artist {k}"} for k in range(100, 140)}
FakeBrowser.artist_by_key, few = many, FakeBrowser.artist_by_key


def plex_down(px, rk):
    asked.append(rk)
    raise app.PlexError("down (stand-in)")


app.artist_videos = plex_down
fresh(); app.mv_songs_build()
check("no folder, Plex down: gives up after a few, and it's still to do", len(asked) == 5 and app._mv_all["at"] == 0, len(asked))
app.artist_videos, FakeBrowser.artist_by_key = fake_artist_videos, few

app.video_folder = lambda: {"plex": "/videos", "path": vdir, "ok": True}
fresh(); app.mv_songs_build()
check("the folder seen: only its artists, as before", sorted(asked) == ["1", "2", "3"], asked)
place, app.mv_place = app.mv_place, lambda: "alongside"
fresh(); app.mv_songs_build()
check("videos kept alongside the music: every artist, folder or not", len(asked) == 4, asked)
app.mv_place, app.artist_keys = place, real_key

asked.clear()
app.mv_songs.at = 0
app._lib["lib"] = None
check("library not loaded: nothing asked, not ready", app.mv_songs_now()["ready"] is False and not asked)
app._lib["lib"] = {}

routes = [(m, t, n) for m, t, n, *_ in app.API_ROUTES]
i_songs = next((i for i, r in enumerate(routes) if r[1] == "/api/videos/songs"), None)
i_artist = next((i for i, r in enumerate(routes) if r[2] == "_api_videos"), None)
check("route: GET /api/videos/songs, before /api/videos/<artist>", i_songs is not None and routes[i_songs][0] == "GET" and i_songs < i_artist)
check("route: not open, nor a party guest's, nor an API key's",
      "/api/videos/songs" not in app.OPEN_API and not any("/api/videos" in p for _, p in app.PARTY_GUEST)
      and not any("/api/videos" in p for s in app.API_KEY_PATHS.values() for _, p in s))

# ---------------------------------------------------------------- app.js mvTag, in node
src = open(os.path.join(ROOT, "static", "app.js"), encoding="utf-8").read()
m = re.search(r"\nconst MVS = .*?\n(?=// \(pollStatus)", src, re.S)
check("app.js: the TV icon's code found", bool(m))
js = r"""
const isTidal = (t) => !!t?.tidal, isBook = (t) => !!t?.book;
const store = {}; const localStorage = { getItem: (k) => store[k] ?? null, setItem: (k, v) => { store[k] = v; } };
class El { constructor(rk) { this.dataset = { mv: rk }; this.hidden = true; this.firstChild = null; this.attrs = {}; }
  set innerHTML(h) { this.html = h; this.firstChild = h ? {} : null; } setAttribute(k, v) { this.attrs[k] = v; } }
const els = [new El("101"), new El("999")];
const document = { querySelectorAll: () => els };
""" + (m.group(0) if m else "") + r"""
const out = {};
out.before = mvTag({ ratingKey: "101" });
MVS.set = new Set(["101", "301"]);
mvPaint();
out.paint = els.map((e) => ({ hidden: e.hidden, svg: !!e.html, label: e.attrs["aria-label"] || null }));
out.has = mvTag({ ratingKey: "101" });
out.hasNum = mvTag({ ratingKey: 101 });
out.not = mvTag({ ratingKey: "102" });
out.local = mvTag({ ratingKey: "101", local: true });
out.tidal = mvTag({ ratingKey: "101", tidal: true });
out.book = mvTag({ ratingKey: "101", book: true });
out.ext = mvTag({ ratingKey: "101", extOnly: true });
out.lib = mvTag({ tidal: true, lib: { ratingKey: "301" } });
out.none = mvTag(null) + mvTag({});
console.log(JSON.stringify(out));
"""
r = subprocess.run(["node", "-e", js], capture_output=True, text=True, encoding="utf-8")
try:
    o = json.loads(r.stdout.strip().splitlines()[-1])
except (ValueError, IndexError):
    o = {}
    check("node ran app.js's TV icon code", False, r.stderr[-800:])
if o:
    check("mvTag: before the set is known, a hidden placeholder", 'data-mv="101" hidden' in o["before"] and "<svg" not in o["before"], o["before"])
    check("mvPaint: the placeholder of a song with one shows its TV, labelled",
          o["paint"][0] == {"hidden": False, "svg": True, "label": "Has A Music Video"}, o["paint"])
    check("mvPaint: one without stays hidden", o["paint"][1]["hidden"] is True, o["paint"])
    check("mvTag: a song with one gets the TV, with its label and tooltip",
          "<svg" in o["has"] and 'aria-label="Has A Music Video"' in o["has"] and 'title="Has A Music Video"' in o["has"], o["has"])
    check("mvTag: a number ratingKey too", "<svg" in o["hasNum"])
    check("mvTag: a song without one gets nothing", o["not"] == "", o["not"])
    check("mvTag: a phone's own song never", o["local"] == "")
    check("mvTag: a Tidal song, a book, a service-only row never", o["tidal"] == o["book"] == o["ext"] == "")
    check("mvTag: a Tidal/YouTube Music row by its library copy", "<svg" in o["lib"])
    check("mvTag: nothing for nothing", o["none"] == "")

# ---------------------------------------------------------------- every web list calls it; the TV pages don't
need = {"app.js": 6, "player.js": 1, "remote.js": 1, "foryou.js": 1, "recent.js": 1, "party.js": 2, "local.js": 1,
        "tidal.js": 1, "ytmfind.js": 1}
for f, n in need.items():
    s = open(os.path.join(ROOT, "static", f), encoding="utf-8").read()
    c = len(re.findall(r"\bmvTag(?:If)?\(", s)) - (len(re.findall(r"function mvTag\(|const mvTagIf =", s)))
    check(f"{f}: its lists call mvTag ({n}+)", c >= n, c)
for f in os.listdir(os.path.join(ROOT, "static")):
    if f.startswith("tv") and f.endswith(".js"):
        check(f"{f}: no mvTag (the TV page has no lists' set)", "mvTag" not in open(os.path.join(ROOT, "static", f), encoding="utf-8").read())
css = open(os.path.join(ROOT, "static", "style.css"), encoding="utf-8").read()
check("style.css: the TV floats (the title doesn't move) and hides when hidden",
      re.search(r"\.mv-tag \{[^}]*float: right", css) and ".mv-tag[hidden] { display: none; }" in css)

print("all ok" if not fails else f"{fails} failed")
sys.exit(1 if fails else 0)
