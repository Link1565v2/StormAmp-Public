"""Tidarr (github.com/cstaelen/tidarr), the owner's own Tidal downloader: StormAmp asks it to
download songs or albums from the owner's Tidal playlists that aren't in the library. Tidarr
saves them into the music folder and has Plex scan it; StormAmp then sees them come in like
any other library change. Its API key is in Tidarr's settings dialog.
"""
import json
import threading
import time
import urllib.error
import urllib.parse
import urllib.request

# a queue item's status in Tidarr: what StormAmp calls it
STATES = {"queue_download": "queued", "download": "downloading", "queue_processing": "processing",
          "processing": "processing", "finished": "finished", "error": "error"}


def _said(e):
    """What an error answer says, briefly."""
    try:
        raw = e.read(2000).decode("utf-8", "replace").strip()
    except OSError:
        return ""
    try:
        d = json.loads(raw)
        raw = str(d.get("error") or d.get("message") or raw) if isinstance(d, dict) else raw
    except ValueError:
        raw = " ".join(raw.split())                 # (an HTML page: its words)
    return raw[:150]


def _progress(p):
    """Tidarr's {"current", "total"}: [done, of], or None."""
    if not isinstance(p, dict):
        return None
    done, of = p.get("current"), p.get("total")
    if isinstance(done, int) and isinstance(of, int) and of > 0 and 0 <= done <= of:
        return [done, of]
    return None


class TidarrError(Exception):
    def __init__(self, msg, status=None):
        super().__init__(msg)
        self.status = status


def tidal_url(kind, tid):
    return f"https://listen.tidal.com/{kind}/{urllib.parse.quote(str(tid))}"


class Tidarr:
    def __init__(self, url, key):
        self.url, self.key = url.rstrip("/"), key

    def req(self, method, path, body=None, timeout=20, key=True):
        data = json.dumps(body).encode() if body is not None else None
        r = urllib.request.Request(self.url + path, data=data, method=method,
                                   headers={**({"X-Api-Key": self.key} if key else {}), "Accept": "application/json",
                                            **({"Content-Type": "application/json"} if data else {})})
        try:
            with urllib.request.urlopen(r, timeout=timeout) as resp:
                raw = resp.read()
        except urllib.error.HTTPError as e:
            said = _said(e)
            if e.code in (401, 403):
                raise TidarrError(f"Refused (HTTP {e.code}{f': {said}' if said else ''})", 401) from None
            raise TidarrError(f"Tidarr said {e.code} {e.reason}{f': {said}' if said else ''}", e.code) from None
        except (urllib.error.URLError, OSError) as e:
            raise TidarrError(f"Couldn't reach Tidarr at {self.url} ({getattr(e, 'reason', e)})", 502) from None
        try:
            return json.loads(raw) if raw.strip() else None
        except ValueError:
            if method != "GET":
                return None     # (a change it took: Tidarr answers some with plain text, e.g. "Created" on /api/save)
            raise TidarrError(f"{self.url} doesn't look like Tidarr (not a JSON answer)", 502) from None

    def check(self):
        """Raise unless this is Tidarr and the key works (saying why, as near as can be told)."""
        try:
            st = self.req("GET", "/api/queue/status")
        except TidarrError as e:
            if e.status != 401:
                raise
            # who refused: Tidarr itself, or something in front of it (a proxy's sign-in)?
            try:
                a = self.req("GET", "/api/is-auth-active", key=False)
            except TidarrError as e2:
                raise TidarrError(f"{e}. Tidarr's sign-in check didn't answer either ({e2}): is something in front of "
                                  "Tidarr at this address, like a proxy or sign-in page? Try Tidarr's own address "
                                  "(http://<machine>:8484).", 401) from None
            if not isinstance(a, dict) or "isAuthActive" not in a:
                raise TidarrError(f"{e}. This address doesn't answer like Tidarr: try Tidarr's own address "
                                  "(http://<machine>:8484).", 401) from None
            if not a.get("isAuthActive"):
                raise TidarrError(f"{e}, though Tidarr has no password set, so something in front of it refused: "
                                  "try Tidarr's own address (http://<machine>:8484).", 401) from None
            raise TidarrError(f"Tidarr refused the API key ({e}). Check it's the key from Tidarr's Settings "
                              "(it changes if regenerated). If it is, Tidarr may be missing its JWT_SECRET setting: "
                              "with a password set, Tidarr refuses every request without it.", 401) from None
        if not isinstance(st, dict) or "isPaused" not in st:
            raise TidarrError(f"{self.url} doesn't look like Tidarr", 502)
        return st

    def download(self, kind, tid):
        """Queue a Tidal track or album ("track"/"album") to download."""
        self.req("POST", "/api/save", {"item": {"id": str(tid), "url": tidal_url(kind, tid), "type": kind,
                                                "status": "queue_download"}})

    def queue(self, timeout=20):
        """{id: {"state", "title", "artist", "error", "progress"}} of everything in Tidarr's
        queue. progress: [done, of] while it downloads (Tidarr reads it from tiddl's "Total
        Progress", every 2 s; newer Tidarrs only), else None; retryAt: when a download held
        up by Tidal's rate limit is tried again (ms), else None."""
        out, offset = {}, 0
        while True:
            page = self.req("GET", f"/api/queue/list?offset={offset}&limit=500", timeout=timeout)
            items = page.get("queue") if isinstance(page, dict) else page   # (older Tidarr: a plain list)
            for x in items or []:
                out[str(x.get("id"))] = {"state": STATES.get(x.get("status"), x.get("status") or "queued"),
                                         "type": x.get("type"), "title": x.get("title") or "",
                                         "artist": x.get("artist") or "", "error": bool(x.get("error")),
                                         "progress": _progress(x.get("progress")),
                                         "retryAt": x.get("rateLimitRetryAt") if isinstance(x.get("rateLimitRetryAt"), (int, float)) else None}
            if not isinstance(page, dict) or offset + len(items or []) >= (page.get("total") or 0) or not items:
                return out
            offset += len(items)

    # ---- playing (Tidarr's own player: it streams whole songs from Tidal with its sign-in)
    _signed, _signed_lock = {}, threading.Lock()     # Tidal id -> (Tidarr's play address, expires)

    def play_url(self, tid):
        """Tidarr's play address for a Tidal track (signed by Tidarr, good for 5 minutes;
        reused while it has a minute left, as a player asks again for every seek)."""
        with self._signed_lock:
            url, exp = self._signed.get((self.url, str(tid)), (None, 0))
        if url and exp - time.time() > 60:
            return url
        try:
            r = self.req("GET", f"/api/stream/sign/{urllib.parse.quote(str(tid))}")
        except TidarrError as e:
            if e.status == 404:
                raise TidarrError("This Tidarr has no player: update Tidarr to play Tidal songs through it", 404) from None
            raise
        path = (r or {}).get("url") if isinstance(r, dict) else None
        if not path:
            raise TidarrError("Tidarr didn't give a play address", 502)
        # (it's a path from Tidarr's root, base path included)
        root = urllib.parse.urlsplit(self.url)
        url = path if path.startswith("http") else f"{root.scheme}://{root.netloc}{path}"
        with self._signed_lock:
            self._signed[(self.url, str(tid))] = (url, time.time() + 300)
        return url

    def open_play(self, tid, rng=None, again=True):
        """Tidarr's audio for a Tidal track (an open response: read it, then close it),
        from byte range `rng` ("bytes=..."), if given. If Tidarr can't get it from Tidal
        because its Tidal sign-in has expired, the sign-in is renewed and it's tried again."""
        url = self.play_url(tid)
        r = urllib.request.Request(url, headers={**({"Range": rng} if rng else {})})
        try:
            return urllib.request.urlopen(r, timeout=30)
        except urllib.error.HTTPError as e:
            said = _said(e)
            with self._signed_lock:
                self._signed.pop((self.url, str(tid)), None)
            if e.code == 400 and "token" in said.lower():
                raise TidarrError(NOT_SIGNED_IN, 400) from None
            if e.code == 502:   # Tidarr couldn't get it from Tidal: is it Tidarr's sign-in, or the song?
                why = self.why_not(tid)
                if why is None and again:
                    return self.open_play(tid, rng, again=False)
                if why in ("", "fine"):
                    raise TidarrError(("Tidal won't stream that song to Tidarr (Tidarr's Tidal sign-in is fine)" if why == "fine"
                                       else "Tidarr couldn't get that song from Tidal") + (f". Tidarr said: {said}" if said else ""), 502) from None
                raise TidarrError(why, 400) from None
            if e.code == 416:
                raise TidarrError("Range not satisfiable", 416) from None
            raise TidarrError(f"Tidarr's player said {e.code}{f': {said}' if said else ''}", 502) from None
        except (urllib.error.URLError, OSError) as e:
            raise TidarrError(f"Couldn't reach Tidarr at {self.url} ({getattr(e, 'reason', e)})", 502) from None

    # Tidarr's player uses its Tidal token as it is: it never renews it (Tidarr's downloads and
    # its Tidal proxy do, on Tidal's 401). An expired token makes every song fail, with only
    # "No playable quality available" to say so.
    def atmos_filter(self):
        """tiddl's Dolby Atmos setting in Tidarr ([download] atmos_filter: "none", the default,
        stereo only; "allow"; "only"), or None if this Tidarr doesn't say (an older one). Only
        that is taken from its config."""
        import tomllib
        try:
            r = self.req("GET", "/api/tiddl/config")
        except TidarrError as e:
            if e.status == 404:
                return None
            raise
        text = r.get("toml") if isinstance(r, dict) else None
        if not isinstance(text, str):
            return None
        try:
            v = (tomllib.loads(text).get("download") or {}).get("atmos_filter", "none")
        except tomllib.TOMLDecodeError:
            return None
        return v if v in ("none", "allow", "only") else None

    def tidal_signin(self):
        """Tidarr's Tidal sign-in: {"signedIn", "expiresIn" (seconds; below 0 if it has
        expired; None if Tidarr doesn't say), "country"}. (Only these are taken from
        Tidarr's settings, which include the token itself.)"""
        s = self.req("GET", "/api/settings")
        if not isinstance(s, dict):
            raise TidarrError("Tidarr's settings didn't come back", 502)
        auth = (s.get("tiddl_config") or {}).get("auth") or {}
        exp = auth.get("expires_at")
        return {"signedIn": not s.get("noToken") and bool(auth.get("token")),
                "expiresIn": exp - time.time() if isinstance(exp, (int, float)) else None,
                "country": str(auth.get("country_code") or "US")}

    def why_not(self, tid):
        """Tidarr couldn't get song `tid` from Tidal: why, if it's Tidarr's Tidal sign-in
        (a message), or None if the sign-in had expired and is renewed now (try again), or
        "fine" if the sign-in is fine (so it's the song), or "" if that can't be told."""
        try:
            st = self.tidal_signin()
        except TidarrError:
            return ""       # (an older Tidarr, say: can't tell)
        if not st["signedIn"]:
            return NOT_SIGNED_IN
        expired = st["expiresIn"] is not None and st["expiresIn"] < 60
        # Tidarr's Tidal proxy renews the token if Tidal refuses it
        try:
            self.req("GET", f"/proxy/tidal/v1/tracks/{urllib.parse.quote(str(tid))}?countryCode="
                     f"{urllib.parse.quote(st['country'])}", timeout=30)
        except TidarrError as e:
            if e.status == 401:
                return ("Tidarr's Tidal sign-in has expired and Tidarr couldn't renew it: sign in to Tidal again "
                        "in Tidarr's settings")
            if not expired:
                return "fine"   # (Tidal hasn't got that song, say)
        if expired:
            try:
                still = self.tidal_signin()["expiresIn"]
            except TidarrError:
                still = None
            if still is not None and still < 60:
                return ("Tidarr's Tidal sign-in has expired and Tidarr couldn't renew it: sign in to Tidal again "
                        "in Tidarr's settings")
            return None
        return "fine"


NOT_SIGNED_IN = "Tidarr isn't signed in to Tidal: sign in under Tidarr's settings"


# ---------------------------------------------------------------- Find On Network (the owner's, 23 Dec 2026)
# Settings › Services › Tidarr's Find On Network: Tidarr's own port on each machine of the server's home
# subnet(s), and a machine counts only if it answers as Tidarr does - its sign-in check, which needs no key
# ({"isAuthActive": true/false, ...}) - not just for an open port. Nothing is sent but that one GET.
SCAN_PORTS = (8484,)            # (Tidarr's default, in its docs and Docker image)


def _is_tidarr(host, port, timeout=2.5):
    """{"url", "auth"} if http://host:port answers as Tidarr, else None."""
    url = f"http://{host}:{port}"
    try:
        r = urllib.request.Request(url + "/api/is-auth-active", headers={"Accept": "application/json", "User-Agent": "StormAmp"})
        with urllib.request.urlopen(r, timeout=timeout) as resp:
            d = json.loads(resp.read(2000) or b"null")
    except (urllib.error.URLError, OSError, ValueError):
        return None
    if not isinstance(d, dict) or not isinstance(d.get("isAuthActive"), bool):
        return None
    return {"url": url, "auth": d["isAuthActive"]}


def find_on_network(hosts, ports=SCAN_PORTS, seconds=12.0, workers=64):
    """The Tidarrs among `hosts` (IPv4 addresses, as text), looked for at once, for at most `seconds`:
    [{"url", "auth"}], in address order. A port is first tried with a short connect, so the many machines
    with nothing there cost little; only those that take it are asked if they're Tidarr."""
    import ipaddress
    import socket
    from concurrent.futures import ThreadPoolExecutor
    end = time.monotonic() + seconds
    found, lock = [], threading.Lock()

    def one(hp):
        host, port = hp
        left = end - time.monotonic()
        if left <= 0.3:
            return
        try:
            with socket.create_connection((host, port), timeout=min(0.6, left)):
                pass
        except OSError:
            return
        left = end - time.monotonic()
        if left <= 0.3:
            return
        got = _is_tidarr(host, port, timeout=min(2.5, left))
        if got:
            with lock:
                found.append(got)

    jobs = [(h, p) for h in hosts for p in ports]
    pool = ThreadPoolExecutor(max_workers=max(1, min(workers, len(jobs) or 1)))
    try:
        list(pool.map(one, jobs))
    finally:
        pool.shutdown(wait=False, cancel_futures=True)
    return sorted(found, key=lambda x: (ipaddress.ip_address(x["url"].split("//")[1].rsplit(":", 1)[0]), x["url"]))
