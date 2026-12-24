"""Settings › Folders › Network Folder (the owner's, 24 Dec 2026): Plex's music folder found on another computer, signed in
to and picked in the page, so the features that change files work where StormAmp can't see it (Docker, a NAS, another PC).

The files themselves are netfs.py's; this is what the window does: look for computers that share folders, sign in to one,
find the folder Plex's songs are in (by looking for some of them), and keep it. Settings ("netFolders"):
{"logins": [{"host", "user", "key" (dpapi)}], "folders": [{"plex", "path", "write"}]}, and a pair in Settings › Folders,
which is what sends Plex's paths there. The password is never given back to the page.
"""
import ipaddress
import threading
import time
import urllib.parse

import dpapi
import netfs
import paths as pathmap

SAMPLES = 8             # songs of Plex's looked for in a folder
LOOK = 20               # s spent looking for the music by itself, at most
KEEP = 900              # s a sign-in that isn't saved yet is kept while the window's used


class NetFolders:
    def __init__(self, app, work):
        """app: app.py (its settings, library and folders)."""
        self.app, self.work = app, work
        self.lock, self.scan_lock = threading.RLock(), threading.Lock()
        self.visits = {}                # host, lower case -> (netfs.Visit, when last used)
        self.last = {"at": 0.0, "got": None}

    # ---- kept
    def cfg(self):
        c = self.app.auth.settings.get("netFolders") or {}
        return {"logins": list(c.get("logins") or []), "folders": list(c.get("folders") or [])}

    def load(self):
        """Tell netfs.py what's set up (at the start, and after each change)."""
        c = self.cfg()
        logins = []
        for x in c["logins"]:
            try:
                logins.append({"host": x["host"], "user": x.get("user") or "", "password": dpapi.unprotect(x["key"]) if x.get("key") else ""})
            except (OSError, ValueError, KeyError) as e:       # (another server's settings, say: it has to be signed in to again)
                print(f"Network folder: the saved sign-in to {x.get('host')} can't be read ({e})", flush=True)
        netfs.setup(logins, c["folders"], self.work)

    def _save(self, c):
        used = {netfs.host_of(f["path"]) for f in c["folders"]}
        c["logins"] = [x for x in c["logins"] if x["host"].lower() in used]
        self.app.auth.save_setting("netFolders", c if c["folders"] else None)
        self.load()

    # ---- what the window shows
    def targets(self):
        """Plex's folders that could be one: its music folders (and on Windows its music videos folder: on Linux nothing
        there works in a network folder yet)."""
        c = self.cfg()
        kept = {netfs._cmp(f["plex"]): f for f in c["folders"]}
        got = [{**f, "kind": "music"} for f in self.app.music_folders()]
        if netfs.WINDOWS:
            v = self.app.video_folder()
            if v["plex"]:
                got.append({**v, "name": "Music Videos", "kind": "video"})
        out = []
        for f in got:
            k = kept.get(netfs._cmp(f["plex"]))
            if k and netfs._cmp(k["path"]) != netfs._cmp(f["path"]):
                k = None                # (pointed somewhere else since, in Settings › Folders)
            seen = f["seen"]
            out.append({"plex": f["plex"], "name": f["name"], "kind": f["kind"], "path": f["path"], "seen": seen,
                        "net": {"host": netfs.host_of(k["path"]), "write": bool(k.get("write")),
                                "trouble": "" if seen else netfs.trouble(k["path"])} if k else None})
        return out

    def status(self):
        return {"targets": self.targets(), "logins": [{"host": x["host"], "user": x.get("user") or ""} for x in self.cfg()["logins"]],
                "linux": not netfs.WINDOWS}

    # ---- Find On Network
    def near_by(self):
        """(computers to name first, the home networks to look through): the networks this server is on, and those Plex and
        Tidarr are on - in Docker the server's own is Docker's, with nothing else on it."""
        first, nets = [], []
        for url in ((self.app.plex_config() or {}).get("url"), self.app.tidarr_cfg().get("url")):
            h = urllib.parse.urlsplit(url or "").hostname
            if h and netfs.HOST.fullmatch(h) and h not in first:
                first.append(h)
        for a in [*first, *self.app.lan_addresses()]:
            try:
                ip = ipaddress.ip_address(a)
            except ValueError:
                continue
            if ip.version == 4 and ip.is_private and not ip.is_loopback and not ip.is_link_local:
                n = ipaddress.ip_network(f"{a}/24", strict=False)
                if n not in nets:
                    nets.append(n)
        return first, nets[:4]

    def find(self):
        if time.time() - self.last["at"] < 20 and self.last["got"] is not None:
            return self.last["got"]
        if not self.scan_lock.acquire(blocking=False):
            raise self.app.ApiError(429, "Already looking: give it a few seconds")
        try:
            first, nets = self.near_by()
            mine = set(self.app.lan_addresses())
            found = netfs.find([str(h) for n in nets for h in n.hosts() if str(h) not in mine], [h for h in first if h not in ("localhost", "127.0.0.1")])
            plexes = {urllib.parse.urlsplit((self.app.plex_config() or {}).get("url") or "").hostname}
            got = {"found": [{**f, "plex": f["host"] in plexes} for f in found], "looked": [str(n) for n in nets]}
            self.last.update(at=time.time(), got=got)
            return got
        finally:
            self.scan_lock.release()

    # ---- signing in, and looking
    def connect(self, host, user, password):
        """Sign in (nothing's saved yet) -> {"host", "shares", "found": [{"plex", "parts", "hits", "of"}]}."""
        host = str(host or "").strip().strip("\\/")
        user, given = str(user or "").strip(), str(password or "")
        if len(user) > 256 or len(given) > 512 or "\0" in user + given:
            raise netfs.NetError("That username or password is too long")
        if user and not given:                      # (none typed: the saved one, only for the very same account there)
            x = next((x for x in self.cfg()["logins"] if x["host"].lower() == host.lower() and (x.get("user") or "") == user), None)
            if x and x.get("key"):
                given = dpapi.unprotect(x["key"])
        v = netfs.Visit(host, user, given)
        v.sign_in()
        shares = v.shares()
        with self.lock:
            for k in [k for k, (o, at) in self.visits.items() if time.time() - at > KEEP or k == host.lower()]:
                self.visits.pop(k)[0].close()
            self.visits[host.lower()] = (v, time.time())
        return {"host": host, "shares": shares, "found": self.search(v, shares)}

    def visit(self, host):
        k = str(host or "").lower()
        with self.lock:
            got = self.visits.get(k)
            if got and time.time() - got[1] <= KEEP:
                self.visits[k] = (got[0], time.time())
                return got[0]
        raise netfs.NetError("That sign-in has run out: press Connect again", "again")

    def samples(self, plexp):
        """Some of Plex's songs in this folder of its, spread through it: [[artist folder, album folder, file], ...]."""
        base = netfs._cmp(plexp)
        lib = self.app.library()
        fit = [f for t in lib.tracks if (f := t.get("file") or "") and netfs._cmp(f).startswith(base + "/")]
        n = len(pathmap.clean(plexp).replace("\\", "/").rstrip("/"))
        step = max(1, len(fit) // SAMPLES)
        return [[x for x in f.replace("\\", "/")[n:].split("/") if x] for f in fit[step // 2::step][:SAMPLES]]

    @staticmethod
    def hits(v, parts, songs):
        base, sep = v.path(parts), "\\" if netfs.WINDOWS else "/"
        return sum(1 for s in songs if v.has(base + sep + sep.join(s)))

    def search(self, v, shares):
        """Where Plex's music is among these shares, without being told: each share, and each folder straight in it, is tried
        with a few of Plex's songs. For each of Plex's music folders, the best one."""
        until, out = time.time() + LOOK, []
        for t in self.targets():
            songs = self.samples(t["plex"]) if t["kind"] == "music" else []
            if not songs:
                continue
            last = pathmap.clean(t["plex"]).replace("\\", "/").rstrip("/").split("/")[-1].lower()
            best = None

            def look(parts):
                nonlocal best
                # (two songs first: most folders have neither)
                n = self.hits(v, parts, songs[:2]) and self.hits(v, parts, songs)
                if n and (not best or n > best["hits"]):
                    best = {"plex": t["plex"], "parts": parts, "hits": n, "of": len(songs)}
            order = sorted(shares, key=lambda s: (s.lower() != last, s.lower()))
            for s in order:
                if time.time() > until or (best and best["hits"] == best["of"]):
                    break
                look([s])
            for s in order:
                if best or time.time() > until:
                    break
                try:
                    subs = v.folders([s])[:200]
                except netfs.NetError as e:
                    if e.kind in ("signin", "away"):
                        raise
                    continue
                for d in sorted(subs, key=lambda d: (d.lower() != last, d.lower())):
                    if (best and best["hits"] == best["of"]) or time.time() > until:
                        break
                    look([s, d])
            if best:
                out.append(best)
        return out

    def _target(self, plexp):
        t = next((t for t in self.targets() if t["plex"] == plexp), None)
        if not t:
            raise netfs.NetError("Plex doesn't have that folder any more")
        return t

    def check(self, host, parts, plexp):
        """How many of a few of Plex's songs are in this folder: {"hits", "of"} (of 0: none to look for)."""
        t = self._target(plexp)
        songs = self.samples(t["plex"]) if t["kind"] == "music" else []
        return {"hits": self.hits(self.visit(host), parts, songs), "of": len(songs)}

    # ---- using one
    def link(self, host, parts, plexp):
        """Use this folder for Plex's `plexp`: the sign-in is saved, and the pair. Files there aren't changed until
        write() says they may be."""
        v = self.visit(host)
        got = self.check(host, parts, plexp)
        if got["of"] and not got["hits"]:
            raise netfs.NetError("None of the songs Plex has are in that folder, so it isn't the one. Choose the folder your artists' folders are in", "wrong")
        v.folders(parts)                            # (it's there, and may be read)
        path = v.path(parts)
        with self.lock:
            c = self.cfg()
            c["logins"] = [x for x in c["logins"] if x["host"].lower() != v.host.lower()]
            c["logins"].append({"host": v.host, "user": v.login.user, "key": dpapi.protect(v.login.password) if v.login.password else None})
            c["folders"] = [f for f in c["folders"] if netfs._cmp(f["plex"]) != netfs._cmp(plexp)] + [{"plex": plexp, "path": path, "write": False}]
            self._save(c)
            self._pair(plexp, path)
        print(f"Network folder: Plex's {plexp} is {path} from here", flush=True)
        return got

    def _pair(self, plexp, path):
        f = dict(self.app.auth.settings.get("folders") or {})
        f["pathMap"] = [x for x in f.get("pathMap") or [] if netfs._cmp(x.get("from")) != netfs._cmp(plexp)] + ([{"from": plexp, "to": path}] if path else []) or None
        f["folderFor"] = {k: x for k, x in (f.get("folderFor") or {}).items() if netfs._cmp(k) != netfs._cmp(plexp)} or None
        self.app.auth.save_setting("folders", f)

    def write(self, plexp, on):
        """Let StormAmp Change Files, for one folder: tried first, with a small file made there and deleted again."""
        with self.lock:
            c = self.cfg()
            f = next((f for f in c["folders"] if f["plex"] == plexp), None)
            if not f:
                raise netfs.NetError("That folder isn't connected any more")
            if on:
                x = next(x for x in c["logins"] if x["host"].lower() == netfs.host_of(f["path"]))
                v = netfs.Visit(x["host"], x.get("user"), dpapi.unprotect(x["key"]) if x.get("key") else "")
                try:
                    v.sign_in()
                    v.try_write(f["path"])
                finally:
                    v.close()
            c["folders"] = [{**g, "write": bool(on)} if g is f else g for g in c["folders"]]
            self._save(c)
        print(f"Network folder: StormAmp may {'now' if on else 'no longer'} change files in {f['path']}", flush=True)

    def forget(self, plexp):
        with self.lock:
            c = self.cfg()
            gone = [f for f in c["folders"] if f["plex"] == plexp]
            c["folders"] = [f for f in c["folders"] if f["plex"] != plexp]
            self._save(c)
            if gone and netfs._cmp(self.app.map_path(plexp)) == netfs._cmp(gone[0]["path"]):
                self._pair(plexp, None)

    def do(self, b):
        """POST /api/netfolder."""
        what = b.get("do")
        try:
            if what == "find":
                return self.find()
            if what == "connect":
                return self.connect(b.get("host"), b.get("user"), b.get("password"))
            if what == "folders":
                return {"folders": self.visit(b.get("host")).folders(b.get("parts") or [])}
            if what == "check":
                return self.check(b.get("host"), b.get("parts"), b.get("plex"))
            if what == "link":
                got = self.link(b.get("host"), b.get("parts"), b.get("plex"))
                return {**self.status(), "checked": got}
            if what == "write" and isinstance(b.get("on"), bool):
                self.write(b.get("plex"), b["on"])
                return self.status()
            if what == "forget":
                self.forget(b.get("plex"))
                return self.status()
        except netfs.NetError as e:
            raise self.app.ApiError(409, str(e))
        raise self.app.ApiError(400, "Expected do: find, connect, folders, check, link, write or forget")
