r"""The year video's files and asks (audit 2026-12-11, finding 30), with stand-ins: no ffmpeg, no Plex, nothing written
outside a temporary data folder.
- A new video while the old one is being read (open on someone's screen, or being saved): on Windows the old file can't
  be replaced while it's open, and the new video was thrown away ("Couldn't make the video"). Now each is made under a
  name of its own and the .sig file points to it; the old one is taken away when it can be.
- ?y=0, 1960 or 9999: a 400 "Which year?", not a 500.

    python -I tests\check_yearvideo_files.py
"""
import os
import sys

HERE = os.path.dirname(os.path.abspath(__file__))
sys.path[:0] = [HERE, os.path.dirname(HERE)]
import _isolate  # noqa: E402,F401  (a temp data folder, no real Plex: tests/_isolate.py; before app)
os.environ["PPE_PORT"] = str(_isolate.free_port())
import app  # noqa: E402
from matcher import Library  # noqa: E402

fails = 0


def check(name, cond, extra=""):
    global fails
    fails += 0 if cond else 1
    print(f"{'PASS' if cond else 'FAIL'}  {name} {'' if cond else extra}")


UID, Y = "plex:9", 2026
os.makedirs(app.YV_DIR, exist_ok=True)
base = app._yv_name(UID, Y)

# an old-style one (made before: <base>.mp4 and a .sig with the signature only) is still found
with open(base + ".mp4", "wb") as f:
    f.write(b"old video")
with open(base + ".sig", "w", encoding="utf-8") as f:
    f.write("oldsig")
check("a video kept the old way is still found", app._yv_read(UID, Y) == ("oldsig", base + ".mp4")
      and app._yv_kept(UID, Y)[0] == "oldsig", app._yv_read(UID, Y))

# a new one made while the old one is open (being watched): kept, and pointed to
held = open(base + ".mp4", "rb")
new = f"{base}.0123abcd.mp4"
with open(new, "wb") as f:
    f.write(b"new video")
try:
    app._yv_switch(UID, Y, "newsig", new)
    switched = True
except OSError as e:
    switched = e
check("a new video while the old one is open: switched to, no error", switched is True, switched)
check("...the new one is the one kept and served", app._yv_read(UID, Y) == ("newsig", new)
      and open(app._yv_read(UID, Y)[1], "rb").read() == b"new video", app._yv_read(UID, Y))
check("...the open one is left be (on Windows it can't go while open)", os.path.exists(base + ".mp4") or os.name != "nt")
held.close()
newer = f"{base}.4567cdef.mp4"
with open(newer, "wb") as f:
    f.write(b"newer video")
app._yv_switch(UID, Y, "newersig", newer)
check("the next one made: the older ones gone once nothing holds them",
      not os.path.exists(base + ".mp4") and not os.path.exists(new) and os.path.exists(newer)
      and app._yv_read(UID, Y) == ("newersig", newer), os.listdir(app.YV_DIR))
with open(base + ".sig", "w", encoding="utf-8") as f:
    f.write("x ..\\..\\settings.json")
check("a .sig naming anything but a video of theirs isn't followed", app._yv_read(UID, Y) == ("x", base + ".mp4"))

# the year asked for, out of range: 400
app._lib.update(lib=Library([]), loadedAt=1)
app.fy_ready = lambda wait=15: True


def year(y):
    try:
        app.fy_year_for(UID, y)
        return 200
    except app.ApiError as e:
        return e.status
    except Exception as e:  # noqa: BLE001
        return f"500 ({type(e).__name__}: {e})"


got = {y: year(y) for y in ("0", "1960", "9999", "abc")}
check("?y=0, 1960, 9999 (and not a number): 400, not 500", all(v == 400 for v in got.values()), got)

print(f"\n{'ALL PASSED' if not fails else f'{fails} FAILED'}")
sys.exit(1 if fails else 0)
