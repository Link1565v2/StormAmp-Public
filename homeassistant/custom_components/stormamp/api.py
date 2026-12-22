"""A small client for StormAmp's remote-control API, used with an API key.

The key is made in StormAmp under Settings > API Keys. It only reaches its person's own
players: their list and what's on them (GET /api/remote/devices, /api/remote/queue), album
covers (GET /api/thumb?a=), and, for a "control" key, playback commands
(POST /api/remote/command). A "play" key can also choose what plays: the person's playlists
(GET /api/remote/playlists, /api/remote/playlist?id=), finding music by name (GET /api/remote/find?q=)
and playing a playlist or a song by its id (POST /api/remote/play). Nothing else on the server answers to it.
"""
from __future__ import annotations

import asyncio
import hashlib
from typing import Any
from urllib.parse import quote

import aiohttp

from .const import LONG_POLL_TIMEOUT, REQUEST_TIMEOUT


class StormAmpError(Exception):
    """Talking to StormAmp failed."""


class CannotConnect(StormAmpError):
    """StormAmp didn't answer (wrong address, it's off, or the network)."""


class InvalidAuth(StormAmpError):
    """The key isn't valid (revoked, mistyped, or its person lost access)."""


class Forbidden(StormAmpError):
    """The key can't do that (a "read" key asked to control)."""


def key_id(api_key: str) -> str:
    """The id StormAmp shows for a key: the start of its SHA-256. Names it; can't be used as it."""
    return hashlib.sha256(api_key.encode("ascii", "replace")).hexdigest()[:16]


def normalise_url(url: str) -> str:
    url = (url or "").strip().rstrip("/")
    if url and "://" not in url:
        url = "http://" + url
    return url


class StormAmpClient:
    def __init__(self, session: aiohttp.ClientSession, url: str, api_key: str) -> None:
        self._session = session
        self.url = normalise_url(url)
        self._headers = {"Authorization": f"Bearer {api_key}"}

    async def _request(self, method: str, path: str, *, timeout: float, json: Any = None, raw: bool = False) -> Any:
        try:
            async with self._session.request(
                method, self.url + path, json=json, headers=self._headers,
                timeout=aiohttp.ClientTimeout(total=timeout), allow_redirects=False,
            ) as r:
                if r.status == 401:
                    raise InvalidAuth(await _error(r))
                if r.status == 403:
                    raise Forbidden(await _error(r))
                if r.status >= 400:
                    raise StormAmpError(f"{r.status}: {await _error(r)}")
                if raw:
                    return await r.read(), r.headers.get("Content-Type", "image/jpeg")
                return await r.json(content_type=None)
        except (aiohttp.ClientError, asyncio.TimeoutError, ValueError) as e:
            raise CannotConnect(str(e) or type(e).__name__) from e

    async def devices(self, version: int = -1) -> dict:
        """The person's players, once their version isn't `version` (the server holds the request
        up to 25 s while nothing changes). -1 answers at once."""
        return await self._request("GET", f"/api/remote/devices?v={int(version)}",
                                   timeout=REQUEST_TIMEOUT if version < 0 else LONG_POLL_TIMEOUT)

    async def command(self, player_id: str, cmd: str, arg: Any = None) -> None:
        body = {"to": player_id, "cmd": cmd}
        if arg is not None:
            body["arg"] = arg
        await self._request("POST", "/api/remote/command", json=body, timeout=REQUEST_TIMEOUT)

    async def playlists(self) -> list[dict]:
        return (await self._request("GET", "/api/remote/playlists", timeout=REQUEST_TIMEOUT))["playlists"]

    async def playlist(self, playlist_id: str) -> dict:
        """{playlist, items}: a playlist's songs (ids and names)."""
        return await self._request("GET", f"/api/remote/playlist?id={quote(str(playlist_id))}", timeout=REQUEST_TIMEOUT)

    async def find(self, query: str) -> list[dict]:
        """What `query` could mean ("In The End from my favourite playlist"), best first: each a song (in a
        playlist, or the library) or a playlist, by id."""
        return (await self._request("GET", f"/api/remote/find?q={quote(query[:200])}", timeout=REQUEST_TIMEOUT))["results"]

    async def play(self, player_id: str, playlist: str | None = None, track: str | None = None,
                   shuffle: bool = False) -> dict:
        body = {"to": player_id, "playlist": playlist, "track": track, "shuffle": bool(shuffle)}
        return await self._request("POST", "/api/remote/play", json=body, timeout=REQUEST_TIMEOUT)

    async def album_cover(self, album_key: str, size: int = 480) -> tuple[bytes, str]:
        return await self._request("GET", f"/api/thumb?a={album_key}&s={size}", timeout=REQUEST_TIMEOUT, raw=True)


async def _error(r: aiohttp.ClientResponse) -> str:
    try:
        return (await r.json(content_type=None)).get("error") or r.reason or str(r.status)
    except (aiohttp.ClientError, ValueError, AttributeError):
        return r.reason or str(r.status)
