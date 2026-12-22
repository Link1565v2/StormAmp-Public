"""Reading and writing StormAmp's own JSON state files safely (audit 2026-11-20).

save(): written to <file>.tmp and flushed to the disk (fsync) first, the copy it replaces kept as
<file>.prev, then put in place, so a power cut leaves either the old file or the new one, never a
half-written one with nothing to go back to.

load(): a file that can't be read as JSON isn't taken as empty (and then saved over): it's kept as
<file>.damaged-<when>, said in the server log, and <file>.prev (the one before) is used instead.
Only when there's neither is it the default. A file Windows has open elsewhere for a moment (a
sharing violation while another thread replaces it) is asked again, not taken as missing.
"""
import json
import os
import shutil
import threading
import time

TRIES, WAIT = 40, 0.05      # a file busy elsewhere: asked again for up to 2 s


def _read(path):
    for n in range(TRIES):
        try:
            # (utf-8-sig: a file saved with a byte order mark first - a hand edit in Windows PowerShell 5 or an
            # old Notepad - is read, not taken as damaged and set aside. Audit 2026-12-11, item 33)
            with open(path, encoding="utf-8-sig") as f:
                return json.load(f)
        except PermissionError:
            if n == TRIES - 1:
                raise
            time.sleep(WAIT)


def load(path, default=None):
    """The file's contents; damaged → the previous good copy; neither → `default`."""
    return load_with_source(path, default)[0]


def load_with_source(path, default=None):
    """Return the value and the file it came from, including recovery from .prev."""
    for name in (path, path + ".prev"):
        try:
            got = _read(name)
        except FileNotFoundError:
            continue
        except ValueError:
            kept = f"{name}.damaged-{time.strftime('%Y%m%d-%H%M%S')}"
            try:
                os.replace(name, kept)
            except OSError:
                kept = name
            print(f"State file {os.path.basename(name)} couldn't be read (damaged): kept as "
                  f"{os.path.basename(kept)}", flush=True)
            continue
        if name != path:
            print(f"State file {os.path.basename(path)}: using the copy before it ({os.path.basename(name)})", flush=True)
        return got, name
    return default, None


def load_strict(path, default, fail):
    """For files StormAmp can't do without (settings, sign-ins): missing → `default` (the .prev isn't used then:
    a file moved away on purpose stays gone); damaged → the .prev, the damaged one kept as .damaged-<when>;
    damaged with no good .prev → what fail(path, error) gives, or it raises (never quietly the default, which would
    then be saved over it). Audit 2026-11-27 L10."""
    try:
        return _read(path)
    except FileNotFoundError:
        return default
    except ValueError as e:
        try:
            got = _read(path + ".prev")
        except (FileNotFoundError, ValueError):
            return fail(path, e)
        kept = f"{path}.damaged-{time.strftime('%Y%m%d-%H%M%S')}"
        try:
            os.replace(path, kept)
        except OSError:
            kept = path
        print(f"State file {os.path.basename(path)} couldn't be read (damaged): kept as {os.path.basename(kept)}, "
              f"using the copy before it ({os.path.basename(path)}.prev)", flush=True)
        # (put back as the file itself: with none there, the next start would take it as missing and begin empty.
        # Review 2026-11-27)
        try:
            shutil.copyfile(path + ".prev", path)
        except OSError as e2:
            print(f"State file {os.path.basename(path)}: couldn't put the copy before back as it ({e2})", flush=True)
        return got


def set_aside(path, why):
    """keep_aside, but never in the way: a copy that can't be made is said, and what follows still happens."""
    try:
        keep_aside(path, why)
    except Exception as e:     # noqa: BLE001
        print(f"State file {os.path.basename(path)}: couldn't keep a copy as .{why} ({e})", flush=True)


def reset(path, save):
    """After something was let go on purpose: `save()` writes the emptied state. If that can't be written, the old
    file is removed instead (better none than the old server's), and either way the copy before goes (second
    follow-up audit 2026-11-20)."""
    try:
        save()
    except Exception:
        try:
            os.remove(path)
        except FileNotFoundError:
            pass
        except OSError as e:
            print(f"State file {os.path.basename(path)}: couldn't be emptied or removed ({e})", flush=True)
        raise
    finally:
        forget_prev(path)


def forget_prev(path):
    """The copy before (<path>.prev) removed: after something was let go on purpose (another Plex server's
    links), so a damaged or missing file later can't bring it back by itself (follow-up audit 2026-11-20)."""
    try:
        os.remove(path + ".prev")
    except FileNotFoundError:
        pass
    except OSError as e:
        try:                    # (can't be removed: emptied, then)
            with open(path + ".prev", "w", encoding="utf-8") as f:
                f.write("{}")
        except OSError:
            print(f"State file {os.path.basename(path)}: its .prev copy couldn't be removed ({e})", flush=True)


def save(path, data, indent=None, ensure_ascii=True, text=None):
    """Write `data` as JSON (or the ready-made `text`) to `path`, safely (see above)."""
    if text is None:
        text = json.dumps(data, indent=indent, ensure_ascii=ensure_ascii)
    os.makedirs(os.path.dirname(os.path.abspath(path)), exist_ok=True)
    tmp = f"{path}.{threading.get_ident()}.tmp"     # (its own: two threads saving the same file never share one)
    with open(tmp, "w", encoding="utf-8") as f:
        f.write(text)
        f.flush()
        os.fsync(f.fileno())
    # (the copy before is a copy, made first: the file itself is then replaced in one step, so there's no moment -
    # and no crash - with no file there. It was moved aside and the new one moved in: two steps, and a failure
    # between them left only the older copy, deep review 2026-11-21. A copy that can't be made doesn't stop the
    # save: the one from before stays.)
    try:
        shutil.copyfile(path, tmp + ".prev")
        os.replace(tmp + ".prev", path + ".prev")
    except FileNotFoundError:
        pass
    except OSError:
        try:
            os.remove(tmp + ".prev")
        except OSError:
            pass
    for n in range(TRIES):
        try:
            os.replace(tmp, path)
            return
        except PermissionError:     # (read elsewhere just then: Windows won't replace an open file)
            if n == TRIES - 1:
                try:
                    os.remove(tmp)
                except OSError:
                    pass
                raise
            time.sleep(WAIT)


def keep_aside(path, why):
    """A copy of the file as it is now, as <file>.<why> (e.g. before a Plex server change empties it)."""
    import shutil
    if os.path.exists(path):
        shutil.copy2(path, f"{path}.{why}")


def dumps(obj, tries=5):
    """json.dumps of state another thread may be changing: asked again if it changed part way
    ("dictionary changed size during iteration"), audit 2026-11-20."""
    for n in range(tries):
        try:
            return json.dumps(obj)
        except RuntimeError:
            if n == tries - 1:
                raise
            time.sleep(0.01)
