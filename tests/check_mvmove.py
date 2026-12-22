"""Music video mover (mvmove.py), offline: stand-in music and music videos folders in a temp folder, small real videos
made by ffmpeg. Nothing here reaches Plex or Tidarr. Audit 2026-12-11: M4 (names with no a-z/0-9 collided), L1
(hand-picked moves skipped "still being written"), L2 (the last steps weren't repeatable; an .nfo written over).
Run: python tests\\check_mvmove.py"""
import os
import shutil
import subprocess
import sys
import tempfile
import time

sys.path.insert(0, os.path.dirname(os.path.dirname(os.path.abspath(__file__))))
import mvmove  # noqa: E402
import videos  # noqa: E402

fails = 0


def check(ok, what):
    global fails
    print(("ok   " if ok else "FAIL ") + what)
    if not ok:
        fails += 1


FF = mvmove.tool("ffmpeg")
if not FF or not mvmove.tool("ffprobe"):
    print("FAIL ffmpeg/ffprobe aren't installed here")
    sys.exit(1)
TMP = tempfile.mkdtemp(prefix="check-mvmove-")
M, V = os.path.join(TMP, "Music"), os.path.join(TMP, "Music Videos")
os.makedirs(M)
os.makedirs(V)
SAMPLE = os.path.join(TMP, "sample.mp4")
subprocess.run([FF, "-nostdin", "-v", "error", "-y", "-f", "lavfi", "-i", "testsrc=duration=6:size=64x48:rate=10",
                "-f", "lavfi", "-i", "sine=frequency=440:duration=6", "-c:v", "mpeg4", "-c:a", "aac", "-shortest", SAMPLE],
               check=True)
OLD = time.time() - 600


def video(*parts, old=True):
    p = os.path.join(M, *parts)
    os.makedirs(os.path.dirname(p), exist_ok=True)
    shutil.copyfile(SAMPLE, p)
    if old:
        os.utime(p, (OLD, OLD))
    return p


said = []
mv = mvmove.Mover(os.path.join(TMP, "mvdl.json"), lambda: ([M], V), lambda a: None, lambda a: None, log=said.append)

# ---- M4: keys in any script; an empty key matches nothing
check(mvmove.ukey("Кино") == "кино" and mvmove.ukey("東京事変") == "東京事変" and mvmove.ukey("!!!") == "",
      "key: letters in any script kept, a name with none is empty")
for n in ("Mötley Crüe", "AC/DC", "Guns N' Roses", "Simon & Garfunkel", "The 1975"):
    check(mvmove.ukey(n) == videos.key(n), f"key: {n!r} the same as before")
os.makedirs(os.path.join(V, "東京事変"))
os.makedirs(os.path.join(V, "Кино"))
check(mv.dest_dir(V, "КИНО") == os.path.join(V, "Кино"), "folder: the artist's own, in any letter case")
check(mv.dest_dir(V, "Аквариум") == os.path.join(V, "Аквариум"), "folder: another non-Latin artist gets their own, not another's")
check(mv.dest_dir(V, "!!!") == os.path.join(V, "!!!"), "folder: a name with no letters or digits never takes another's folder")
exp = {"111": {"title": "Звезда", "artist": "Кино", "at": time.time()}, "222": {"title": "!!!", "artist": "???", "at": time.time()}}
p_other = os.path.join(M, "東京事変", "[2004] 教育", "01 群青日和.ts")
check("tidal" not in mv._meta(p_other, M, exp), "expected: a non-Latin video isn't taken for another expected one")
p_q = os.path.join(M, "Someone", "[2001] x", "03 ...?.ts")
check("tidal" not in mv._meta(p_q, M, exp), "expected: a title with no letters or digits matches nothing")
p_kino = os.path.join(M, "Кино", "[1988] Группа крови", "05 Звезда.ts")
check(mv._meta(p_kino, M, exp).get("tidal") == "111", "expected: the right non-Latin video is still found")

# ---- L1: a hand-picked one still being written waits
fresh = video("Fresh Band", "Videos", "New One.mp4", old=False)
r = mv.run(paths=[fresh])
check(not r["moved"] and len(r["failed"]) == 1 and "still being written" in r["failed"][0]["error"] and os.path.isfile(fresh)
      and not os.path.exists(os.path.join(V, "Fresh Band")), "hand-picked: one changed in the last 90 s isn't moved")
check(fresh not in mv.state["failed"], "hand-picked: that isn't kept as a failure")
os.utime(fresh, (OLD, OLD))
r = mv.run(paths=[fresh])
check(len(r["moved"]) == 1 and not os.path.exists(fresh)
      and os.path.isfile(os.path.join(V, "Fresh Band", "Fresh Band - New One.mp4")), "hand-picked: moved once it's settled")

# ---- L2: stopped after the copy was put in place: the retry finishes it, no "(2)"
p2 = video("Crash Band", "Videos", "Again.mp4")
real_nfo = mv.write_nfo
calls = {"n": 0}


def nfo_fails(*a, **k):
    calls["n"] += 1
    raise OSError(28, "No space left on device")


mv.write_nfo = nfo_fails
r = mv.run(paths=[p2])
folder2 = os.path.join(V, "Crash Band")
check(calls["n"] == 1 and len(r["failed"]) == 1 and os.path.isfile(p2) and os.listdir(folder2) == ["Crash Band - Again.mp4"],
      "stopped part way: the copy in place, the original kept")
mv.write_nfo = real_nfo
mv2 = mvmove.Mover(os.path.join(TMP, "mvdl.json"), lambda: ([M], V), lambda a: None, lambda a: None, log=said.append)
r = mv2.run(paths=[p2])
check(len(r["moved"]) == 1 and not os.path.exists(p2)
      and sorted(os.listdir(folder2)) == ["Crash Band - Again.mp4", "Crash Band - Again.nfo"],
      "stopped part way: after a restart, the retry finishes the same move (no \"(2)\")")
check(not mv2.state.get("moving"), "stopped part way: nothing left noted as being moved")

# ---- L2: a forced move never writes over another video's .nfo of the same name
folder3 = os.path.join(V, "Nfo Band")
os.makedirs(folder3)
shutil.copyfile(SAMPLE, os.path.join(folder3, "Nfo Band - Song.mkv"))
with open(os.path.join(folder3, "Nfo Band - Song.nfo"), "w", encoding="utf-8") as f:
    f.write("keep me")
p3 = video("Nfo Band", "Videos", "Song.mp4")
r = mv2.run(paths=[p3])
check(len(r["moved"]) == 1 and r["moved"][0]["to"].endswith("Nfo Band - Song (2).mp4")
      and open(os.path.join(folder3, "Nfo Band - Song.nfo"), encoding="utf-8").read() == "keep me",
      "forced move: beside an .mkv and its .nfo of the same name, it's named (2) and their .nfo is left")

shutil.rmtree(TMP, ignore_errors=True)
print("FAILED" if fails else "all good", f"({fails} failed)" if fails else "")
sys.exit(1 if fails else 0)
