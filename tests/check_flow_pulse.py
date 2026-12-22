r"""Flow doesn't pulse: no whole-screen swelling and sinking, no scribbled edges (2026-12-20).

The user, with a screenshot of a red blob scribbled all over with jagged lines: "flow viz still showing ugly pulsing
effect". It was the Fractal motion under the Chevrons, in a theme's colours. Fractal folded the whole picture into itself
every frame, so whatever crossed its middle lit the whole blob; a theme's colours (and some rainbow ones) ran round as
bands about once a second, with a hard jump from the map's end to its start; and the lines' brightness and the trails'
length both followed every kick.

Draws the real vizset.js, vizshapes.js and vizflow.js in Edge or Chrome with no window (the picture worked out on the
processor, no graphics card), on a driven clock, with made-up music, and looks at what comes out. One browser, run once,
with a time limit, in a profile folder of its own that's deleted after. No Plex, no server, nothing from the internet.
STORMAMP_STATIC=<folder> runs it on other copies of the files (the ones before 2026-12-20 fail it). With no browser it
fails, unless STORMAMP_ALLOW_NO_BROWSER=1 is set: then it says so and passes.
"""
import html
import json
import os
import pathlib
import re
import shutil
import subprocess
import sys
import tempfile

HERE = pathlib.Path(__file__).resolve().parent
STATIC = pathlib.Path(os.environ.get("STORMAMP_STATIC") or HERE.parent / "static").resolve()
GREY = {"palette": 15, "colours": "palette", "hueSpeed": 0}      # (a plain grey map, nothing turning: the trails themselves)
CHEVRONS, RING, FLOWER, THREE_RINGS = 299, 0, 1, 4               # (shapes and motions: their places in vizset.js VIZ_NAMES)
TUNNEL, KALEIDO, BREATHING, FRACTAL, MANY = 0, 7, 14, 20, 28

# (name, what to draw, the most pulse, the most edges)
CASES = []


def case(name, pulse, edges, **c):
    CASES.append((dict(c, name=name), pulse, edges))


for sd in (2, 8, 64):
    case(f"Fractal under the Chevrons, {sd}", 0.38, 0.20, seed=sd, F=dict(GREY, shape=CHEVRONS, motion=FRACTAL))
case("Fractal under the Chevrons, 30 frames a second", 0.35, 0.20, seed=8, fps=30, F=dict(GREY, shape=CHEVRONS, motion=FRACTAL))
case("Fractal with the Ring", 0.28, 0.18, seed=8, F=dict(GREY, shape=RING, motion=FRACTAL))
case("Fractal under the Chevrons, Doom's colours", 0.20, 0.20, seed=8, pal="doom", F=dict(shape=CHEVRONS, motion=FRACTAL))
case("Tunnel with the Ring, Christmas's colours", 0.26, 0.05, seed=5, pal="christmas", F=dict(shape=RING, motion=TUNNEL))
case("Tunnel under the Chevrons", 0.28, 0.18, seed=5, F=dict(GREY, shape=CHEVRONS, motion=TUNNEL))
case("Breathing with the Ring", 0.35, 0.18, seed=5, F=dict(GREY, shape=RING, motion=BREATHING))
case("Kaleidoscope with Three Rings", 0.80, 0.18, seed=8, F=dict(GREY, shape=THREE_RINGS, motion=KALEIDO))
case("Kaleidoscope, many slices, with Three Rings", 0.80, 0.18, seed=8, F=dict(GREY, shape=THREE_RINGS, motion=MANY))
case("Kaleidoscope, many slices, with the Flower", 0.40, 0.18, seed=8, F=dict(GREY, shape=FLOWER, motion=MANY))


def browser():
    for base in (os.environ.get("ProgramFiles(x86)"), os.environ.get("ProgramFiles"), os.environ.get("LOCALAPPDATA")):
        for tail in (r"Microsoft\Edge\Application\msedge.exe", r"Google\Chrome\Application\chrome.exe"):
            if base and os.path.isfile(os.path.join(base, tail)):
                return os.path.join(base, tail)
    return next((p for p in map(shutil.which, ("msedge", "google-chrome", "chromium", "chrome")) if p), None)


def main():
    exe = browser()
    if not exe:
        if os.environ.get("STORMAMP_ALLOW_NO_BROWSER") == "1":
            print("SKIP  no Edge or Chrome on this machine (STORMAMP_ALLOW_NO_BROWSER=1)")
            return 0
        print("FAIL  no Edge or Chrome on this machine (or set STORMAMP_ALLOW_NO_BROWSER=1)")
        return 1
    tmp = pathlib.Path(tempfile.mkdtemp(prefix="flowpulse-"))
    try:
        page = tmp / "page.html"
        src = "".join(f'<script src="{(STATIC / f).as_uri()}"></script>\n' for f in ("vizset.js", "vizshapes.js", "vizflow.js"))
        page.write_text("<!doctype html><meta charset=utf-8><body><script>window.PULSE_CASES = " + json.dumps([c for c, _, _ in CASES])
                        + "</script>\n" + src + f'<script src="{(HERE / "check_flow_pulse.js").as_uri()}"></script>', encoding="utf-8")
        p = subprocess.Popen([exe, "--headless=new", "--use-angle=swiftshader", "--enable-unsafe-swiftshader", "--no-first-run",
                              "--disable-extensions", "--disable-background-networking", "--disable-sync", "--mute-audio",
                              f"--user-data-dir={tmp / 'profile'}", "--dump-dom", page.as_uri()],
                             stdout=subprocess.PIPE, stderr=subprocess.DEVNULL)
        try:
            text = p.communicate(timeout=400)[0].decode("utf-8", "replace")
        except subprocess.TimeoutExpired:
            if os.name == "nt":                                  # (it and the ones it started, only this one's)
                subprocess.run(["taskkill", "/T", "/F", "/PID", str(p.pid)], capture_output=True)
            p.kill()
            print("FAIL  the browser took too long")
            return 1
    finally:
        shutil.rmtree(tmp, ignore_errors=True)
    m = re.search(r"PULSE(\{.*?\})ESLUP", html.unescape(text), re.S)
    if not m:
        print("FAIL  the browser gave no result\n" + text[-1500:])
        return 1
    out = json.loads(m.group(1))
    if "error" in out:
        print("FAIL ", out["error"])
        return 1
    wrong = 0
    for got, (_, pulse, edges) in zip(out["cases"], CASES):
        ok = got["pulse"] <= pulse and got["edges"] <= edges
        wrong += not ok
        print(f"{'ok   ' if ok else 'FAIL '} {got['name']}: the whole picture's brightness swings {got['pulse']:.0%} a second (at most {pulse:.0%}), "
              f"hard edges over {got['edges']:.1%} of it (at most {edges:.0%})")
    print("FAILED" if wrong else "PASS  Flow flows: no pulsing, no scribble")
    return 1 if wrong else 0


sys.exit(main())
