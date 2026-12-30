"""No function or class of a server file is quietly replaced by something else of the same name further down it.

30 Dec 2026: Move StormAmp's "mover = moving.Mover(...)" in app.py took the name of mover(), the music videos' own, so
every call to that failed ("'Mover' object is not callable"): no video could be downloaded from Tidal. Python says nothing of it.
"""
import ast
import glob
import os
import sys

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
MADE = (ast.FunctionDef, ast.AsyncFunctionDef, ast.ClassDef)


def clashes(source):
    """[(name, its line, the line that takes it)] at the file's own level (one inside an if or a try may be a stand-in: left)."""
    made, out = {}, []
    for n in ast.parse(source).body:
        if isinstance(n, MADE):
            names = [n.name]
        elif isinstance(n, (ast.Assign, ast.AnnAssign)):
            targets = n.targets if isinstance(n, ast.Assign) else [n.target]
            names = [x.id for t in targets for x in ast.walk(t) if isinstance(x, ast.Name) and isinstance(x.ctx, ast.Store)]
        elif isinstance(n, (ast.Import, ast.ImportFrom)):
            names = [a.asname or a.name.split(".")[0] for a in n.names]
        else:
            continue
        # (x = wrap(x) keeps it, on purpose)
        used = {x.id for x in ast.walk(n) if isinstance(x, ast.Name) and isinstance(x.ctx, ast.Load)} if isinstance(n, ast.Assign) else set()
        out += [(k, made[k], n.lineno) for k in names if k in made and k not in used]
        if isinstance(n, MADE):
            made[n.name] = n.lineno
    return out


bad = 0
if [c[0] for c in clashes("def a(): pass\ndef b(): pass\na = 1\nb = keep(b)\nc = 1\nc = 2\n")] != ["a"]:
    bad += 1
    print("FAIL  the check itself doesn't find a name taken")
files = sorted(glob.glob(os.path.join(ROOT, "*.py")))
for path in files:
    with open(path, encoding="utf-8-sig") as f:
        for name, first, again in clashes(f.read()):
            bad += 1
            print(f"FAIL  {os.path.basename(path)}: {name} (line {first}) is replaced by line {again}")
print(f"{len(files)} files looked through" + ("" if bad else ": no name taken twice"))
sys.exit(1 if bad or len(files) < 50 else 0)
