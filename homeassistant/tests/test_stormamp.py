"""The StormAmp integration, end to end: Home Assistant (its own test harness) against a throwaway StormAmp running
the real server code. Players are played by the test itself, as StormAmp's apps do (POST /api/remote/state, and
GET /api/remote/wait for the commands Home Assistant sends).

    pip install pytest-homeassistant-custom-component
    pytest tests          (from the homeassistant folder)
"""
import asyncio
import time
from unittest.mock import patch

from homeassistant import config_entries
from homeassistant.components.media_player import ATTR_MEDIA_SEEK_POSITION, MediaPlayerEntityFeature
from homeassistant.const import CONF_URL
from homeassistant.core import HomeAssistant
from homeassistant.data_entry_flow import FlowResultType
from homeassistant.exceptions import HomeAssistantError
from homeassistant.helpers import entity_registry as er
import pytest

from custom_components.stormamp import hub as hub_mod
from custom_components.stormamp.const import CONF_API_KEY, CONF_PERSON, DOMAIN
from custom_components.stormamp.media_player import is_search_words

from .conftest import player_call

TRACK = {"ratingKey": "9001", "title": "First Song", "artist": "Some Band", "album": "An Album", "albumKey": "501",
         "duration": 200000}


def tv_state(**kw):
    st = {"track": TRACK, "index": 0, "count": 5, "playing": True, "pos": 12.5, "dur": 200.0, "shuffle": False,
          "repeat": "off", "volume": 0.8}
    st.update(kw)
    return {"id": "tv-lounge", "name": "Lounge TV", "kind": "tv", "state": st}


async def wait_for(hass, cond, secs=8.0):
    end = time.monotonic() + secs
    while time.monotonic() < end:
        await hass.async_block_till_done()
        if cond():
            return True
        await asyncio.sleep(0.1)
    return cond()


async def add_entry(hass, sa, key="control"):
    r = await hass.config_entries.flow.async_init(DOMAIN, context={"source": config_entries.SOURCE_USER})
    r = await hass.config_entries.flow.async_configure(r["flow_id"], {CONF_URL: sa["url"], CONF_API_KEY: sa[key]})
    assert r["type"] is FlowResultType.FORM and r["step_id"] == "insecure", r      # (an http address: said once)
    r = await hass.config_entries.flow.async_configure(r["flow_id"], {})
    assert r["type"] is FlowResultType.CREATE_ENTRY, r
    await hass.async_block_till_done()
    return r["result"]


async def test_config_flow_errors_and_duplicate(hass: HomeAssistant, stormamp) -> None:
    sa = stormamp
    r = await hass.config_entries.flow.async_init(DOMAIN, context={"source": config_entries.SOURCE_USER})
    assert r["type"] is FlowResultType.FORM
    for url, key, err in [(sa["url"], "sak_" + "x" * 43, {CONF_API_KEY: "invalid_auth"}),
                          (sa["url"], "not-a-key", {CONF_API_KEY: "invalid_auth"}),
                          (sa["url"], sa["session"], {CONF_API_KEY: "invalid_auth"}),     # (a sign-in isn't a key)
                          ("http://127.0.0.1:9", sa["control"], {"base": "cannot_connect"})]:
        r = await hass.config_entries.flow.async_configure(r["flow_id"], {CONF_URL: url, CONF_API_KEY: key})
        assert r["type"] is FlowResultType.FORM and r["errors"] == err, (url, key, r)
    r = await hass.config_entries.flow.async_configure(r["flow_id"], {CONF_URL: "127.0.0.1:8776/", CONF_API_KEY: sa["control"]})
    # an http address (as a bare address becomes): a warning that the key goes unencrypted, before it's added
    assert r["type"] is FlowResultType.FORM and r["step_id"] == "insecure" and r["description_placeholders"]["url"] == sa["url"], r
    r = await hass.config_entries.flow.async_configure(r["flow_id"], {})
    assert r["type"] is FlowResultType.CREATE_ENTRY
    data = dict(r["data"])
    person = data.pop(CONF_PERSON)               # (whose key it is, as StormAmp names them)
    assert data == {CONF_URL: sa["url"], CONF_API_KEY: sa["control"]} and len(person) == 16, r["data"]   # (the server's own id for whose key it is)
    await hass.async_block_till_done()
    r = await hass.config_entries.flow.async_init(DOMAIN, context={"source": config_entries.SOURCE_USER})
    r = await hass.config_entries.flow.async_configure(r["flow_id"], {CONF_URL: sa["url"], CONF_API_KEY: sa["control"]})
    assert r["type"] is FlowResultType.ABORT and r["reason"] == "already_configured"
    for e in hass.config_entries.async_entries(DOMAIN):
        await hass.config_entries.async_unload(e.entry_id)


async def test_players_state_controls_cover(hass: HomeAssistant, stormamp, hass_client) -> None:
    sa = stormamp
    player_call(sa, "/api/remote/state", tv_state())
    after = player_call(sa, "/api/remote/wait?id=tv-lounge&after=-1")["after"]
    entry = await add_entry(hass, sa)
    ent = "media_player.lounge_tv"
    s = hass.states.get(ent)
    assert s is not None and s.state == "playing", s
    a = s.attributes
    assert (a["media_title"], a["media_artist"], a["media_album_name"]) == ("First Song", "Some Band", "An Album")
    assert a["media_duration"] == 200 and a["media_position"] == 12.5 and a["volume_level"] == 0.8
    assert a["shuffle"] is False and a["repeat"] == "off"
    feats = MediaPlayerEntityFeature(a["supported_features"])
    assert MediaPlayerEntityFeature.PAUSE in feats and MediaPlayerEntityFeature.SEEK in feats
    assert er.async_get(hass).async_get(ent).unique_id.endswith("_tv-lounge")

    # what's on it changes in StormAmp: Home Assistant follows (the long poll), within moments
    player_call(sa, "/api/remote/state", tv_state(playing=False, track={**TRACK, "title": "Second Song"}))
    assert await wait_for(hass, lambda: hass.states.get(ent).state == "paused"
                          and hass.states.get(ent).attributes.get("media_title") == "Second Song")

    # a new player turns up: a new entity
    player_call(sa, "/api/remote/state", {"id": "web-1", "name": "Study PC", "kind": "web", "state": {"track": None}})
    assert await wait_for(hass, lambda: (hass.states.get("media_player.study_pc") or None) is not None
                          and hass.states.get("media_player.study_pc").state == "idle")

    # controls reach the player, as StormAmp commands
    calls = [("media_play", {}, ("play", None)), ("media_pause", {}, ("pause", None)),
             ("media_next_track", {}, ("next", None)), ("media_previous_track", {}, ("prev", None)),
             ("media_seek", {ATTR_MEDIA_SEEK_POSITION: 61.24}, ("seek", 61.2)),
             ("volume_set", {"volume_level": 0.3}, ("volume", 0.3)),
             ("shuffle_set", {"shuffle": True}, ("shuffle", True)), ("repeat_set", {"repeat": "all"}, ("repeat", "all")),
             ("media_stop", {}, ("stop", None))]
    for service, data, _ in calls:
        await hass.services.async_call("media_player", service, {"entity_id": ent, **data}, blocking=True)
    got = player_call(sa, f"/api/remote/wait?id=tv-lounge&after={after}")["cmds"]
    assert [(c["cmd"], c.get("arg")) for c in got] == [c[2] for c in calls], got

    # the cover comes through Home Assistant (the key stays in it)
    pic = hass.states.get(ent).attributes["entity_picture"]
    assert "/api/media_player_proxy/" in pic and "sak_" not in pic
    client = await hass_client()
    resp = await client.get(pic)
    assert resp.status == 200 and (await resp.read()).startswith(b"\x89PNG cover /library/metadata/501/thumb/7")

    # the player closes: unavailable (kept, for when it's back)
    player_call(sa, "/api/remote/bye", {"id": "web-1"})
    assert await wait_for(hass, lambda: hass.states.get("media_player.study_pc").state == "unavailable")
    player_call(sa, "/api/remote/state", {"id": "web-1", "name": "Study PC", "kind": "web", "state": {"track": None}})
    assert await wait_for(hass, lambda: hass.states.get("media_player.study_pc").state == "idle")
    await hass.config_entries.async_unload(entry.entry_id)


async def test_phone_songs_stay_private(hass: HomeAssistant, stormamp) -> None:
    """A song from the phone's own storage: StormAmp's app sends only "On the Phone" (Remote.kt), and that's all
    Home Assistant shows: no cover is asked for."""
    sa = stormamp
    player_call(sa, "/api/remote/state", {"id": "ph-1", "name": "Pixel", "kind": "phone",
                                          "state": {"track": {"title": "On the Phone"}, "playing": True, "pos": 0, "dur": 0}})
    entry = await add_entry(hass, sa)
    a = hass.states.get("media_player.pixel").attributes
    assert a["media_title"] == "On the Phone" and "media_artist" not in a and "entity_picture" not in a, a
    await hass.config_entries.async_unload(entry.entry_id)


async def test_read_key_shows_but_cannot_control(hass: HomeAssistant, stormamp) -> None:
    sa = stormamp
    player_call(sa, "/api/remote/state", tv_state())
    entry = await add_entry(hass, sa, "read")
    s = hass.states.get("media_player.lounge_tv")
    assert s.state == "playing" and s.attributes["supported_features"] == 0
    with pytest.raises(HomeAssistantError):
        await hass.services.async_call("media_player", "media_pause", {"entity_id": "media_player.lounge_tv"}, blocking=True)
    await hass.config_entries.async_unload(entry.entry_id)


async def test_revoked_key_asks_for_a_new_one(hass: HomeAssistant, stormamp) -> None:
    sa = stormamp
    player_call(sa, "/api/remote/state", tv_state())
    entry = await add_entry(hass, sa)
    kid = next(k["id"] for k in player_call(sa, "/api/apikeys")["keys"] if k["name"] == "HA test")
    player_call(sa, "/api/apikeys/revoke", {"id": kid})
    player_call(sa, "/api/remote/state", tv_state(playing=False))     # (the poll answers, then asks again: refused)
    flows = lambda: [f for f in hass.config_entries.flow.async_progress() if f["context"].get("source") == "reauth"]
    assert await wait_for(hass, lambda: bool(flows()), secs=12)
    assert hass.states.get("media_player.lounge_tv").state == "unavailable"
    # a new key in StormAmp, given to Home Assistant: working again
    new = player_call(sa, "/api/apikeys", {"name": "HA again", "scope": "control"})["key"]
    r = await hass.config_entries.flow.async_configure(flows()[0]["flow_id"], {CONF_API_KEY: "sak_" + "y" * 43})
    assert r["type"] is FlowResultType.FORM and r["errors"] == {CONF_API_KEY: "invalid_auth"}

    # a key StormAmp takes, but someone else's: refused (their players would take this entry's names)
    async def someone_elses(self, version=-1):
        return {"v": 1, "now": time.time(), "devices": [], "person": "psomeoneelse"}
    with patch("custom_components.stormamp.config_flow.StormAmpClient.devices", someone_elses):
        r = await hass.config_entries.flow.async_configure(r["flow_id"], {CONF_API_KEY: new})
    assert r["type"] is FlowResultType.FORM and r["errors"] == {CONF_API_KEY: "wrong_person"}, r
    r = await hass.config_entries.flow.async_configure(r["flow_id"], {CONF_API_KEY: new})
    assert r["type"] is FlowResultType.ABORT and r["reason"] == "reauth_successful"
    assert await wait_for(hass, lambda: hass.states.get("media_player.lounge_tv").state == "paused")
    assert hass.states.get("media_player.lounge_tv_2") is None        # (the same entity, not a new one)
    await hass.config_entries.async_unload(entry.entry_id)


async def test_stormamp_down_at_start_retries(hass: HomeAssistant, stormamp) -> None:
    from pytest_homeassistant_custom_component.common import MockConfigEntry
    e = MockConfigEntry(domain=DOMAIN, data={CONF_URL: "http://127.0.0.1:9", CONF_API_KEY: stormamp["control"]}, unique_id="x")
    e.add_to_hass(hass)
    await hass.config_entries.async_setup(e.entry_id)
    await hass.async_block_till_done()
    assert e.state is config_entries.ConfigEntryState.SETUP_RETRY
    await hass.config_entries.async_unload(e.entry_id)


async def test_play_key_browses_searches_and_plays(hass: HomeAssistant, stormamp, hass_client) -> None:
    """A "play" key: playlists in the media browser, search, play_media by id or by words, and Assist's
    "play In The End from my favourite playlist" (HassMediaSearchAndPlay). Each reaches the player as a queue
    StormAmp made (a "load" of that playlist from that song)."""
    from homeassistant.components.media_player import BrowseMedia
    from homeassistant.helpers import intent
    from homeassistant.setup import async_setup_component

    sa = stormamp
    player_call(sa, "/api/remote/state", tv_state(shuffle=False))
    after = player_call(sa, "/api/remote/wait?id=tv-lounge&after=-1")["after"]
    entry = await add_entry(hass, sa, "play")
    ent = "media_player.lounge_tv"
    feats = MediaPlayerEntityFeature(hass.states.get(ent).attributes["supported_features"])
    for f in (MediaPlayerEntityFeature.PLAY_MEDIA, MediaPlayerEntityFeature.BROWSE_MEDIA,
              MediaPlayerEntityFeature.SEARCH_MEDIA, MediaPlayerEntityFeature.PAUSE):
        assert f in feats, feats

    def loads():
        nonlocal after
        r = player_call(sa, f"/api/remote/wait?id=tv-lounge&after={after}")
        after = r["after"]
        return [(c["arg"]["from"], [t["ratingKey"] for t in c["arg"]["tracks"]], c["arg"]["index"])
                for c in r["cmds"] if c["cmd"] == "load"]

    # the media browser: playlists, then a playlist's songs (with covers through Home Assistant)
    player = hass.data["media_player"].get_entity(ent)
    root = await player.async_browse_media()
    assert [c.title for c in root.children] == ["Favourites", "Gym"]
    fav = await player.async_browse_media("playlist", root.children[0].media_content_id)
    assert [c.title for c in fav.children] == ["Numb by Linkin Park", "In the End by Linkin Park", "Crawling by Linkin Park"]
    assert fav.children[1].media_content_id == "stormamp:playlist:7001:12" and "sak_" not in (fav.children[1].thumbnail or "")
    client = await hass_client()
    resp = await client.get(fav.children[1].thumbnail)
    assert resp.status == 200 and (await resp.read()).startswith(b"\x89PNG cover")

    # play_media: by id, and by words
    await hass.services.async_call("media_player", "play_media", {"entity_id": ent, "media_content_type": "music",
                                   "media_content_id": "stormamp:playlist:7002"}, blocking=True)
    assert loads() == [("Playlist: Gym", ["21"], 0)]
    await hass.services.async_call("media_player", "play_media", {"entity_id": ent, "media_content_type": "music",
                                   "media_content_id": "Numb from my favourites"}, blocking=True)
    assert loads() == [("Playlist: Favourites", ["11", "12", "13"], 0)]
    with pytest.raises(HomeAssistantError):
        await hass.services.async_call("media_player", "play_media", {"entity_id": ent, "media_content_type": "music",
                                       "media_content_id": "zzzz qqqq"}, blocking=True)
    # someone else's ids, a URL, a broken stormamp: id, or words with a type that isn't music: refused, not looked
    # for as words (which could play some other song)
    for kind, mid in [("music", "spotify:track:4uLU6hMCjMI75M1A2tKUQC"), ("music", "media-source://media_source/local/a.mp3"),
                      ("music", "http://example.com/a.mp3"), ("music", "stormamp:track:abc"), ("music", "stormamp:playlist:7001:x"),
                      ("video", "Numb"), ("image", "In the End"), ("music", "   ")]:
        with pytest.raises(HomeAssistantError):
            await hass.services.async_call("media_player", "play_media", {"entity_id": ent, "media_content_type": kind,
                                           "media_content_id": mid}, blocking=True)
    assert loads() == []

    # search
    r = await hass.services.async_call("media_player", "search_media", {"entity_id": ent,
                                       "search_query": "In The End from my favourite playlist"},
                                       blocking=True, return_response=True)
    res = r[ent]
    res = res.as_dict() if hasattr(res, "as_dict") else res
    first = res["result"][0]
    first = first.as_dict() if isinstance(first, BrowseMedia) else first
    assert first["media_content_id"] == "stormamp:playlist:7001:12" and first["title"] == "In the End by Linkin Park", r

    # Assist: "play In The End from my favourite playlist" (the words after "play", as its sentences pass them)
    assert await async_setup_component(hass, "intent", {})
    await hass.async_block_till_done()                    # (its platforms: media_player's intents)
    resp = await intent.async_handle(hass, "test", "HassMediaSearchAndPlay",
                                     {"search_query": {"value": "In The End from my favourite playlist"},
                                      "name": {"value": "Lounge TV"}})
    assert resp.response_type == intent.IntentResponseType.ACTION_DONE, resp
    assert loads() == [("Playlist: Favourites", ["11", "12", "13"], 1)]
    resp = await intent.async_handle(hass, "test", "HassMediaSearchAndPlay",
                                     {"search_query": {"value": "Gym"}, "media_class": {"value": "playlist"},
                                      "name": {"value": "Lounge TV"}})
    assert loads() == [("Playlist: Gym", ["21"], 0)]
    await hass.config_entries.async_unload(entry.entry_id)


async def test_control_key_cannot_choose(hass: HomeAssistant, stormamp) -> None:
    sa = stormamp
    player_call(sa, "/api/remote/state", tv_state())
    entry = await add_entry(hass, sa, "control")
    feats = MediaPlayerEntityFeature(hass.states.get("media_player.lounge_tv").attributes["supported_features"])
    assert MediaPlayerEntityFeature.PAUSE in feats and MediaPlayerEntityFeature.PLAY_MEDIA not in feats
    assert MediaPlayerEntityFeature.BROWSE_MEDIA not in feats and MediaPlayerEntityFeature.SEARCH_MEDIA not in feats
    await hass.config_entries.async_unload(entry.entry_id)


def test_search_words_rule() -> None:
    for kind, mid in [("music", "Numb from my favourites"), ("", "Gym"), ("track", "Numb: Live"), ("playlist", "Gym"),
                      ("search", "In The End"), ("MUSIC", "Crawling"),
                      # (songs with a colon and no space: one colon doesn't make an id)
                      ("music", "4:44"), ("music", "11:11"), ("music", "Re:Stacks"), ("music", "5:15"),
                      ("track", "Untitled:07"), (None, "Tool:"), ("music", "12:30:00")]:
        assert is_search_words(kind, mid), (kind, mid)
    for kind, mid in [("music", "spotify:track:x"), ("music", "media-source://x"), ("music", "https://a/b"),
                      ("music", "stormamp:track:x"), ("video", "Numb"), ("url", "Numb"), ("music", ""), (None, "x:y:z"),
                      ("music", "spotify:track:4uLU6hMCjMI75M1A2tKUQC"), ("music", "library:album:12"),
                      ("music", "media-source:x"), ("music", "Media-Source://media_source/local/a.mp3"),
                      ("music", "stormamp:x"), ("music", "STORMAMP:playlist:7001:x"), ("music", "http://example.com/a.mp3")]:
        assert not is_search_words(kind, mid), (kind, mid)


async def test_long_poll_survives_odd_answers(hass: HomeAssistant, stormamp, monkeypatch) -> None:
    """A "v": null or an answer that isn't an object: the players show as unavailable (not still "connected"), the
    poll waits and asks again, and they're back once StormAmp answers properly. An entry made before StormAmp said
    whose a key is gets its person kept."""
    from pytest_homeassistant_custom_component.common import MockConfigEntry
    monkeypatch.setattr(hub_mod, "RETRY_MIN", 0.2)
    monkeypatch.setattr(hub_mod, "RETRY_MAX", 0.4)
    sa = stormamp
    player_call(sa, "/api/remote/state", tv_state())
    e = MockConfigEntry(domain=DOMAIN, data={CONF_URL: sa["url"], CONF_API_KEY: sa["control"]}, unique_id="old")
    e.add_to_hass(hass)
    assert await hass.config_entries.async_setup(e.entry_id)
    await hass.async_block_till_done()
    ent = "media_player.lounge_tv"
    assert hass.states.get(ent).state == "playing"
    assert len(e.data.get(CONF_PERSON, "")) == 16, e.data
    hub = e.runtime_data
    real = hub.client.devices
    odd = [{"v": None, "now": time.time(), "devices": []}, ["not", "an", "object"], "text", None,
           {"v": "7", "devices": "x"}, {"v": True}]
    asked = []

    async def devices(version=-1):
        if odd:
            asked.append(version)
            return odd.pop(0)
        return await real(version)

    hub.client.devices = devices
    player_call(sa, "/api/remote/state", tv_state(playing=False))      # (the held poll answers; then the odd ones)
    assert await wait_for(hass, lambda: hass.states.get(ent).state == "unavailable")
    assert await wait_for(hass, lambda: not odd and hass.states.get(ent).state == "paused", secs=12), \
        (odd, hass.states.get(ent).state)
    assert all(v == -1 for v in asked[1:]), asked                      # (after an odd one: asked afresh)
    assert hub._task is not None and not hub._task.done()
    player_call(sa, "/api/remote/state", tv_state(playing=True))
    assert await wait_for(hass, lambda: hass.states.get(ent).state == "playing")
    await hass.config_entries.async_unload(e.entry_id)


async def test_long_poll_survives_a_listener_that_raises(hass: HomeAssistant, stormamp, monkeypatch, caplog) -> None:
    """A listener that raises (an entity that can't write its state, say), with StormAmp answering and then with it
    lost: it's logged, the other listeners still hear, and the poll carries on (it ended for good: the players
    stayed unavailable until Home Assistant was restarted)."""
    monkeypatch.setattr(hub_mod, "RETRY_MIN", 0.2)
    monkeypatch.setattr(hub_mod, "RETRY_MAX", 0.4)
    sa = stormamp
    player_call(sa, "/api/remote/state", tv_state())
    entry = await add_entry(hass, sa, "control")
    ent = "media_player.lounge_tv"
    assert hass.states.get(ent).state == "playing"
    hub = entry.runtime_data
    told = []

    def bad() -> None:
        told.append(hub.connected)
        raise RuntimeError("a listener that fails")

    hub._listeners.insert(0, bad)                                      # (first, so the entities' come after it)
    real = hub.client.devices
    lost = [1, 1]

    async def devices(version=-1):
        if lost:
            lost.pop()
            raise hub_mod.StormAmpError("gone for a moment")
        return await real(version)

    player_call(sa, "/api/remote/state", tv_state(playing=False))      # (the held poll answers: bad() raises in _apply)
    assert await wait_for(hass, lambda: hass.states.get(ent).state == "paused"), hass.states.get(ent).state
    assert True in told and hub.connected
    hub.client.devices = devices
    player_call(sa, "/api/remote/state", tv_state(playing=True))       # (...and the next asks find StormAmp gone)
    assert await wait_for(hass, lambda: hass.states.get(ent).state == "unavailable"), hass.states.get(ent).state
    assert False in told                                               # (bad() raised while the error was being dealt with)
    assert await wait_for(hass, lambda: not lost and hass.states.get(ent).state == "playing", secs=12),         (lost, hass.states.get(ent).state)
    assert hub._task is not None and not hub._task.done()
    assert "A StormAmp listener failed" in caplog.text
    hub._listeners.remove(bad)
    await hass.config_entries.async_unload(entry.entry_id)


async def test_a_closed_tab_is_forgotten(hass: HomeAssistant, stormamp, monkeypatch) -> None:
    """Each browser tab is a player of its own ("<browser>.<tab>", static/remote.js): one that has been off StormAmp's
    list for TAB_FORGET_S is taken out of Home Assistant, device and all, and made again if that tab comes back. A TV
    (one id for good) is kept, however long it's gone (audit 2026-12-11, 44: every tab became a permanent device)."""
    from datetime import timedelta

    from homeassistant.helpers import device_registry as dr

    from custom_components.stormamp import media_player as mp_mod

    assert mp_mod.is_tab_player("3f2a9c1e-77b0-4c1a-9d1e-0a1b2c3d4e5f.k3j9x2", "web")
    assert not mp_mod.is_tab_player("tv-lounge", "tv") and not mp_mod.is_tab_player("cast-living-room", None)
    assert not mp_mod.is_tab_player("3f2a9c1e-77b0-4c1a-9d1e-0a1b2c3d4e5f", None)        # (the phone app's id)
    monkeypatch.setattr(mp_mod, "TAB_SWEEP", timedelta(seconds=0.5))
    sa = stormamp
    tab = "3f2a9c1e-77b0-4c1a-9d1e-0a1b2c3d4e5f.k3j9x2"
    player_call(sa, "/api/remote/state", tv_state())
    player_call(sa, "/api/remote/state", {"id": tab, "name": "Study PC", "kind": "web", "state": {"track": None}})
    entry = await add_entry(hass, sa)
    ents, devs = er.async_get(hass), dr.async_get(hass)
    tv_ent, tab_ent = "media_player.lounge_tv", "media_player.study_pc"
    assert hass.states.get(tab_ent).state == "idle" and ents.async_get(tab_ent) is not None

    async def sweep():                           # (the sweep runs every TAB_SWEEP: shortened here to half a second)
        await asyncio.sleep(1.2)
        await hass.async_block_till_done()

    # gone, but not for long: kept, unavailable
    player_call(sa, "/api/remote/bye", {"id": tab})
    player_call(sa, "/api/remote/bye", {"id": "tv-lounge"})
    assert await wait_for(hass, lambda: hass.states.get(tab_ent).state == "unavailable")
    await sweep()
    await hass.async_block_till_done()
    assert ents.async_get(tab_ent) is not None, "a tab gone for a moment was taken away"

    # gone for longer than TAB_FORGET_S: the tab's player is taken away, device and all; the TV's is kept
    monkeypatch.setattr(mp_mod, "TAB_FORGET_S", 0)
    await sweep()
    assert await wait_for(hass, lambda: ents.async_get(tab_ent) is None)
    ident = (DOMAIN, f"{entry.unique_id}_{tab}")
    assert devs.async_get_device(identifiers={ident}) is None
    assert hass.states.get(tab_ent) is None or hass.states.get(tab_ent).state == "unavailable"
    assert ents.async_get(tv_ent) is not None and devs.async_get_device(identifiers={(DOMAIN, f"{entry.unique_id}_tv-lounge")})

    # the same tab back: made again
    player_call(sa, "/api/remote/state", {"id": tab, "name": "Study PC", "kind": "web", "state": {"track": None}})
    assert await wait_for(hass, lambda: (hass.states.get(tab_ent) or None) is not None and hass.states.get(tab_ent).state == "idle")
    assert devs.async_get_device(identifiers={ident}) is not None

    # one left from before Home Assistant (re)started, not on the list now: counted from then, and taken away
    player_call(sa, "/api/remote/bye", {"id": tab})
    assert await wait_for(hass, lambda: hass.states.get(tab_ent).state == "unavailable")
    await hass.config_entries.async_reload(entry.entry_id)
    await hass.async_block_till_done()
    assert devs.async_get_device(identifiers={ident}) is not None
    await sweep()
    assert await wait_for(hass, lambda: devs.async_get_device(identifiers={ident}) is None)
    assert ents.async_get(tv_ent) is not None
    await hass.config_entries.async_unload(entry.entry_id)
