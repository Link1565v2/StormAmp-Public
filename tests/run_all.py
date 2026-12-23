"""Every check in one go.

    python tests\\run_all.py            the offline ones: safe any time. Each gets a fresh, empty temp data folder
                                       (STORMAMP_DATA, with just "{}" for settings.json) and STORMAMP_NO_PLEX=1, so
                                       app.py never reads or writes the real data folder or connects to the real
                                       Plex; the folder is deleted afterwards. Stand-ins for Plex, Audiobookshelf,
                                       Spotify and so on are servers on 127.0.0.1 that the checks start themselves.
                                       The checks that import app.py also load tests/_isolate.py, which refuses any
                                       write to the real data folder (and does the same if a check is run on its own).
    python tests\\run_all.py --plex     those, then the ones that use the real Plex server and your real settings
                                       (they make and delete a throwaway playlist, or only read; see each one's first
                                       lines). Not isolated: that's what they're for.
    python tests\\run_all.py auth books only the ones named (with or without "check_")
    --android                          also the Android app's device tests that need no real server, on this PC's
                                       emulator (check_android_device: starts one, several minutes)
    --ha                               also the Home Assistant integration's tests (check_homeassistant: needs Home
                                       Assistant's test harness installed, see that file)
    --tidal                            also Pay Back on Tidal's PC helper against a stand-in Tidal page
                                       (check_tidalmirror_helper: builds windows\\TidalMirror, opens a hidden window)
    --guard                            also notes the real data folder's files (size and time, not their contents;
                                       not "private") before and after each check and lists any that changed. The live
                                       server writes there too, so a change is a lead to look at, not proof.

One at a time, each with a time limit; what a failed one printed last is shown. Ends with 0 if all passed.
"""
import os
import shutil
import subprocess
import sys
import tempfile
import time

HERE = os.path.dirname(os.path.abspath(__file__))
ROOT = os.path.dirname(HERE)
# (these take the StormAmp folder as their argument, and are run with -I)
WITH_ROOT = {"check_foryou", "check_links", "check_shares", "check_sharedsync", "check_tidalpeople", "check_downsync", "check_twoway", "check_direction", "check_spotify",
             "check_party", "check_queues", "check_mvhls", "check_continue", "check_actmatch", "check_dlonce", "check_samealbum",
             "check_tidalmark", "check_recent", "check_tidalwait", "check_recognise", "check_playlistwatch", "check_yearvideo",
             "check_toptracks", "check_toptracks_app", "check_topcache"}   # (audit 18 Dec: these three died at import without it)
# (the real Plex server's: only with --plex)
REAL_PLEX = ["check_apply", "check_details", "check_duplicates", "check_matching", "check_setup", "check_users"]
# (slow or needing more than this PC's Python: only when asked for, by name or with their flag; audit 2026-11-27, M24)
OPT_IN = {"check_android_device": "--android", "check_homeassistant": "--ha", "check_tidalmirror_helper": "--tidal"}
LIMIT = 300
LIMITS = {"check_android_device": 2400, "check_homeassistant": 1200,
          "check_flow_pairs": 480, "check_kiss_faces": 480,   # (18 seeds since 2026-12-11: some 5 minutes; KISS some 4)
          "check_flow_abstract": 720,   # (2026-12-23: some 5 minutes on this PC since the 513 shapes; its own wrapper allows 600 s)
          "check_vizscene": 2700,   # (audit 18 Dec: some 25 minutes; its own wrapper allows 2400 s)
          "check_textfold": 900}   # (audit 18 Dec: it runs the Kotlin and C# twins too, gradle 480 s + dotnet 300 s of its own)


def checks():
    return sorted(f[:-3] for f in os.listdir(HERE) if f.startswith("check_") and f.endswith(".py"))


def run(name):
    cmd = [sys.executable] + (["-I"] if name in WITH_ROOT else []) + [os.path.join(HERE, name + ".py")] + ([ROOT] if name in WITH_ROOT else [])
    env, data = dict(os.environ), None
    if name not in REAL_PLEX:
        data = tempfile.mkdtemp(prefix=f"stormamp-{name}-")
        with open(os.path.join(data, "settings.json"), "w", encoding="utf-8") as f:
            f.write("{}")           # (auth.py: none at all would do too; a damaged one stops it)
        env["STORMAMP_DATA"], env["STORMAMP_NO_PLEX"] = data, "1"
    t0 = time.time()
    try:
        r = subprocess.run(cmd, cwd=ROOT, env=env, capture_output=True, text=True, encoding="utf-8", errors="replace",
                           timeout=LIMITS.get(name, LIMIT))
        code, out = r.returncode, (r.stdout or "") + (r.stderr or "")
    except subprocess.TimeoutExpired as e:
        code, out = -1, f"(stopped after {LIMITS.get(name, LIMIT)} s)\n" + str(e.stdout or "")[-600:]
    finally:
        if data:
            shutil.rmtree(data, ignore_errors=True)
    return code, out, time.time() - t0


def real_data():
    """The real data folder (data-folder.txt's), or None."""
    try:
        with open(os.path.join(ROOT, "data-folder.txt"), encoding="utf-8-sig") as f:
            d = f.readline().strip().strip('"')
        return os.path.expandvars(d) if d and os.path.isdir(os.path.expandvars(d)) else None
    except OSError:
        return None


def snapshot(top):
    """{path: (size, mtime)} for the files under top, leaving out any "private" folder (only stat, never opened)."""
    out = {}
    for d, dirs, files in os.walk(top):
        dirs[:] = [x for x in dirs if x.lower() != "private"]
        for f in files:
            p = os.path.join(d, f)
            try:
                st = os.stat(p)
            except OSError:
                continue
            out[os.path.relpath(p, top)] = (st.st_size, st.st_mtime_ns)
    return out


def main():
    for f in (sys.stdout, sys.stderr):              # (a check's own output may hold anything: never trip on showing it)
        try:
            f.reconfigure(encoding="utf-8", errors="replace")
        except (AttributeError, ValueError):
            pass
    args =[a for a in sys.argv[1:] if not a.startswith("--")]
    every = checks()
    if args:
        want = [a if a.startswith("check_") else "check_" + a for a in args]
        unknown = [w for w in want if w not in every]
        if unknown:
            sys.exit("No such check: " + ", ".join(unknown) + "\nThere are: " + ", ".join(every))
    else:
        want = ([c for c in every if c not in REAL_PLEX and c not in OPT_IN] + (REAL_PLEX if "--plex" in sys.argv else [])
                + [c for c, flag in OPT_IN.items() if flag in sys.argv and c in every])
    failed = []
    guard = real_data() if "--guard" in sys.argv else None
    if "--guard" in sys.argv and not guard:
        print("(--guard: no real data folder in data-folder.txt, nothing to watch)")
    changed_during = {}
    for name in want:
        print(f"{name:<24}", end="", flush=True)
        before = snapshot(guard) if guard and name not in REAL_PLEX else None
        code, out, secs = run(name)
        print(f"{'ok' if code == 0 else 'FAILED':<8}{secs:5.1f} s", flush=True)
        if before is not None:
            after = snapshot(guard)
            diff = sorted(k for k in set(before) | set(after) if before.get(k) != after.get(k))
            if diff:
                changed_during[name] = diff
                print("    real data folder changed meanwhile (the live server, or this check?): " + ", ".join(diff[:8])
                      + (f" and {len(diff) - 8} more" if len(diff) > 8 else ""), flush=True)
        if code != 0:
            failed.append(name)
            print("    " + "\n    ".join(out.strip().splitlines()[-12:]), flush=True)
    skipped = [] if args or "--plex" in sys.argv else REAL_PLEX
    print(f"\n{len(want) - len(failed)} of {len(want)} passed" + (f"; failed: {', '.join(failed)}" if failed else "")
          + (f"\n(not run, the real Plex server's: {', '.join(skipped)}; add --plex for those)" if skipped else "")
          + ("" if args else "".join(f"\n(not run: {c}; add {flag} for it)" for c, flag in OPT_IN.items() if flag not in sys.argv))
          + ("\n(--guard: the real data folder didn't change during any check)" if guard and not changed_during else "")
          + (f"\n(--guard: the real data folder changed during {len(changed_during)} check(s), listed above)"
             if changed_during else ""))
    sys.exit(1 if failed else 0)


if __name__ == "__main__":
    main()
