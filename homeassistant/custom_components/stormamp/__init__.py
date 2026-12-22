"""StormAmp: one person's StormAmp players (browsers, TVs, the phone app) as media players.

Set up with StormAmp's address and an API key made in StormAmp (Settings > API Keys).
"""
from __future__ import annotations

from homeassistant.config_entries import ConfigEntry
from homeassistant.const import CONF_URL, Platform
from homeassistant.core import HomeAssistant
from homeassistant.exceptions import ConfigEntryAuthFailed, ConfigEntryNotReady
from homeassistant.helpers.aiohttp_client import async_get_clientsession

from .api import CannotConnect, InvalidAuth, StormAmpClient, StormAmpError
from .const import CONF_API_KEY
from .hub import StormAmpHub

PLATFORMS = [Platform.MEDIA_PLAYER]


async def async_setup_entry(hass: HomeAssistant, entry: ConfigEntry) -> bool:
    client = StormAmpClient(async_get_clientsession(hass), entry.data[CONF_URL], entry.data[CONF_API_KEY])
    hub = StormAmpHub(hass, entry, client)
    try:
        await hub.async_first_refresh()
    except InvalidAuth as e:
        raise ConfigEntryAuthFailed(str(e)) from e
    except (CannotConnect, StormAmpError) as e:
        raise ConfigEntryNotReady(f"StormAmp at {client.url} didn't answer: {e}") from e
    entry.runtime_data = hub
    await hass.config_entries.async_forward_entry_setups(entry, PLATFORMS)
    hub.start()
    entry.async_on_unload(hub.stop)
    return True


async def async_unload_entry(hass: HomeAssistant, entry: ConfigEntry) -> bool:
    return await hass.config_entries.async_unload_platforms(entry, PLATFORMS)
