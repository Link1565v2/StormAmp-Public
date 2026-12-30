r"""The Library search's fold (textsearch.key) against the lists' filters (static/textfold.js) for the letters the 18 Dec
audit found them apart on: the capital Ŋ and the accented æ and ø (Ǣ ǣ Ǽ ǽ Ǿ ǿ). textfold.js is the reference (run
through node, as check_textfold.py runs it); nothing is built, no app.

    python -I tests/check_textfold_server.py B:/Projects/StormAmp
"""
import json
import os
import shutil
import subprocess
import sys

HERE = os.path.dirname(os.path.abspath(__file__))
ROOT = sys.argv[1] if len(sys.argv) > 1 else os.path.dirname(HERE)
sys.path.insert(0, ROOT)
import textsearch  # noqa: E402

fails = 0


def check(ok, what):
    global fails
    fails += 0 if ok else 1
    print(("ok   " if ok else "FAIL ") + what.encode("ascii", "backslashreplace").decode())


# (written with escapes, so the file reads the same whatever it's opened as)
CASES = ["\u014aomu", "\u014bomu", "\u01e2lfred", "\u01e3lfred", "\u01fcsir", "\u01fdsir", "\u01feya", "\u01ffya",
         "Sm\u01ffrrebr\u00f8d", "BJ\u01feRN", "\u014a", "\u01e2", "\u01fe", "Tr\u00e6 \u01fc \u00c6", "\u00d8\u01fe\u00f8\u01ff"]
WANT = {"\u014aomu": "ngomu", "\u01e2lfred": "aelfred", "\u01fcsir": "aesir", "\u01feya": "oya", "BJ\u01feRN": "bjorn"}

for s, w in WANT.items():
    check(textsearch.key(s) == w, f"the Library search reads {s!r} as {w!r} (got {textsearch.key(s)!r})")
check(textsearch.key("\u00c6rosmith L\u00d8L\u00d8 Stra\u00dfe \u0141\u00f3d\u017a") == "aerosmith lolo strasse lodz", "the letters it read before, as before")

node = shutil.which("node")
if not node:
    check(False, "node isn't installed: textfold.js couldn't be asked")
else:
    r = subprocess.run([node, os.path.join(HERE, "check_textfold.js")], input=json.dumps({"fold": CASES, "match": [], "mark": []}),
                       capture_output=True, text=True, encoding="utf-8", timeout=60)
    if r.returncode != 0:
        check(False, "textfold.js through node: " + (r.stderr or "").strip()[-300:])
    else:
        got = [f for f, _plain in json.loads(r.stdout)["fold"]]
        for s, f in zip(CASES, got):
            check(f == textsearch.key(s), f"{s!r}: the filters' {f!r} is the Library search's {textsearch.key(s)!r}")

print("\n" + ("all ok" if not fails else f"{fails} FAILED"))
sys.exit(1 if fails else 0)
