r"""A YouTube Music video list goes over the library once an artist, not once a video (audit 18 Dec, Medium 11).
app.py's own ytv_marked, ytv_song_titles and mv_song_info with the real ytvideo.VideoDownloader; the library is a
stand-in whose artist_songs is counted (on the real one each call reads every track: 0.25 s over 67,000). No Plex,
no YouTube Music, nothing downloaded.

    python -I tests/check_ytvideo_scan.py B:/Projects/StormAmp
"""
import os
import sys
import tempfile
import types

HERE = os.path.dirname(os.path.abspath(__file__))
sys.path[:0] = [HERE, os.path.dirname(HERE)]
import _isolate  # noqa: E402  (a temp data folder, no real Plex: before app)
os.environ["PPE_PORT"] = str(_isolate.free_port())
import app  # noqa: E402
import ytvideo  # noqa: E402

fails = 0


def check(name, cond, extra=""):
    global fails
    fails += 0 if cond else 1
    print(f"{'PASS' if cond else 'FAIL'}  {name} {extra if not cond else ''}")


tmp = tempfile.mkdtemp(prefix="check-ytvscan-")
calls = []
app._lib["lib"] = {}
app.browser = lambda: types.SimpleNamespace(artist_by_key={"1": {"key": "1", "title": "Band"}, "2": {"key": "2", "title": "Other Act"}})


def counting(rk, name):
    calls.append(rk)
    return [{"title": f"Song {i} (Remastered)" if i % 7 == 0 else f"song {i}", "album": "LP", "year": 2000 + i % 5} for i in range(60)]


app.artist_songs = counting
mover = types.SimpleNamespace(artist_name=app.mv_artist_name, dest_dir=lambda vroot, n: os.path.join(tmp, "v", n),
                              videos_of=lambda n, where=None: [], existing=lambda n, t, same=None, have=None: None)   # (none here yet)
tools = types.SimpleNamespace(ytdlp=lambda: "x", deno=lambda: None)


def make(name, **k):
    d = ytvideo.VideoDownloader(os.path.join(tmp, name + ".json"), tools, lambda: {}, lambda: (None, os.path.join(tmp, "v")),
                                mover, lambda: None, song_title=app.ytv_song_title, log=lambda m: None, **k)
    d.start = lambda: None
    return d


vids = [{"id": "abcdefghi%02d" % i, "title": f"Band - Song {i} (Official Video)", "artist": "Band", "artists": ["Band"]} for i in range(60)]
vids += [{"id": "otheract0%02d" % i, "title": f"Other Act - Song {i}", "artist": "Other Act", "artists": ["Other Act"]} for i in range(10)]
vids += [{"id": "nolibrary%02d" % i, "title": f"Stranger - Tune {i}", "artist": "Stranger", "artists": ["Stranger"]} for i in range(5)]

# as it was: one lookup a video (song_title alone)
old = make("old")
before = old.mark([dict(v) for v in vids])
n_old = len(calls)
check("without the list's own lookup: the library is gone over once a video (what the audit found)", n_old == 70, str(n_old))

# as app.py now sets it up
app._ytv = make("new", song_titles=app.ytv_song_titles)
calls.clear()
out = app.ytv_marked([dict(v) for v in vids])
check("75 videos by 3 artists marked: the library gone over once for each library artist (2), not 70 times",
      sorted(calls) == ["1", "2"] and out["problem"] is None, f"{calls} {out['problem']}")
check("... and every video is marked exactly as before (titles, the library's spelling, had, duplicates)", out["videos"] == before)
check("... the library's own spelling of a song is still used", out["videos"][5]["clean"] == "song 5" and out["videos"][7]["clean"] == "Song 7",
      f"{out['videos'][5]['clean']!r} {out['videos'][7]['clean']!r}")
calls.clear()
r = app._ytv.request([dict(v) for v in vids], by="u", batch="Band")
check("Download All pressed: once for each library artist again", sorted(calls) == ["1", "2"], str(len(calls)))
r_old = old.request([dict(v) for v in vids], by="u", batch="Band")
check("... the same ones queued, filed under the same names", (r["queued"], r["already"], r["have"]) == (r_old["queued"], r_old["already"], r_old["have"])
      and {k: (s.get("title"), s.get("artist"), s.get("key")) for k, s in app._ytv.states.items()}
      == {k: (s.get("title"), s.get("artist"), s.get("key")) for k, s in old.states.items()}, f"{r['queued']} {r_old['queued']}")
calls.clear()
app.ytv_marked([dict(v) for v in vids[:3]])
app.ytv_marked([dict(v) for v in vids[:3]])
check("nothing is kept between lists (a library read again in between is seen): each list asks once", calls == ["1", "1"], str(calls))

print(f"\n{'ALL PASS' if not fails else f'{fails} FAILED'}")
sys.exit(1 if fails else 0)
