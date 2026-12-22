"""Keeps StormAmp's list of one person's players up to date, by long polling.

StormAmp holds GET /api/remote/devices?v=N open until the list or a player's state changes
(or 25 s pass), so changes arrive within a moment with no constant polling. If StormAmp can't
be reached, it tries again after RETRY_MIN seconds, doubling up to RETRY_MAX; the players show
as unavailable meanwhile. A key that stops working (revoked) starts Home Assistant's re-auth.
"""
from __future__ import annotations

import asyncio
import logging
import time
from collections.abc import Callable
from typing import Any

from homeassistant.config_entries import ConfigEntry
from homeassistant.core import HomeAssistant, callback

from .api import InvalidAuth, StormAmpClient, StormAmpError
from .const import CONF_PERSON, RETRY_MAX, RETRY_MIN

_LOGGER = logging.getLogger(__name__)


def _is_int(v: Any) -> bool:
    return isinstance(v, int) and not isinstance(v, bool)


class StormAmpHub:
    def __init__(self, hass: HomeAssistant, entry: ConfigEntry, client: StormAmpClient) -> None:
        self.hass, self.entry, self.client = hass, entry, client
        self.players: dict[str, dict[str, Any]] = {}
        self.scope: str | None = None          # "read", "control" or "play", as StormAmp says
        self.connected = False
        self.clock_offset = 0.0                # StormAmp's clock minus ours (for play positions)
        self._version = -1
        self._listeners: list[Callable[[], None]] = []
        self._new_player_listeners: list[Callable[[list[str]], None]] = []
        self._task: asyncio.Task | None = None

    @property
    def can_control(self) -> bool:
        return self.scope in ("control", "play")

    @property
    def can_choose(self) -> bool:
        """A "play" key: its playlists can be browsed, and music found and played by name."""
        return self.scope == "play"

    async def async_first_refresh(self) -> None:
        """The list once, now (setup fails, to be retried, if StormAmp can't be reached)."""
        data = await self.client.devices(-1)
        if not isinstance(data, dict):
            raise StormAmpError("StormAmp's answer wasn't a list of players")
        self._apply(data)

    def start(self) -> None:
        self._task = self.entry.async_create_background_task(self.hass, self._run(), "stormamp long poll")

    async def stop(self) -> None:
        if self._task:
            self._task.cancel()
            try:
                await self._task
            except asyncio.CancelledError:
                pass
            self._task = None

    @callback
    def add_listener(self, fn: Callable[[], None]) -> Callable[[], None]:
        self._listeners.append(fn)
        return lambda: self._listeners.remove(fn)

    @callback
    def add_new_player_listener(self, fn: Callable[[list[str]], None]) -> Callable[[], None]:
        self._new_player_listeners.append(fn)
        return lambda: self._new_player_listeners.remove(fn)

    def server_to_local(self, t: float) -> float:
        return t - self.clock_offset

    async def _run(self) -> None:
        delay = RETRY_MIN
        while True:
            try:
                data = await self.client.devices(self._version)
                if not isinstance(data, dict) or not _is_int(data.get("v")):
                    # (without a version the next ask would answer at once, and again: a tight loop. Wait instead)
                    raise StormAmpError("its answer wasn't a list of players")
                self._apply(data)
            except InvalidAuth as e:
                _LOGGER.warning("StormAmp refused the API key (%s); asking for a new one", e)
                self._set_connected(False)
                self.entry.async_start_reauth(self.hass)
                return
            except asyncio.CancelledError:
                raise
            except Exception as e:  # noqa: BLE001  (anything odd in an answer: unavailable and try again, never a dead poll)
                if self.connected:
                    if isinstance(e, StormAmpError):
                        _LOGGER.warning("Lost StormAmp at %s (%s); trying again", self.client.url, e)
                    else:
                        _LOGGER.exception("Odd answer from StormAmp at %s; trying again", self.client.url)
                self._set_connected(False)
                self._version = -1
                await asyncio.sleep(delay)
                delay = min(delay * 2, RETRY_MAX)
                continue
            delay = RETRY_MIN

    @callback
    def _apply(self, data: dict) -> None:
        if isinstance(data.get("now"), (int, float)):
            self.clock_offset = data["now"] - time.time()
        if isinstance(data.get("scope"), str):
            self.scope = data["scope"]
        person = data.get("person")
        if isinstance(person, str) and person and not self.entry.data.get(CONF_PERSON):
            # (an entry made before StormAmp said whose a key is: kept now, so a new key can be checked against it)
            self.hass.config_entries.async_update_entry(self.entry, data={**self.entry.data, CONF_PERSON: person})
        v = data.get("v")
        self._version = v if _is_int(v) else -1
        new_ids = []
        if isinstance(data.get("devices"), list):
            seen = {}
            for d in data["devices"]:
                if isinstance(d, dict) and isinstance(d.get("id"), str):
                    seen[d["id"]] = d
                    if d["id"] not in self.players:
                        new_ids.append(d["id"])
            self.players = seen
        self.connected = True
        if new_ids:
            self._tell(self._new_player_listeners, new_ids)
        self._tell(self._listeners)

    @callback
    def _set_connected(self, ok: bool) -> None:
        if self.connected != ok:
            self.connected = ok
            self._tell(self._listeners)

    def _tell(self, listeners: list, *args: Any) -> None:
        """Each listener told, whatever another one does: one that raises is logged, and the rest still hear. (It
        was let through: raised while the poll was already dealing with an error, it ended the poll for good.)"""
        for fn in list(listeners):
            try:
                fn(*args)
            except Exception:  # noqa: BLE001
                _LOGGER.exception("A StormAmp listener failed (%r); carrying on", fn)
