"""Adding StormAmp: its address and an API key (made in StormAmp under Settings > API Keys)."""
from __future__ import annotations

from collections.abc import Mapping
from typing import Any

import voluptuous as vol

from homeassistant.config_entries import ConfigFlow, ConfigFlowResult
from homeassistant.const import CONF_URL
from homeassistant.helpers.aiohttp_client import async_get_clientsession

from .api import CannotConnect, InvalidAuth, StormAmpClient, StormAmpError, key_id, normalise_url
from .const import CONF_API_KEY, CONF_PERSON, DOMAIN


async def _check(hass, url: str, api_key: str) -> tuple[dict[str, str], dict]:
    """errors (by field), and the server's answer when it worked."""
    try:
        data = await StormAmpClient(async_get_clientsession(hass), url, api_key).devices(-1)
    except InvalidAuth:
        return {CONF_API_KEY: "invalid_auth"}, {}
    except CannotConnect:
        return {"base": "cannot_connect"}, {}
    except StormAmpError:
        return {"base": "unknown"}, {}
    if not isinstance(data, dict) or "devices" not in data:
        return {"base": "not_stormamp"}, {}
    return {}, data


def person_of(data: dict) -> str | None:
    """Which person a key is for, as StormAmp says it (an id that names them, not who they are), if it says."""
    p = data.get("person") if isinstance(data, dict) else None
    return p if isinstance(p, str) and p else None


class StormAmpConfigFlow(ConfigFlow, domain=DOMAIN):
    VERSION = 1

    _pending: dict[str, Any] | None = None   # (what's checked, waiting on the http warning)

    async def async_step_user(self, user_input: dict[str, Any] | None = None) -> ConfigFlowResult:
        errors: dict[str, str] = {}
        if user_input is not None:
            url, key = normalise_url(user_input[CONF_URL]), user_input[CONF_API_KEY].strip()
            data: dict = {}
            if not key.startswith("sak_"):
                errors[CONF_API_KEY] = "invalid_auth"
            else:
                errors, data = await _check(self.hass, url, key)
            if not errors:
                # one entry per key: the same key added twice would show the same players twice
                await self.async_set_unique_id(key_id(key))
                self._abort_if_unique_id_configured()
                self._pending = {CONF_URL: url, CONF_API_KEY: key}
                if person_of(data):
                    self._pending[CONF_PERSON] = person_of(data)
                if url.lower().startswith("http://"):
                    return await self.async_step_insecure()
                return self._create()
        return self.async_show_form(
            step_id="user",
            data_schema=self.add_suggested_values_to_schema(
                vol.Schema({vol.Required(CONF_URL): str, vol.Required(CONF_API_KEY): str}), user_input or {}),
            errors=errors,
        )

    async def async_step_insecure(self, user_input: dict[str, Any] | None = None) -> ConfigFlowResult:
        """An http:// address: the key goes over the network unencrypted. Said once, before it's saved; fine on a
        home network, not over the internet."""
        if user_input is not None:
            return self._create()
        return self.async_show_form(step_id="insecure", data_schema=vol.Schema({}),
                                    description_placeholders={"url": self._pending[CONF_URL]})

    def _create(self) -> ConfigFlowResult:
        url = self._pending[CONF_URL]
        return self.async_create_entry(title=f"StormAmp ({url.split('://', 1)[-1]})", data=self._pending)

    async def async_step_reauth(self, entry_data: Mapping[str, Any]) -> ConfigFlowResult:
        return await self.async_step_reauth_confirm()

    async def async_step_reauth_confirm(self, user_input: dict[str, Any] | None = None) -> ConfigFlowResult:
        """The key stopped working (revoked): a new one, for the same address."""
        entry = self._get_reauth_entry()
        errors: dict[str, str] = {}
        if user_input is not None:
            key = user_input[CONF_API_KEY].strip()
            data: dict = {}
            if not key.startswith("sak_"):
                errors = {CONF_API_KEY: "invalid_auth"}
            else:
                errors, data = await _check(self.hass, entry.data[CONF_URL], key)
            was, now = entry.data.get(CONF_PERSON), person_of(data)
            if not errors and was and now != was:
                # another person's key: their players would turn up as this entry's, under its names
                # (a StormAmp too old to say whose a key is can't be checked: such an entry has no person kept)
                errors = {CONF_API_KEY: "wrong_person"}
            if not errors:
                # (the entry keeps its first key's id: its players' entities are named by it, so they stay the same
                # entities, with their history, names and dashboards, whatever key they're reached with now)
                updates = {CONF_API_KEY: key, **({CONF_PERSON: now} if now else {})}
                return self.async_update_reload_and_abort(entry, data_updates=updates)
        return self.async_show_form(step_id="reauth_confirm", data_schema=vol.Schema({vol.Required(CONF_API_KEY): str}),
                                    errors=errors, description_placeholders={"url": entry.data[CONF_URL]})
