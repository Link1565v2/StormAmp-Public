"""Keeps a check away from the owner's real data and Plex (audit 2026-11-20). Imported by every check that imports
app.py, before it does:

- STORMAMP_DATA: app.py's data folder. tests/run_all.py sets it to a fresh temp folder for each check; run on its
  own, a check gets one here, deleted when it ends. Never the real one that data-folder.txt names.
- STORMAMP_NO_PLEX=1: app.py doesn't connect to Plex as it starts (app.plex is None until a check sets a stand-in).
- A tripwire: anything in this process that opens a file for writing, or replaces, renames, deletes or makes one,
  in the real data folder is refused (PermissionError) and the check ends with exit code 3 saying what it was.
- free_port(): a port nothing is listening on, for PPE_PORT and stand-in servers (no two checks share one).
"""
import atexit
import builtins
import io
import os
import shutil
import socket
import sys
import tempfile

HERE = os.path.dirname(os.path.abspath(__file__))
ROOT = os.path.dirname(HERE)


def _real_data_dirs():
    """The data folders a real server here would use: data-folder.txt's, and the %LOCALAPPDATA% ones."""
    out = []
    try:
        with open(os.path.join(ROOT, "data-folder.txt"), encoding="utf-8-sig") as f:
            d = f.readline().strip().strip('"')
        if d:
            out.append(os.path.expandvars(d))
    except OSError:
        pass
    base = os.environ.get("LOCALAPPDATA")
    if base:
        out += [os.path.join(base, "StormAmp"), os.path.join(base, "StormAmp Data")]
    return [os.path.normcase(os.path.abspath(d)) for d in out]


REAL = _real_data_dirs()

_tmp = None
if not os.environ.get("STORMAMP_DATA"):
    _tmp = tempfile.mkdtemp(prefix="stormamp-test-data-")
    with open(os.path.join(_tmp, "settings.json"), "w", encoding="utf-8") as _f:
        _f.write("{}")      # (auth.py starts with none at all too; a damaged one stops it)
    os.environ["STORMAMP_DATA"] = _tmp
os.environ.setdefault("STORMAMP_NO_PLEX", "1")

if os.path.normcase(os.path.abspath(os.environ["STORMAMP_DATA"])) in REAL:
    sys.exit("tests/_isolate.py: STORMAMP_DATA is the real data folder; a check never runs there")


def free_port():
    with socket.socket() as s:
        s.bind(("127.0.0.1", 0))
        return s.getsockname()[1]


def serve(app):
    """A throwaway StormAmp server on a port the system picks as it binds (audit 2026-11-27, M23: free_port() picks
    one, lets it go, and the server binds it later, so another program could take it in between). app.PORT and
    PPE_PORT are set to the port it got (app.py reads PORT as it uses it). Serves on its own thread."""
    import threading
    srv = app.Server(("127.0.0.1", 0), app.Handler)
    app.PORT = srv.server_address[1]
    os.environ["PPE_PORT"] = str(app.PORT)
    threading.Thread(target=srv.serve_forever, daemon=True).start()
    return srv


# ---------------------------------------------------------------- the tripwire
_hits = []


def _real(path):
    try:
        p = os.path.normcase(os.path.abspath(os.fspath(path)))
    except (TypeError, ValueError):
        return False        # (a file descriptor, say)
    return any(p == d or p.startswith(d + os.sep) for d in REAL)


def _trip(what, path):
    msg = f"tests/_isolate.py: refused {what} {path!r}: the real data folder"
    _hits.append(msg)
    print(msg, file=sys.stderr, flush=True)
    raise PermissionError(msg)


def _writes(mode):
    return any(c in str(mode) for c in "wax+")


_open = builtins.open


def _guarded_open(file, mode="r", *a, **k):
    if _writes(mode) and _real(file):
        _trip("writing", file)
    return _open(file, mode, *a, **k)


builtins.open = io.open = _guarded_open

_os_open = os.open


def _guarded_os_open(path, flags, *a, **k):
    if flags & (os.O_WRONLY | os.O_RDWR | os.O_CREAT | os.O_APPEND | os.O_TRUNC) and _real(path):
        _trip("writing", path)
    return _os_open(path, flags, *a, **k)


os.open = _guarded_os_open


def _wrap(name, n_paths):
    real_fn = getattr(os, name)

    def guarded(*a, **k):
        for p in a[:n_paths]:
            if _real(p):
                _trip(name, p)
        return real_fn(*a, **k)
    setattr(os, name, guarded)


for _name, _n in (("replace", 2), ("rename", 2), ("remove", 1), ("unlink", 1), ("rmdir", 1), ("mkdir", 1),
                  ("makedirs", 1), ("utime", 1)):
    _wrap(_name, _n)


@atexit.register
def _report():
    if _tmp:
        shutil.rmtree(_tmp, True)
    if _hits:
        print(f"tests/_isolate.py: {len(_hits)} write(s) to the real data folder were refused", file=sys.stderr, flush=True)
        sys.stdout.flush()
        os._exit(3)
