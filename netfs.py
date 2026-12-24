"""Music folders on another computer or a NAS, reached over the network (Settings › Folders › Network Folder, 24 Dec 2026).

The owner picks the shared folder in the page and signs in to it there: nothing to mount, no command line. On Windows,
Windows itself is signed in to the other computer and a path like \\\\nas\\Music is then an ordinary one. On Linux (the
Docker image) a container can't mount a share without extra rights, so the smbprotocol package talks to it directly;
such a folder's paths are written //nas/Music/... and only the functions here can use them.

So a feature that works on a network folder uses these in place of os's: isfile, isdir, exists, getmtime, scandir, walk,
makedirs, rename, replace, remove, near (a file as a local path, for ffmpeg) and store (a finished file put there and
read back to check it). For any other path they are os's own.

Nothing is changed in a network folder until the owner turns on "Let StormAmp Change Files" for it: those here that
change something refuse until then, whatever asked (must_change).
"""
import contextlib
import hashlib
import os
import re
import shutil
import socket
import struct
import tempfile
import threading
import time
import uuid
from concurrent.futures import ThreadPoolExecutor

WINDOWS = os.name == "nt"
TIMEOUT = 10            # s to reach the other computer
RETRY = 30              # s it's left alone after it couldn't be reached or refused the sign-in (a page asks often, and
                        # wrong passwords over and over lock accounts)
HOST = re.compile(r"[A-Za-z0-9](?:[A-Za-z0-9._-]{0,252}[A-Za-z0-9])?")
_BAD_NAME = re.compile(r'[\\/:*?"<>|\x00-\x1f]')


class NetError(OSError):
    """Something the owner can put right, in words for the page. kind: signin, away, denied, missing, conflict, off, other."""

    def __init__(self, said, kind="other"):
        super().__init__(said)
        self.said, self.kind = said, kind

    def __str__(self):
        return self.said


# ---------------------------------------------------------------- what's set up (app.py says, from settings.json)
_lock = threading.RLock()
_logins = {}            # host, lower case -> _Login
_roots = []             # [(a folder in one shape to compare, may its files be changed)]
_work = [None]          # where copies for ffmpeg go


def setup(logins, folders, work=None):
    """logins: [{"host", "user", "password"}]; folders: [{"path", "write"}]."""
    with _lock:
        was = dict(_logins)
        _logins.clear()
        for x in logins:
            old = was.pop(x["host"].lower(), None)
            same = old and (old.user, old.password) == (x.get("user") or "", x.get("password") or "")
            _logins[x["host"].lower()] = old if same else _Login(x["host"], x.get("user"), x.get("password"))
            if old and not same:
                old.close()
        for old in was.values():
            old.close()
        _roots[:] = [(_cmp(f["path"]), bool(f.get("write"))) for f in folders]
        if work:
            _work[0] = work


def _cmp(p):
    return re.sub(r"/+", "/", (p or "").replace("\\", "/")).rstrip("/").lower()


def host_of(p):
    m = re.match(r"(?:\\\\|//)([^\\/]+)", p or "")
    return m.group(1).lower() if m else None


def ours(p):
    """The network folder set up here that this path is in: (its path to compare, may be changed), or None."""
    want = _cmp(p)
    with _lock:
        fit = [r for r in _roots if want == r[0] or want.startswith(r[0] + "/")]
    return max(fit, key=lambda r: len(r[0])) if fit else None


def may_change(p):
    """False only for a path in a network folder whose files the owner hasn't let StormAmp change."""
    r = ours(p)
    return r[1] if r else True


def must_change(p):
    """Raises NetError if this path is in a network folder whose files may not be changed."""
    if not may_change(p) or (is_net(p) and not ours(p)):
        raise NetError("Let StormAmp Change Files is off for that network folder", "off")


def is_net(p):
    """A path only the functions here can use (Linux, //host/share/...)."""
    return not WINDOWS and bool(re.match(r"(?:\\\\|//)[^\\/]", p or ""))


def join(host, share, *rest):
    """A folder's path as this server writes it."""
    sep = "\\" if WINDOWS else "/"
    return sep * 2 + sep.join([host, share, *[x for x in rest if x]])


def check_parts(parts):
    """The names of a share and the folders under it, as the page sends them: only names, never a way out of them."""
    if not isinstance(parts, list) or len(parts) > 40:
        raise NetError("That isn't a folder")
    for x in parts:
        if not isinstance(x, str) or not x.strip() or x in (".", "..") or len(x) > 255 or _BAD_NAME.search(x):
            raise NetError("That isn't a folder's name")
    return parts


# ---------------------------------------------------------------- signing in
class _Login:
    """One computer and the name and password for it."""

    def __init__(self, host, user="", password=""):
        self.host, self.user, self.password = host, user or "", password or ""
        self.lock, self.down, self.joined = threading.Lock(), None, False
        self.cache = {}                 # (smbclient's connections: this sign-in's own, so another can't be used for it)

    def kw(self):
        return {"username": self.user, "password": self.password, "connection_cache": self.cache, "connection_timeout": TIMEOUT}

    def ready(self, again=False):
        """Signed in, or NetError saying why not (the same answer for RETRY seconds)."""
        with self.lock:
            if self.down and not again and time.time() < self.down[0]:
                raise self.down[1]
            self.down = None
            try:
                if WINDOWS:
                    if not self.joined or again:
                        try:                    # (Windows itself takes most of a minute to say a computer isn't there)
                            socket.create_connection((self.host, 445), timeout=TIMEOUT / 2).close()
                        except OSError:
                            raise NetError(f"Couldn't reach {self.host}: is it on, and sharing folders?", "away") from None
                        _win_join(self.host, self.user, self.password)
                        self.joined = True
                else:
                    _register(self)
            except NetError as e:
                self.down = (time.time() + RETRY, e)
                raise

    def lost(self):
        self.joined = False

    def close(self):
        if WINDOWS or not self.cache:
            return
        for c in list(self.cache.values()):
            try:
                c.disconnect()
            except Exception:                   # (gone already)
                pass
        self.cache.clear()


def _register(login):
    if not login.user:                          # (as a guest nothing's signed, so nothing could tell a stand-in from the real one)
        raise NetError(f"Type a username and password for {login.host}", "signin")
    import smbclient
    try:
        smbclient.register_session(login.host, **login.kw())
    except Exception as e:
        raise _said(e, login.host) from None


def _said(e, host):
    """Any of smbprotocol's errors as a NetError (its own OSErrors, for a file, stay as they are: _run)."""
    if isinstance(e, NetError):
        return e
    text, name = str(e), type(e).__name__
    if name in ("LogonFailure", "SMBAuthenticationError") or "LOGON_FAILURE" in text or "0xc000006d" in text.lower():
        return NetError(f"{host} didn't take that username and password", "signin")
    if "non-guest" in text or "as a guest" in text:
        return NetError(f"{host} doesn't know that username, and only let it in as a guest. Use an account it has", "signin")
    if re.search(r"ACCOUNT_LOCKED|0xc0000234", text, re.I):
        return NetError(f"{host} has locked that account for now, after too many wrong passwords", "signin")
    if re.search(r"ACCOUNT_RESTRICTION|ACCOUNT_DISABLED|LOGON_TYPE_NOT_GRANTED|PASSWORD_EXPIRED|PASSWORD_MUST_CHANGE", text):
        return NetError(f"{host} won't let that account in over the network (an account needs a password, and must be allowed to)", "signin")
    if name == "BadNetworkName" or "BAD_NETWORK_NAME" in text:
        return NetError("There's no shared folder of that name there", "missing")
    if name == "AccessDenied" or "ACCESS_DENIED" in text:
        return NetError(f"{host} doesn't let that account in there", "denied")
    if isinstance(e, (ValueError, OSError)) or name in ("SMBConnectionClosed", "TransportError"):
        return NetError(f"Couldn't reach {host}: is it on, and sharing folders?", "away")
    return NetError(f"{host} said: {text[:200]}")


def _login_for(p):
    with _lock:
        x = _logins.get(host_of(p) or "")
    if not x:
        raise NetError(f"StormAmp isn't signed in to {host_of(p)}", "signin")
    return x


def _run(p, fn, login=None):
    """fn(smbclient, its keywords) for a network path. A file's own trouble (not there, in use) is an OSError as from os;
    trouble with the computer is a NetError."""
    import smbclient
    from smbprotocol.exceptions import SMBOSError
    login = login or _login_for(p)
    login.ready()
    try:
        return fn(smbclient, login.kw())
    except SMBOSError:
        raise
    except Exception as e:
        raise _said(e, login.host) from None


# ---------------------------------------------------------------- Windows' own
_WIN_SAYS = {
    5: ("{h} doesn't let that account in there", "denied"), 53: ("Couldn't reach {h}: is it on, and sharing folders?", "away"),
    67: ("There's no shared folder of that name there", "missing"), 86: ("{h} didn't take that username and password", "signin"),
    1326: ("{h} didn't take that username and password", "signin"), 1327: ("{h} won't let that account in over the network (an account needs a password)", "signin"),
    1331: ("That account is turned off on {h}", "signin"), 1909: ("{h} has locked that account for now, after too many wrong passwords", "signin"),
    2202: ("That isn't a username {h} could have", "signin"),
    1219: ("This PC is already signed in to {h} as someone else. Leave the username and password empty to use that sign-in", "conflict"),
    1272: ("Windows won't connect to {h} without a username and password", "signin")}


def _win_error(code, host):
    text, kind = _WIN_SAYS.get(code, ("Couldn't reach {h} (Windows error " + str(code) + ")", "away"))
    return NetError(text.format(h=host), kind)


def _win_join(host, user, password):
    """Sign this Windows account in to the other computer, until it signs out (kept nowhere by Windows). With no name,
    whatever sign-in Windows has for it is used."""
    if not user:
        return
    import ctypes
    from ctypes import wintypes

    class NETRESOURCEW(ctypes.Structure):
        _fields_ = [("dwScope", wintypes.DWORD), ("dwType", wintypes.DWORD), ("dwDisplayType", wintypes.DWORD),
                    ("dwUsage", wintypes.DWORD), ("lpLocalName", wintypes.LPWSTR), ("lpRemoteName", wintypes.LPWSTR),
                    ("lpComment", wintypes.LPWSTR), ("lpProvider", wintypes.LPWSTR)]
    r = NETRESOURCEW(dwType=0, lpRemoteName=f"\\\\{host}\\IPC$")
    CONNECT_TEMPORARY = 4
    code = ctypes.WinDLL("mpr").WNetAddConnection2W(ctypes.byref(r), password, user, CONNECT_TEMPORARY)
    if code:
        raise _win_error(code, host)


def _win_shares(host):
    import ctypes
    from ctypes import wintypes

    class SHARE_INFO_1(ctypes.Structure):
        _fields_ = [("name", wintypes.LPWSTR), ("type", wintypes.DWORD), ("remark", wintypes.LPWSTR)]
    api = ctypes.WinDLL("netapi32")
    buf, n, total = ctypes.POINTER(SHARE_INFO_1)(), wintypes.DWORD(), wintypes.DWORD()
    code = api.NetShareEnum(ctypes.c_wchar_p("\\\\" + host), 1, ctypes.byref(buf), 0xFFFFFFFF, ctypes.byref(n), ctypes.byref(total), None)
    if code:
        raise _win_error(code, host)
    try:
        return [(buf[i].name, buf[i].type) for i in range(n.value)]
    finally:
        api.NetApiBufferFree(buf)


# ---------------------------------------------------------------- the shares a computer has (Linux: asked by hand)
# NetrShareEnum (MS-SRVS), over the computer's \\srvsvc pipe: smbprotocol opens the pipe, and has no call for it.
_SRVSVC = uuid.UUID("4b324fc8-1670-01d3-1278-5a47bf6ee188").bytes_le + struct.pack("<HH", 3, 0)
_NDR = uuid.UUID("8a885d04-1ceb-11c9-9fe8-08002b104860").bytes_le + struct.pack("<I", 2)


def _rpc(kind, call, body):
    return struct.pack("<BBBBIHHI", 5, 0, kind, 3, 0x10, 16 + len(body), 0, call) + body


def _bind_pdu():
    return _rpc(11, 1, struct.pack("<HHIB3xHBx", 4280, 4280, 0, 1, 0, 1) + _SRVSVC + _NDR)


def _enum_pdu(host):
    name = ("\\\\" + host + "\0").encode("utf-16-le")
    n = len(name) // 2
    stub = struct.pack("<IIII", 0x20000, n, 0, n) + name + b"\0" * (-len(name) % 4)
    stub += struct.pack("<IIIII", 1, 1, 0x20004, 0, 0) + struct.pack("<III", 0xFFFFFFFF, 0x20008, 0)
    return _rpc(0, 2, struct.pack("<IHH", len(stub), 0, 15) + stub)


def _read_pdu(pipe):
    """One answer, its pieces put together: (its kind, what's in it after the RPC header)."""
    out, have = b"", b""
    while True:
        while len(have) < 16 or len(have) < struct.unpack_from("<H", have, 8)[0]:
            more = pipe.read(65536)
            if not more:
                raise ValueError("the answer was cut short")
            have += more
        kind, flags, size = have[2], have[3], struct.unpack_from("<H", have, 8)[0]
        if size < 16:
            raise ValueError("not an RPC answer")
        out += have[24:size] if kind == 2 else have[16:size]
        have = have[size:]
        if flags & 2:
            return kind, out


def _shares_in(stub):
    """[(name, type)] from NetrShareEnum's answer (level 1)."""
    at = 0

    def u32():
        nonlocal at
        v = struct.unpack_from("<I", stub, at)[0]
        at += 4
        return v

    def text():
        nonlocal at
        u32(), u32()
        n = u32() * 2
        if at + n > len(stub):
            raise ValueError("the answer was cut short")
        s = stub[at:at + n].decode("utf-16-le", "replace").rstrip("\0")
        at += n + (-n % 4)
        return s
    u32(), u32()
    if not u32():
        return []
    count, there = u32(), u32()
    if not there or not count:
        return []
    if u32() != count or count > 10000:
        raise ValueError("not a list of shares")
    rows = [(u32(), u32(), u32()) for _ in range(count)]
    out = []
    for name, kind, remark in rows:
        s = text() if name else ""
        if remark:
            text()
        out.append((s, kind))
    return out


def _smb_shares(login):
    def ask(smb, kw):
        with smb.open_file(f"\\\\{login.host}\\IPC$\\srvsvc", mode="r+b", buffering=0, file_type="pipe", share_access="rw", **kw) as pipe:
            pipe.write(_bind_pdu())
            if _read_pdu(pipe)[0] != 12:
                raise ValueError("it wouldn't list its shares")
            pipe.write(_enum_pdu(login.host))
            kind, stub = _read_pdu(pipe)
            if kind != 2:
                raise ValueError("it wouldn't list its shares")
            return _shares_in(stub)
    return _run(None, ask, login)


class Visit:
    """A look at another computer with a name and password that aren't saved yet (or are): sign in, list, look."""

    def __init__(self, host, user="", password=""):
        if not HOST.fullmatch(host or ""):
            raise NetError("Type the computer's name or address, like 192.168.1.20 or nas")
        self.login = _Login(host, user, password)
        self.host = host

    def sign_in(self):
        self.login.ready(again=True)

    def shares(self):
        """The shared folders it lists, A to Z ([] if it won't say: one can still be typed)."""
        try:
            got = _win_shares(self.host) if WINDOWS else _smb_shares(self.login)
        except NetError as e:
            if e.kind in ("signin", "away", "conflict"):
                raise
            return []
        except (OSError, ValueError, struct.error, IndexError):
            return []
        return sorted((n for n, kind in got if kind & 0xFFFF == 0 and not kind & 0x80000000 and not n.endswith("$") and not _BAD_NAME.search(n)), key=str.lower)

    def path(self, parts):
        return join(self.host, *check_parts(parts))

    def folders(self, parts):
        """The folders in one: [name], A to Z."""
        out = [e.name for e in self._scan(self.path(parts)) if e.is_dir() and not e.name.startswith((".", "$", "#", "@"))
               and e.name != "System Volume Information"]
        return sorted(out, key=str.lower)

    def _scan(self, p):
        try:
            return list(_scan(p, self.login)) if not WINDOWS else list(os.scandir(p))
        except NetError:
            raise
        except PermissionError:
            raise NetError(f"{self.host} doesn't let that account in there", "denied") from None
        except OSError as e:
            if e.errno == 13 or getattr(e, "winerror", None) == 5:
                raise NetError(f"{self.host} doesn't let that account in there", "denied") from None
            raise NetError("That folder isn't there", "missing") from None

    def has(self, p):
        """Is this file there?"""
        try:
            if WINDOWS:
                return os.path.isfile(p)
            return _run(p, lambda smb, kw: smb.path.isfile(_unc(p), **kw), self.login)
        except NetError as e:
            if e.kind in ("signin", "away"):
                raise
            return False
        except OSError:
            return False

    def try_write(self, p):
        """Make a small file in this folder and delete it again: NetError if it can't."""
        name = p.rstrip("\\/") + ("\\" if WINDOWS else "/") + f".stormamp-test-{uuid.uuid4().hex[:12]}"
        try:
            if WINDOWS:
                with open(name, "xb") as f:
                    f.write(b"StormAmp")
                os.remove(name)
                return
            def go(smb, kw):
                with smb.open_file(_unc(name), mode="xb", **kw) as f:
                    f.write(b"StormAmp")
                smb.remove(_unc(name), **kw)
            _run(p, go, self.login)
        except NetError as e:
            if e.kind in ("signin", "away"):
                raise
            raise NetError(f"{self.host} lets that account read the folder but not change it. Allow it to change files there, then try again", "denied") from None
        except OSError:
            raise NetError(f"{self.host} lets that account read the folder but not change it. Allow it to change files there, then try again", "denied") from None

    def close(self):
        self.login.close()


def find(hosts, first=(), timeout=0.6, limit=12):
    """The computers among these that share folders (they answer on SMB's port, 445): [{"host", "name"}], `first` ones
    first. All of them within `limit` seconds."""
    until = time.time() + limit

    def one(h):
        if time.time() > until:
            return None
        try:
            with socket.create_connection((h, 445), timeout=timeout):
                return h
        except OSError:
            return None
    want = list(dict.fromkeys([*first, *hosts]))[:1100]
    with ThreadPoolExecutor(64) as ex:
        got = [h for h in ex.map(one, want) if h]

    def name(h):
        try:
            n = socket.gethostbyaddr(h)[0]
            return "" if n == h else n.split(".")[0]
        except OSError:
            return ""
    ex = ThreadPoolExecutor(16)                 # (names only if they come quickly: a slow look-up isn't waited for)
    futs = [(h, ex.submit(name, h)) for h in got[:60]]
    stop, out = time.time() + 3, []
    for h, f in futs:
        try:
            n = f.result(timeout=max(0.01, stop - time.time()))
        except Exception:
            n = ""
        out.append({"host": h, "name": n})
    ex.shutdown(wait=False, cancel_futures=True)
    return out


# ---------------------------------------------------------------- os's functions, for any path
def _unc(p):
    return p.replace("/", "\\")


class _Entry:
    """One of scandir's, as os.DirEntry."""

    def __init__(self, folder, name, is_dir, size, mtime):
        self.name, self.path, self._dir = name, folder.rstrip("/") + "/" + name, is_dir
        self._stat = os.stat_result((0, 0, 0, 0, 0, 0, size, mtime, mtime, mtime))

    def is_dir(self):
        return self._dir

    def is_file(self):
        return not self._dir

    def stat(self):
        return self._stat


def _scan(p, login=None):
    def go(smb, kw):
        out = []
        for e in smb.scandir(_unc(p), **kw):
            i = e.smb_info
            if int(i.file_attributes) & 0x400:       # (a link to somewhere else: not followed, as it may lead anywhere)
                continue
            out.append(_Entry(p, e.name, bool(int(i.file_attributes) & 0x10), int(i.end_of_file), i.last_write_time.timestamp()))
        return out
    return _run(p, go, login)


def scandir(p):
    return iter(_scan(p)) if is_net(p) else os.scandir(p)


def walk(p):
    """os.walk, top down (folders may be taken out of the list, as with os's)."""
    if not is_net(p):
        yield from os.walk(p)
        return
    try:
        got = _scan(p)
    except NetError:                    # (the computer itself: not an empty folder)
        raise
    except OSError:
        return
    dirs, files = [e.name for e in got if e.is_dir()], [e.name for e in got if e.is_file()]
    yield p, dirs, files
    for d in dirs:
        yield from walk(p.rstrip("/") + "/" + d)


def _is(kind, p):
    if not is_net(p):
        return getattr(os.path, kind)(p)
    try:
        return _run(p, lambda smb, kw: getattr(smb.path, kind)(_unc(p), **kw))
    except NetError:
        raise
    except OSError:
        return False


# (these raise a NetError when the other computer can't be asked: "not there" and "can't tell" aren't the same, and what
# asks is often about to write)
def isfile(p):
    return _is("isfile", p)


def isdir(p):
    return _is("isdir", p)


def exists(p):
    return _is("exists", p)


def getmtime(p):
    return _run(p, lambda smb, kw: smb.stat(_unc(p), **kw)).st_mtime if is_net(p) else os.path.getmtime(p)


def seen(p):
    """Is this folder there from here? Never raises. A network folder's computer is signed in to first."""
    if not p:
        return False
    try:
        if is_net(p):
            return isdir(p)
        if WINDOWS and ours(p) and not os.path.isdir(p):
            login = _login_for(p)
            login.lost()
            login.ready()
        return os.path.isdir(p)
    except OSError:
        return False


def trouble(p):
    """Why a network folder can't be used just now, in words ("" if it can, or it isn't one of ours)."""
    if not ours(p):
        return ""
    try:
        _login_for(p).ready()
        return "" if (isdir(p) if is_net(p) else os.path.isdir(p)) else "The folder isn't there any more"
    except OSError as e:
        return str(e)


def makedirs(p):
    must_change(p)
    if is_net(p):
        return _run(p, lambda smb, kw: smb.makedirs(_unc(p), exist_ok=True, **kw))
    os.makedirs(p, exist_ok=True)


def rename(a, b):
    """Never over a file that's there (os's on Linux would: it's looked for first)."""
    must_change(a), must_change(b)
    if is_net(a) != is_net(b) or (is_net(a) and host_of(a) != host_of(b)):
        raise OSError("a file can't be renamed from one place to the other")
    if is_net(a):
        return _run(a, lambda smb, kw: smb.rename(_unc(a), _unc(b), **kw))
    if not WINDOWS and os.path.exists(b):
        raise FileExistsError(17, "it's there already", b)
    os.rename(a, b)


def remove(p, made=False):
    """made: a file StormAmp made there a moment ago, tidied away even if the switch was turned off meanwhile."""
    if not made:
        must_change(p)
    return _run(p, lambda smb, kw: smb.remove(_unc(p), **kw)) if is_net(p) else os.remove(p)


def ends(p, n, want_tail=lambda head: True):
    """(the first n bytes, the last n of what's after them): for a quick look inside a file. want_tail(head): False
    leaves the end unread."""
    f = _open(p, "rb")
    try:
        f.seek(0, 2)
        size = f.tell()
        f.seek(0)
        head = f.read(n)
        tail = b""
        if size > n and want_tail(head):
            f.seek(max(n, size - n))
            tail = f.read(n)
        return head, tail
    finally:
        f.close()


def _open(p, mode):
    if not is_net(p):
        return open(p, mode)
    if mode != "rb":
        must_change(p)
    return _run(p, lambda smb, kw: smb.open_file(_unc(p), mode=mode, share_access="r", **kw))


def _digest(f):
    h = hashlib.sha256()
    while True:
        b = f.read(1 << 20)
        if not b:
            return h.digest()
        h.update(b)


@contextlib.contextmanager
def _guard(p):
    """What goes wrong part way through a file, in the same words as elsewhere."""
    try:
        yield
    except OSError:
        raise
    except Exception as e:
        raise _said(e, host_of(p)) from None


@contextlib.contextmanager
def near(p):
    """This file as one programs like ffmpeg can open: itself, or a copy of a network folder's, gone afterwards."""
    if not is_net(p):
        yield p
        return
    with workspace() as d:
        out = os.path.join(d, "in" + os.path.splitext(p)[1])
        with _guard(p):
            with _open(p, "rb") as src, open(out, "wb") as dst:
                shutil.copyfileobj(src, dst, 1 << 20)
        yield out


@contextlib.contextmanager
def workspace():
    if _work[0]:
        os.makedirs(_work[0], exist_ok=True)
    d = tempfile.mkdtemp(prefix="net-", dir=_work[0])
    try:
        yield d
    finally:
        shutil.rmtree(d, ignore_errors=True)


def store(local, p):
    """Put a finished local file at p, in a network folder: written beside it under another name, read back and compared,
    then given its own name. Never over a file that's there."""
    must_change(p)
    tmp = p + ".part"
    try:
        with _guard(p):
            with open(local, "rb") as src, _open(tmp, "wb") as dst:
                shutil.copyfileobj(src, dst, 1 << 20)
            with open(local, "rb") as a, _open(tmp, "rb") as b:
                if _digest(a) != _digest(b):
                    raise OSError("what was written there isn't what was sent")
        rename(tmp, p)
    except BaseException:
        try:
            remove(tmp, made=True)
        except OSError:
            pass
        raise
