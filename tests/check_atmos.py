"""atmosconv.py on made-up files (nothing of the music folder's): Dolby Digital Plus 5.1 .m4a
files made here by ffmpeg, with tags and a cover; an AAC one; a file that only says AC-4; one
with its .flac there already; one just written. Run: python tests\\check_atmos.py
(The originals it converts go to the Recycle Bin, from a folder in %TEMP%.)"""
import os
import shutil
import subprocess
import sys
import tempfile
import time

sys.path.insert(0, os.path.dirname(os.path.dirname(os.path.abspath(__file__))))
import atmosconv  # noqa: E402
from mvmove import tool  # noqa: E402

FF = tool("ffmpeg")
fails = 0


def check(ok, what):
    global fails
    print(("ok   " if ok else "FAIL ") + what)
    if not ok:
        fails += 1


def make(path, codec="eac3", seconds=8, title="Song One", cover=True, level=1.0):
    os.makedirs(os.path.dirname(path), exist_ok=True)
    # 5.1 tones (L, R, C, LFE, Ls, Rs), and a cover; `level` scales them all (a quiet Atmos mix)
    v = lambda a: f"{a * level:.5f}"
    args = [FF, "-nostdin", "-v", "error", "-y", "-f", "lavfi", "-i",
            f"aevalsrc={v(.5)}*sin(440*2*PI*t)|{v(.5)}*sin(660*2*PI*t)|{v(.3)}*sin(550*2*PI*t)|{v(.1)}*sin(60*2*PI*t)|{v(.2)}*sin(880*2*PI*t)|{v(.2)}*sin(990*2*PI*t)"
            f":c=5.1:s=48000:d={seconds}"]
    if cover:
        args += ["-f", "lavfi", "-i", "color=c=red:s=64x64:d=0.04"]
    args += ["-map", "0:a"]
    if cover:
        args += ["-map", "1:v", "-c:v", "mjpeg", "-pix_fmt", "yuvj420p", "-disposition:v", "attached_pic"]
    args += ["-c:a", codec, "-b:a", "384k" if codec == "eac3" else "256k",
             "-metadata", f"title={title}", "-metadata", "artist=Test Artist", "-metadata", "album=Test Album",
             "-metadata", "track=1", "-f", "mp4", path]
    r = subprocess.run(args, capture_output=True)
    if r.returncode:
        raise SystemExit("couldn't make a test file: " + r.stderr.decode("utf-8", "replace")[-400:])
    old = time.time() - 600                 # (as if Tidarr finished with it 10 minutes ago)
    os.utime(path, (old, old))


root = tempfile.mkdtemp(prefix="atmos-check-")
try:
    lib = os.path.join(root, "Music")
    a1 = os.path.join(lib, "Test Artist", "Atmos Album", "01 - Song One.m4a")
    a2 = os.path.join(lib, "Test Artist", "Atmos Album", "02 - Song Two.m4a")
    aac = os.path.join(lib, "Test Artist", "Stereo Album", "01 - Plain.m4a")
    ac4 = os.path.join(lib, "Other", "AC4 Album", "01 - Fake AC4.m4a")
    twin = os.path.join(lib, "Other", "Twin", "01 - Twin.m4a")
    fresh = os.path.join(lib, "Fresh", "New", "01 - Fresh.m4a")
    make(a1)
    make(a2, title="Song Two", cover=False)
    make(aac, codec="aac")
    os.makedirs(os.path.dirname(ac4))
    with open(ac4, "wb") as f:                # (an AC-4 sample description, but not a real file)
        f.write(b"\0\0\0\x20ftypM4A " + b"\0" * 64 + b"\0\0\0\x60stsd" + b"\0\0\0\0" + b"\0\0\0\x01" + b"\0\0\0\x50ac-4" + b"\0" * 2000)
    old = time.time() - 600
    os.utime(ac4, (old, old))
    make(twin)
    with open(os.path.splitext(twin)[0] + ".flac", "wb") as f:
        f.write(b"fLaC already here")
    os.utime(os.path.splitext(twin)[0] + ".flac", (time.time() - 600, time.time() - 600))
    make(fresh)
    now = time.time()
    os.utime(fresh, (now, now))               # (just written: Tidarr may still be at it)

    check(atmosconv.peek(a1) == "eac3", "peek finds E-AC-3")
    check(atmosconv.peek(aac) is None, "peek passes over AAC")
    check(atmosconv.peek(ac4) == "ac4", "peek finds AC-4")
    stray = os.path.join(root, "stray.m4a")       # (the letters loose in the audio: not Atmos)
    with open(stray, "wb") as f:
        f.write(b"\0" * 5000 + b"ec-3" + b"\0" * 5000 + b"ac-4" + b"stsd" + b"\0" * 100)
    check(atmosconv.peek(stray) is None, "peek ignores the letters outside the sample description")
    src = atmosconv.probe(a1)
    check(src["codec"] == "eac3" and src["channels"] == 6 and src["cover"], f"test file is 5.1 E-AC-3 with a cover ({src})")

    rescans = []
    state = os.path.join(root, "atmos.json")
    cv = atmosconv.Converter(state, lambda: [("3", lib)], lambda k, f: rescans.append((k, f)), lambda: True, log=lambda m: print("  log:", m))
    r = cv.run()
    done = {os.path.basename(x["from"]) for x in r["done"]}
    failed = {os.path.basename(x["path"]): x["error"] for x in r["failed"]}
    check(done == {"01 - Song One.m4a", "02 - Song Two.m4a"}, f"converted the two Atmos songs ({sorted(done)})")
    check(not os.path.exists(a1) and not os.path.exists(a2), "originals gone (to the Recycle Bin)")
    for p in (a1, a2):
        out = os.path.splitext(p)[0] + ".flac"
        g = atmosconv.probe(out) if os.path.exists(out) else {}
        check(g.get("codec") == "flac" and g.get("channels") == 2 and abs(g.get("duration", 0) - 8) < 0.2,
              f"{os.path.basename(out)}: stereo FLAC, 8 s ({g})")
    g1 = atmosconv.probe(os.path.splitext(a1)[0] + ".flac")
    check(g1["title"] == "Song One" and g1["cover"], "tags and cover kept")
    tags = subprocess.run([tool("ffprobe"), "-v", "error", "-show_entries", "format_tags", "-of", "default=nw=1",
                           os.path.splitext(a1)[0] + ".flac"], capture_output=True, text=True).stdout
    check("Test Artist" in tags and "Test Album" in tags, "artist and album tags kept")
    check(os.path.exists(aac) and not os.path.exists(os.path.splitext(aac)[0] + ".flac"), "AAC song left alone")
    check(os.path.exists(ac4) and "AC-4" in failed.get("01 - Fake AC4.m4a", ""), f"AC-4 left and listed ({failed.get('01 - Fake AC4.m4a')})")
    check(os.path.exists(twin) and "there already" in failed.get("01 - Twin.m4a", ""), "existing .flac: both left, listed")
    check(os.path.exists(fresh) and r["waiting"] == 1, "a file just written waits")
    check(rescans == [("3", os.path.dirname(a1))], f"Plex asked to look at the album folder once ({rescans})")
    check(not [f for d, _, fs in os.walk(lib) for f in fs if ".part" in f], "no .part files left")

    # the next look: the fresh one, once it's settled, and nothing twice
    os.utime(fresh, (old, old))
    r2 = cv.run()
    check([os.path.basename(x["from"]) for x in r2["done"]] == ["01 - Fresh.m4a"] and not r2["failed"],
          f"next look: converts the one that waited, retries no failure ({r2['done']}, {r2['failed']})")
    r3 = cv.run()
    check(not r3["done"] and not r3["failed"], "a look with nothing new does nothing")
    # the "Tidal downloads finished" note: Atmos songs since the downloads started (still Atmos, or made stereo since)
    check(cv.atmos_since(time.time() + 3600) == 0, "nothing since: no Atmos said")
    n_since = cv.atmos_since(time.time() - 3600)
    check(n_since >= 3, f"made stereo in the last hour, and Atmos files still there, counted ({n_since})")
    st = cv.status()
    check(len(st["done"]) == 3 and len(st["failed"]) == 2, "status: 3 done, 2 listed")
    # the first start: Atmos songs already there (folders not changed lately) wait for Convert Now (a full look)
    olda = os.path.join(lib, "Old Artist", "Old Album", "01 - Old.m4a")
    make(olda)
    long_ago = time.time() - 86400 * 30
    for p in (olda, os.path.dirname(olda), os.path.dirname(os.path.dirname(olda))):
        os.utime(p, (long_ago, long_ago))
    cv2 = atmosconv.Converter(os.path.join(root, "atmos2.json"), lambda: [("3", lib)], lambda k, f: None, lambda: True, log=lambda m: None)
    r4 = cv2.run()
    check(os.path.exists(olda) and not r4["done"], "first start: one already in the library is left")
    r5 = cv2.run(full=True)
    check([os.path.basename(x["from"]) for x in r5["done"]] == ["01 - Old.m4a"] and not os.path.exists(olda),
          f"Convert Now (full): converts it ({[os.path.basename(x['from']) for x in r5['done']]})")
    check({os.path.basename(x["path"]) for x in r5["failed"]} == {"01 - Fake AC4.m4a", "01 - Twin.m4a"},
          "Convert Now lists the AC-4 one and the twin again")
    # a bad conversion leaves the original: a "song" too short
    short = os.path.join(lib, "Short", "S", "01 - Short.m4a")
    make(short, seconds=2)
    try:
        atmosconv.convert(short)
        check(False, "too short refused")
    except atmosconv.ConvError as e:
        check(os.path.exists(short) and not os.path.exists(os.path.splitext(short)[0] + ".flac"), f"too short refused, original kept ({e})")

    # a drive with no Recycle Bin (a network drive): the original kept aside, not deleted, and only
    # deleted KEEP_DAYS later (audit 2026-11-17)
    check(atmosconv.has_bin(r"\\server\share\x.m4a") is False, "a \\\\server path has no Recycle Bin")
    net = os.path.join(lib, "Net Artist", "Net Album", "01 - Net.m4a")
    make(net)
    os.utime(net, (old, old))
    real_bin = atmosconv.has_bin
    atmosconv.has_bin = lambda p: False
    try:
        r6 = cv.run(full=True)
    finally:
        atmosconv.has_bin = real_bin
    kept = os.path.join(lib, atmosconv.HOLD, "Net Artist", "Net Album", "01 - Net.m4a")
    check(not os.path.exists(net) and os.path.exists(kept) and os.path.exists(os.path.splitext(net)[0] + ".flac"),
          "no Recycle Bin: the original moved into .atmos-originals, the stereo one in its place")
    check([x.get("held") for x in r6["done"]] == [kept], f"...and said where ({[x.get('held') for x in r6['done']]})")
    r7 = cv.run(full=True)
    check(not any(os.path.basename(x["from"]) == "01 - Net.m4a" for x in r7["done"] + [{"from": f["path"]} for f in r7["failed"]]),
          "the kept original isn't looked at again")
    cv.purge(time.time() + 86400 * (atmosconv.KEEP_DAYS - 1))
    check(os.path.exists(kept), "kept for the days it's kept")
    cv.purge(time.time() + 86400 * (atmosconv.KEEP_DAYS + 1))
    check(not os.path.exists(kept) and not cv.state.get("held"), "then deleted")

    # ---- Put Back (23 Dec 2026): the kept original in its album again, its stereo copy kept in its place
    pb, pbs = os.path.join(lib, "Net Artist", "Back", "01 - Back.m4a"), os.path.join(lib, "Net Artist", "Back", "01 - Back.flac")
    make(pb, title="Back")
    with open(pb, "rb") as f:
        was = f.read()
    seen = []
    cv7 = atmosconv.Converter(os.path.join(root, "atmos7.json"), lambda: [("3", lib)], lambda k, f: seen.append((k, f)), lambda: True,
                              log=lambda m: print("  log:", m))
    atmosconv.has_bin = lambda p: False
    try:
        cv7.run(full=True)
        k = next(x for x in cv7.status()["kept"] if x["from"] == pb)
        check(k["to"] == pbs and k["until"] > time.time() + 86400 * 29 and not os.path.exists(pb), "a kept original is listed, with where it was and until when")
        with open(pb, "wb") as f:
            f.write(b"someone else's")
        try:
            cv7.put_back(k["path"])
            check(False, "a file already there is never written over")
        except atmosconv.ConvError:
            check(open(pb, "rb").read() == b"someone else's" and os.path.exists(k["path"]) and os.path.exists(pbs), "a file already there is never written over")
        os.remove(pb)
        try:
            cv7.put_back(os.path.join(lib, "Test Artist", "Atmos Album", "01 - Song One.flac"))
            check(False, "only an original it kept, never another path")
        except atmosconv.ConvError:
            check(True, "only an original it kept, never another path")
        seen.clear()
        cv7.put_back(k["path"])
        aside = [h["path"] for h in cv7.state["held"] if "(stereo " in h["path"]]
        check(os.path.exists(pb) and open(pb, "rb").read() == was and not os.path.exists(pbs), "Put Back: the original is back, byte for byte, the stereo copy out of the album")
        check(len(aside) == 1 and os.path.exists(aside[0]) and atmosconv.HOLD in aside[0], "...which is kept, not lost")
        check(seen == [("3", os.path.dirname(pb))], f"...and Plex looks at the album again ({seen})")
        os.utime(pb, (old, old))
        cv7.run()
        check(os.path.exists(pb) and not os.path.exists(pbs), "...and it isn't made stereo again by itself")
        cv7.run(full=True)
        check(not os.path.exists(pb) and os.path.exists(pbs), "...only by Convert Now")
        cv7.purge(time.time() + 86400 * (atmosconv.KEEP_DAYS + 1))
        check(not os.path.exists(aside[0]) and not cv7.state["held"] and cv7.status()["kept"] == [], "the copies kept are deleted once their days are up")
    finally:
        atmosconv.has_bin = real_bin

    # ---- Louder (4 Dec 2026): one gain per album, measured from the whole album
    mode = ["peak"]
    cv3 = atmosconv.Converter(os.path.join(root, "atmos3.json"), lambda: [("3", lib)], lambda k, f: None, lambda: True,
                              log=lambda m: print("  log:", m), loud=lambda: mode[0])
    qa = os.path.join(lib, "Quiet", "Album", "01 - Soft.m4a")
    qb = os.path.join(lib, "Quiet", "Album", "02 - Loud Bit.m4a")
    make(qa, title="Soft", level=0.05)
    make(qb, title="Loud Bit", level=0.2)
    src = {p: atmosconv.measure(p) for p in (qa, qb)}
    cv3.run(full=True)
    out = {p: atmosconv.measure(os.path.splitext(p)[0] + ".flac") for p in (qa, qb)}
    g = cv3.state["gains"][os.path.dirname(qa)]
    check(g["gain"] > 3 and not g["limited"], f"peak: raised ({g})")
    check(max(o["peak"] for o in out.values()) <= atmosconv.PEAK_DB + 0.3, f"peak: nothing over -1 dBFS ({out})")
    gap_in, gap_out = src[qb]["lufs"] - src[qa]["lufs"], out[qb]["lufs"] - out[qa]["lufs"]
    check(abs(gap_in - gap_out) < 0.5, f"peak: the album's songs keep their difference ({gap_in:.1f} -> {gap_out:.1f} dB)")
    check(all(abs(out[p]["lufs"] - src[p]["lufs"] - g["gain"]) < 0.5 for p in out), "peak: each raised by the album's one gain")

    mode[0] = "match"
    ma = os.path.join(lib, "Quiet", "Match", "01 - Soft.m4a")
    mb = os.path.join(lib, "Quiet", "Match", "02 - Loud Bit.m4a")
    make(ma, title="Soft", level=0.05)
    make(mb, title="Loud Bit", level=0.2)
    cv3.run(full=True)
    g2 = cv3.state["gains"][os.path.dirname(ma)]
    o2 = {p: atmosconv.measure(os.path.splitext(p)[0] + ".flac") for p in (ma, mb)}
    import math
    alb = 10 * math.log10(sum(10 ** (o["lufs"] / 10) for o in o2.values()) / 2)
    check(abs(alb - atmosconv.TARGET_LUFS) < 1.5, f"match: the album near {atmosconv.TARGET_LUFS} LUFS ({alb:.1f}, gain {g2})")
    check(max(o["peak"] for o in o2.values()) <= atmosconv.PEAK_DB + 0.3, f"match: the limiter holds the peaks ({o2})")
    check(abs(atmosconv.probe(os.path.splitext(ma)[0] + ".flac")["duration"] - 8) < 0.2, "match: the length unchanged")

    mc = os.path.join(lib, "Quiet", "Match", "03 - Later.m4a")
    make(mc, title="Later", level=0.05)
    n = len(cv3.state["gains"])
    cv3.run(full=True)
    rec = [x for x in cv3.state["done"] if x["from"] == mc]
    check(rec and rec[0].get("gain") == g2["gain"] and len(cv3.state["gains"]) == n, "a song arriving later: the album's same gain")

    mode[0] = "off"
    oa = os.path.join(lib, "Quiet", "Off", "01 - Soft.m4a")
    make(oa, title="Soft", level=0.05)
    s0 = atmosconv.measure(oa)
    cv3.run(full=True)
    check(abs(atmosconv.measure(os.path.splitext(oa)[0] + ".flac")["lufs"] - s0["lufs"]) < 0.5, "off: as it was")

    # ---- an album still arriving waits whole (audit 4 Dec): its one gain was measured from the songs that had landed
    mode[0] = "peak"
    pa = os.path.join(lib, "Arriving", "Album", "01 - Here.m4a")
    pb = os.path.join(lib, "Arriving", "Album", "02 - Coming.m4a")
    make(pa, title="Here", level=0.05)
    make(pb, title="Coming", level=0.9)
    t = time.time()
    os.utime(pb, (t, t))
    r = cv3.run(full=True)
    check(os.path.exists(pa) and os.path.exists(pb) and r["waiting"] == 2 and not r["done"],
          f"one song still being written: the whole album waits ({r['waiting']} waiting, {len(r['done'])} done)")
    check(os.path.dirname(pa) not in (cv3.state.get("gains") or {}), "...and no gain is kept from half of it")
    os.utime(pb, (t - 3600, t - 3600))
    r = cv3.run(full=True)
    gs = {x.get("gain") for x in r["done"] if os.path.dirname(x["from"]) == os.path.dirname(pa)}
    check(len([x for x in r["done"] if os.path.dirname(x["from"]) == os.path.dirname(pa)]) == 2 and len(gs) == 1,
          f"once it's all there: both made stereo with one gain ({gs})")
    check(os.path.splitext(pa)[0] + ".flac" in (cv3.state.get("made") or []), "every stereo copy is kept in 'made' (the tag outlives the last 300)")

    # ---- audit 2026-12-11 L15: a song still being written that doesn't read as Atmos yet holds the album too
    mode[0] = "off"
    ha = os.path.join(lib, "Half", "Album", "01 - Landed.m4a")
    hb = os.path.join(lib, "Half", "Album", "02 - Coming.m4a")
    make(ha, title="Landed")
    with open(hb, "wb") as f:                 # (its header still to come: no sample description yet)
        f.write(b"\0\0\0\x20ftypM4A " + b"\0" * 16 + b"\0\x10\0\0mdat" + b"\x55" * 50000)
    check(atmosconv.peek(hb) is None, "a song half written doesn't read as Atmos yet")
    r = cv3.run(full=True)
    check(os.path.exists(ha) and not any(os.path.dirname(x["from"]) == os.path.dirname(ha) for x in r["done"]) and r["waiting"] >= 1,
          f"...and its album waits whole ({r['waiting']} waiting)")
    os.utime(hb, (t - 3600, t - 3600))
    r = cv3.run(full=True)
    check([os.path.basename(x["from"]) for x in r["done"] if os.path.dirname(x["from"]) == os.path.dirname(ha)] == ["01 - Landed.m4a"],
          "once it has settled, the album's Atmos songs are made stereo")

    # ---- audit 2026-12-11 L14: "in the Recycle Bin" only when it's true
    said = []
    cv4 = atmosconv.Converter(os.path.join(root, "atmos4.json"), lambda: [("3", lib)], lambda k, f: None, lambda: True,
                              log=said.append)
    off = os.path.join(lib, "Bin Off", "Album", "01 - Off.m4a")
    make(off, title="Off")
    real_takes = atmosconv.bin_takes
    atmosconv.bin_takes = lambda p: False     # (this drive's Recycle Bin turned off, or too small for it)
    try:
        r = cv4.run(full=True)
    finally:
        atmosconv.bin_takes = real_takes
    kept_off = os.path.join(lib, atmosconv.HOLD, "Bin Off", "Album", "01 - Off.m4a")
    check(os.path.exists(kept_off) and [x.get("held") for x in r["done"] if x["from"] == off] == [kept_off],
          "Recycle Bin off or too small: the original kept in .atmos-originals, not deleted for good")
    check(any("01 - Off.m4a" in m and "kept in" in m for m in said) and not any("01 - Off.m4a" in m and "Recycle Bin)" in m and "kept" not in m for m in said),
          "...and the log says so")
    gone = os.path.join(lib, "Bin Gone", "Album", "01 - Gone.m4a")
    make(gone, title="Gone")
    real_items = atmosconv.bin_items
    atmosconv.bin_items = lambda p: (5, 1000)  # (the Recycle Bin no fuller after: Windows deleted it for good)
    said.clear()
    try:
        r = cv4.run(full=True)
    finally:
        atmosconv.bin_items = real_items
    line = next((m for m in said if "01 - Gone.m4a" in m and "stereo" in m), "")
    check("deleted it for good" in line and "is in the Recycle Bin" not in line
          and [x.get("original") for x in r["done"] if x["from"] == gone] == ["deleted"],
          f"the Recycle Bin not taking it is said, not \"in the Recycle Bin\" ({line[-90:]})")
    check(isinstance(atmosconv.bin_takes(root), bool) and atmosconv.recycle.__doc__ and atmosconv.bin_items(root) is not None,
          "this PC's Recycle Bin can be asked about")
finally:
    shutil.rmtree(root, ignore_errors=True)

print("all ok" if not fails else f"{fails} failed")
sys.exit(1 if fails else 0)
