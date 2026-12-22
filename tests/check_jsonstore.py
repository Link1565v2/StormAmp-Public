"""State files through jsonstore (audit 2026-12-11, item 33), in a scratch folder.

    python tests\\check_jsonstore.py           (a second or two)

- jsonstore reads a file saved with a UTF-8 byte order mark (a hand edit in Windows PowerShell 5 or an old Notepad)
  instead of calling it damaged, setting it aside and using the copy before (load and load_strict).
- updates._write and playlistwatch._write go through jsonstore: the copy before kept as .prev, asked again while
  Windows has the file open elsewhere (a PermissionError from os.replace), and the same JSON as before.
- updates' state.json, damaged, is taken from state.json.prev rather than quietly the defaults.
"""
import json
import os
import shutil
import sys
import tempfile

sys.path.insert(0, os.path.dirname(os.path.dirname(os.path.abspath(__file__))))
import jsonstore  # noqa: E402
import playlistwatch  # noqa: E402
import updates  # noqa: E402

fails = []


def ok(cond, what):
    print(("ok   " if cond else "FAIL ") + what, flush=True)
    if not cond:
        fails.append(what)


def busy_once(fn):
    """Run fn() with os.replace refusing twice the way Windows does while another program has the file open."""
    real, n = os.replace, [0]

    def replace(a, b):
        if not str(a).endswith(".prev") and n[0] < 2:
            n[0] += 1
            raise PermissionError(13, "The process cannot access the file because it is being used by another process", b)
        return real(a, b)
    os.replace = replace
    try:
        fn()
        return None
    except Exception as e:      # noqa: BLE001
        return e
    finally:
        os.replace = real


def main():
    d = tempfile.mkdtemp(prefix="jsonstore-check-")
    try:
        # --- a byte order mark
        p = os.path.join(d, "settings.json")
        with open(p, "wb") as f:
            f.write(b"\xef\xbb\xbf" + json.dumps({"owner": "Ünïcode", "n": 1}, ensure_ascii=False).encode("utf-8"))
        with open(p + ".prev", "w", encoding="utf-8") as f:
            f.write('{"n": 0}')
        got = jsonstore.load(p, {})
        ok(got == {"owner": "Ünïcode", "n": 1}, f"load reads a file with a UTF-8 byte order mark ({got})")
        ok(os.path.exists(p) and not any(".damaged-" in n for n in os.listdir(d)), "...and doesn't set it aside as damaged")
        got = jsonstore.load_strict(p, {}, lambda path, e: "FAILED")
        ok(got == {"owner": "Ünïcode", "n": 1}, f"load_strict reads it too ({got})")
        ok(not any(".damaged-" in n for n in os.listdir(d)), "...and doesn't set it aside either")
        with open(p, "w", encoding="utf-8") as f:
            f.write('{"broken": ')
        ok(jsonstore.load(p, {}) == {"n": 0}, "a really damaged one still falls to the copy before")

        # --- updates._write
        for name in ("state.json", "apply.json", "check-result.json", "prefs.json"):
            u = os.path.join(d, "updates", name)
            os.makedirs(os.path.dirname(u), exist_ok=True)
            updates._write(u, {"version": "1.0", "n": 1})
            updates._write(u, {"version": "1.1", "n": 2, "é": "ü"})
            with open(u, encoding="utf-8") as f:
                raw = f.read()
            ok(raw == json.dumps({"version": "1.1", "n": 2, "é": "ü"}, indent=1), f"updates {name}: the same JSON as before")
            ok(os.path.exists(u + ".prev") and jsonstore.load(u + ".prev") == {"version": "1.0", "n": 1},
               f"updates {name}: the copy before kept as .prev")
            e = busy_once(lambda: updates._write(u, {"n": 3}))
            ok(e is None and jsonstore.load(u) == {"n": 3}, f"updates {name}: a file busy elsewhere is asked again ({e!r})")
            ok(not [n for n in os.listdir(os.path.dirname(u)) if n.endswith(".tmp")], f"updates {name}: no temp file left")

        # state.json damaged: the copy before, not the defaults
        u = os.path.join(d, "updates", "state.json")
        updates._write(u, {"lastCheck": 123.0})
        updates._write(u, {"lastCheck": 456.0})
        with open(u, "w", encoding="utf-8") as f:
            f.write("{nope")
        read_state = getattr(updates, "_read_state", lambda path: updates._read(path, {}))   # (as it was read before)
        ok(read_state(u) == {"lastCheck": 123.0}, "updates state.json damaged: the copy before is used")

        # --- playlistwatch._write
        w = os.path.join(d, "playlist-watch.json")
        playlistwatch._write(w, {"people": {}, "drops": []})
        data = {"people": {"owner": {"at": 1, "lists": {"10": {"title": "Café ☕", "items": []}}}}, "drops": []}
        playlistwatch._write(w, data)
        with open(w, encoding="utf-8") as f:
            raw = f.read()
        ok(raw == json.dumps(data, ensure_ascii=False), "playlist watch: the same JSON as before")
        ok(jsonstore.load(w + ".prev") == {"people": {}, "drops": []}, "playlist watch: the copy before kept as .prev")
        e = busy_once(lambda: playlistwatch._write(w, {"people": {}, "drops": [1]}))
        ok(e is None and jsonstore.load(w) == {"people": {}, "drops": [1]}, f"playlist watch: a file busy elsewhere is asked again ({e!r})")
    finally:
        shutil.rmtree(d, ignore_errors=True)
    print("\nALL OK" if not fails else f"\n{len(fails)} FAILED")
    return 1 if fails else 0


if __name__ == "__main__":
    sys.exit(main())
