r"""Every text file keeps one kind of line ending (audit 2026-11-27, M25).

.gitattributes is "* -text", so git keeps a file's bytes as they are, and the files here are a mix: some CRLF,
some LF (CLAUDE.md: keep whichever a file has). What mustn't happen is a file with both, which is where whole-file
diffs and "every line changed" commits came from. This asks git (git ls-files --eol) for each file it tracks, as it
is now (what the next commit takes), and fails on any that's mixed. Binary files and empty ones don't count. Without git
here it says so and fails, unless STORMAMP_ALLOW_NO_GIT=1.
"""
import os
import shutil
import subprocess
import sys

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))

git = shutil.which("git")
if not git:
    if os.environ.get("STORMAMP_ALLOW_NO_GIT") == "1":
        print("SKIP  no git here: line endings not checked (STORMAMP_ALLOW_NO_GIT=1)")
        sys.exit(0)
    print("FAIL  no git here: line endings can't be checked (set STORMAMP_ALLOW_NO_GIT=1 to skip it)")
    sys.exit(1)

r = subprocess.run([git, "-c", "core.quotepath=off", "ls-files", "--eol", "-z"], cwd=ROOT, capture_output=True, timeout=60)
if r.returncode:
    print(r.stderr.decode("utf-8", "replace"))
    print("FAIL  git couldn't list the files")
    sys.exit(1)
mixed, counted = [], 0
for entry in r.stdout.split(b"\0"):
    if not entry:
        continue
    info, _, path = entry.decode("utf-8", "replace").partition("\t")
    idx, wt = info.split()[:2]                     # ("i/crlf", "w/lf", ...)
    if not os.path.exists(os.path.join(ROOT, path)):
        continue                                   # (deleted here, not yet committed)
    counted += 1
    if wt == "w/mixed":
        mixed.append(path)
for m in mixed:
    print("FAIL  both CRLF and LF in " + m)
if mixed:
    print(f"\nFAIL  {len(mixed)} file(s) with mixed line endings: keep the one most of the file has "
          "(the Edit tool, or a Python helper that reads and writes bytes)")
    sys.exit(1)
print(f"PASS  {counted} tracked files: none mixes CRLF and LF")
