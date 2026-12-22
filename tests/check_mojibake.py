"""No garbled text in the app's own files.

Garbling happens when a UTF-8 file is read as Windows-1252 and saved again as UTF-8: "…" turns into "â€¦", and
again into "Ã¢â‚¬Â¦" (2026-11-25: Flow's "…" after a long song title cut short had been garbled twice, and a copy of
vizflow.js garbled it a third time). Each pass leaves "Ã", "Â" or "â€" next to another accented letter, which no real
text in StormAmp's files has. This also checks each file reads as UTF-8 at all.

    python tests\\check_mojibake.py
"""
import os
import re
import sys

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
FOLDERS = ["static", "tests", "windows", "homeassistant", "tools"]
TYPES = (".js", ".html", ".css", ".py", ".md", ".json", ".webmanifest", ".cs", ".ps1", ".kt", ".xml")
SKIP = {"vendor", "node_modules", "bin", "obj", "build", ".gradle"}
# "Ã" or "Â" then an accented or symbol character from cp1252's top half; "â€" then anything (the start of a garbled
# “ ” ‘ ’ – — … •)
GARBLED = re.compile("[ÃÂ][\u0080-ÿŒœŠšŸŽžƒˆ˜–-™]|â€")


def files():
    for top in FOLDERS + [""]:
        base = os.path.join(ROOT, top)
        if not os.path.isdir(base):
            continue
        for dirpath, dirs, names in os.walk(base):
            dirs[:] = [d for d in dirs if d not in SKIP and not d.startswith(".") and d != "private"]
            if top == "":
                dirs[:] = []                    # (the top folder's own files only: its folders are listed above)
            for n in names:
                if n.endswith(TYPES):
                    yield os.path.join(dirpath, n)


bad = 0
seen = 0
for path in sorted(set(files())):
    rel = os.path.relpath(path, ROOT)
    if rel == os.path.join("tests", "check_mojibake.py"):
        continue                                # (its own explanation shows garbled text on purpose)
    seen += 1
    raw = open(path, "rb").read()
    try:
        text = raw.decode("utf-8")
    except UnicodeDecodeError as e:
        print(f"FAIL  {rel}: not UTF-8 ({e})")
        bad += 1
        continue
    for i, line in enumerate(text.split("\n"), 1):
        m = GARBLED.search(line)
        if m:
            print(f"FAIL  {rel}:{i}: garbled text {line[max(0, m.start() - 20):m.end() + 20].strip()!r}")
            bad += 1
print(f"{'FAIL' if bad else 'ok'}  {seen} files, {bad} garbled")
sys.exit(1 if bad else 0)
