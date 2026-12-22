"""The page's scripts all share one global scope: a name declared at the top level of two of
them (const/let/class with anything else) is a SyntaxError that stops the later script loading
at all. That's how Books stopped working (2026-11-15): tidalback.js's bkRow and bkFindOn against
books.js's. Each page in static/ and the scripts it loads, checked for a name declared twice."""
import os
import re
import sys

STATIC = os.path.join(os.path.dirname(os.path.dirname(os.path.abspath(__file__))), "static")
DECL = re.compile(r"^(?:async\s+)?(?:function\*?|const|let|class|var)\s+([A-Za-z_$][\w$]*)", re.M)
bad, pages = [], 0
for page in sorted(f for f in os.listdir(STATIC) if f.endswith(".html")):
    html = open(os.path.join(STATIC, page), encoding="utf-8").read()
    scripts = [s for s in re.findall(r'<script\s+src="([\w./-]+\.js)', html) if "/" not in s and os.path.exists(os.path.join(STATIC, s))]
    if len(scripts) < 2:
        continue
    pages += 1
    seen = {}
    for s in scripts:
        for name in DECL.findall(open(os.path.join(STATIC, s), encoding="utf-8").read()):
            seen.setdefault(name, []).append(s)
    for name, where in seen.items():
        if len(where) > 1:
            bad.append(f"{page}: '{name}' declared in {', '.join(where)}")
for b in bad:
    print("FAIL", b)
print(f"{pages} pages checked: {'FAILED' if bad else 'no name declared twice'}")
sys.exit(1 if bad else 0)
