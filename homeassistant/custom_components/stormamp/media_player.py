"""Each of the person's StormAmp players (a browser, a TV, the phone app) as a media player.

What's on it, its position, volume, shuffle and repeat come from StormAmp. With a "control"
key it can be played, paused, skipped, seeked, and have its volume, shuffle and repeat set;
with a "read" key it only shows what's playing. With a "play" key it can also choose what plays:
the person's playlists in the media browser, and music found by name (Assist's "play In The End from
my favourite playlist on the Lounge TV", or media_player.play_media with those words). A player that's closed or asleep drops off
StormAmp's list and shows as unavailable until it's back; a browser tab's (each tab is a player of its own) is taken
away after a day off the list (TAB_FORGET_S), and made again if that tab comes back. Songs playing from a phone's own
storage are never sent to StormAmp, so they show only as "On the Phone".
"""
from __future__ import annotations

import re
import time
from datetime import datetime, timedelta, timezone
from typing import Any

from homeassistant.components.media_player import (
    BrowseError,
    BrowseMedia,
    MediaClass,
    MediaPlayerDeviceClass,
    MediaPlayerEntity,
    MediaPlayerEntityFeature,
    MediaPlayerState,
    MediaType,
    RepeatMode,
    SearchMedia,
    SearchMediaQuery,
)
from homeassistant.exceptions import HomeAssistantError
from homeassistant.config_entries import ConfigEntry
from homeassistant.core import HomeAssistant, callback
from homeassistant.helpers import device_registry as dr
from homeassistant.helpers.device_registry import DeviceInfo
from homeassistant.helpers.entity_platform import AddEntitiesCallback
from homeassistant.helpers.event import async_track_time_interval

from .api import StormAmpError
from .const import DOMAIN
from .hub import StormAmpHub

KIND_MODEL = {"web": "Web player", "tv": "TV", "phone": "Phone app"}
REPEAT_TO_HA = {"off": RepeatMode.OFF, "all": RepeatMode.ALL, "one": RepeatMode.ONE}
REPEAT_FROM_HA = {v: k for k, v in REPEAT_TO_HA.items()}
CONTROL_FEATURES = (
    MediaPlayerEntityFeature.PLAY | MediaPlayerEntityFeature.PAUSE | MediaPlayerEntityFeature.STOP
    | MediaPlayerEntityFeature.NEXT_TRACK | MediaPlayerEntityFeature.PREVIOUS_TRACK | MediaPlayerEntityFeature.SEEK
    | MediaPlayerEntityFeature.VOLUME_SET | MediaPlayerEntityFeature.VOLUME_STEP
    | MediaPlayerEntityFeature.SHUFFLE_SET | MediaPlayerEntityFeature.REPEAT_SET
)
CHOOSE_FEATURES = (
    MediaPlayerEntityFeature.PLAY_MEDIA | MediaPlayerEntityFeature.BROWSE_MEDIA | MediaPlayerEntityFeature.SEARCH_MEDIA
)
# what to play, as Home Assistant passes it around: "stormamp:playlist:<id>", "stormamp:playlist:<id>:<song id>",
# "stormamp:track:<song id>"; play_media looks for anything else as words, if it is words (is_search_words)
ROOT = "stormamp:playlists"


def media_id(playlist: str | None, track: str | None) -> str:
    if playlist:
        return f"stormamp:playlist:{playlist}" + (f":{track}" if track else "")
    return f"stormamp:track:{track}"


def parse_media_id(mid: str) -> tuple[str | None, str | None] | None:
    p = (mid or "").split(":")
    if len(p) in (3, 4) and p[0] == "stormamp" and p[1] == "playlist" and all(x.isdigit() for x in p[2:]):
        return p[2], (p[3] if len(p) == 4 else None)
    if len(p) == 3 and p[0] == "stormamp" and p[1] == "track" and p[2].isdigit():
        return None, p[2]
    return None


# what play_media may treat as words to look for: music (or no type), and text, not someone else's id
WORD_TYPES = {"", MediaType.MUSIC, MediaType.TRACK, MediaType.PLAYLIST, MediaType.ALBUM, MediaType.ARTIST, "search"}
# (an id's shape: a name that starts with a letter, then two parts or more with colons between and no spaces,
# "spotify:track:4u7…", "library:album:12". One colon isn't enough to say so: "4:44", "11:11" and "Re:Stacks" are songs)
_OTHER_ID = re.compile(r"[A-Za-z][\w.+-]*:[^\s:]*:\S*")


def is_search_words(media_type: MediaType | str | None, mid: str) -> bool:
    """Words ("In The End from my favourite playlist"), not an id that isn't StormAmp's (a URL, a media source,
    another service's id, or a broken stormamp: id): those are refused rather than looked for as words."""
    words = str(mid or "").strip()
    if not words or str(media_type or "").lower() not in WORD_TYPES:
        return False
    low = words.lower()
    return "://" not in words and not _OTHER_ID.fullmatch(words) and not low.startswith(("stormamp:", "media-source:"))


# A browser tab is a player of its own: its id is the browser's and the tab's ("<browser>.<tab>", static/remote.js), and
# a new tab (or the Windows app started again) gets a new one. Those were kept for good, one dead "unavailable" player
# per tab ever opened (audit 2026-12-11, 44). Now one that has been off StormAmp's list for TAB_FORGET_S while
# StormAmp answers is taken away, device and all; if that tab comes back, it's made again. TVs, phones, the watch and
# Chromecasts keep one id for good and are never taken away.
TAB_FORGET_S = 24 * 3600
TAB_SWEEP = timedelta(minutes=30)
_TAB_ID = re.compile(r"[\w-]+\.[a-z0-9]{1,8}")


def is_tab_player(player_id: str, kind: str | None) -> bool:
    """A web page's player, which a new tab makes anew (kind None: not known, as for one already gone)."""
    return kind in (None, "web") and bool(_TAB_ID.fullmatch(player_id or ""))


async def async_setup_entry(hass: HomeAssistant, entry: ConfigEntry, async_add_entities: AddEntitiesCallback) -> None:
    hub: StormAmpHub = entry.runtime_data
    made: set[str] = set()
    gone: dict[str, float] = {}          # a tab's player: when it was first seen off the list (while StormAmp answered)
    devices = dr.async_get(hass)
    prefix = f"{entry.unique_id}_"

    @callback
    def add(ids: list[str]) -> None:
        new = [StormAmpPlayer(hub, entry, i) for i in ids if i not in made]
        made.update(e.player_id for e in new)
        if new:
            async_add_entities(new)

    @callback
    def note_gone() -> None:
        if not hub.connected:
            return                       # (StormAmp out of reach says nothing about a tab)
        now = time.monotonic()
        for pid in made | set(gone):
            if pid in hub.players:
                gone.pop(pid, None)
            elif pid not in gone:
                gone[pid] = now

    @callback
    def forget(pid: str) -> None:
        gone.pop(pid, None)
        made.discard(pid)
        dev = devices.async_get_device(identifiers={(DOMAIN, prefix + pid)})
        if dev:                          # (its entity goes with it; made again if the tab comes back)
            devices.async_update_device(dev.id, remove_config_entry_id=entry.entry_id)

    @callback
    def sweep(_now: Any = None) -> None:
        note_gone()
        if not hub.connected:
            return
        now = time.monotonic()
        for pid, since in list(gone.items()):
            if pid not in hub.players and now - since >= TAB_FORGET_S and is_tab_player(pid, None):
                forget(pid)

    # tabs' players left from before Home Assistant started, and not on StormAmp's list now: how long they've been
    # gone isn't known, so they count from now (no entity is made for them: one is if the tab comes back)
    start = time.monotonic()
    for dev in dr.async_entries_for_config_entry(devices, entry.entry_id):
        for dom, ident in dev.identifiers:
            pid = ident[len(prefix):] if dom == DOMAIN and ident.startswith(prefix) else ""
            if pid and pid not in hub.players and is_tab_player(pid, None):
                gone[pid] = start

    add(list(hub.players))
    note_gone()
    entry.async_on_unload(hub.add_new_player_listener(add))
    entry.async_on_unload(hub.add_listener(note_gone))
    entry.async_on_unload(async_track_time_interval(hass, sweep, TAB_SWEEP))


class StormAmpPlayer(MediaPlayerEntity):
    _attr_has_entity_name = True
    _attr_name = None
    _attr_should_poll = False
    _attr_media_content_type = MediaType.MUSIC
    _attr_device_class = MediaPlayerDeviceClass.SPEAKER
    _attr_media_image_remotely_accessible = False   # (covers come through Home Assistant: the key never leaves it)

    def __init__(self, hub: StormAmpHub, entry: ConfigEntry, player_id: str) -> None:
        self.hub, self.player_id = hub, player_id
        self._attr_unique_id = f"{entry.unique_id}_{player_id}"
        d = hub.players.get(player_id) or {}
        self._attr_device_info = DeviceInfo(
            identifiers={(DOMAIN, f"{entry.unique_id}_{player_id}")},
            name=d.get("name") or "StormAmp player",
            manufacturer="StormAmp",
            model=KIND_MODEL.get(d.get("kind"), "Player"),
        )

    async def async_added_to_hass(self) -> None:
        self.async_on_remove(self.hub.add_listener(self.async_write_ha_state))

    # ------------------------------------------------------------------ what StormAmp says
    @property
    def _d(self) -> dict[str, Any] | None:
        return self.hub.players.get(self.player_id)

    @property
    def _st(self) -> dict[str, Any]:
        d = self._d
        st = d.get("state") if d else None
        return st if isinstance(st, dict) else {}

    @property
    def _track(self) -> dict[str, Any] | None:
        t = self._st.get("track")
        return t if isinstance(t, dict) else None

    @property
    def available(self) -> bool:
        return self.hub.connected and self._d is not None

    @property
    def supported_features(self) -> MediaPlayerEntityFeature:
        f = CONTROL_FEATURES if self.hub.can_control else MediaPlayerEntityFeature(0)
        return f | CHOOSE_FEATURES if self.hub.can_choose else f

    @property
    def state(self) -> MediaPlayerState | None:
        if not self._d:
            return None
        if not self._track:
            return MediaPlayerState.IDLE
        return MediaPlayerState.PLAYING if self._st.get("playing") else MediaPlayerState.PAUSED

    @property
    def media_title(self) -> str | None:
        return (self._track or {}).get("title")

    @property
    def media_artist(self) -> str | None:
        return (self._track or {}).get("artist")

    @property
    def media_album_name(self) -> str | None:
        return (self._track or {}).get("album")

    @property
    def media_content_id(self) -> str | None:
        rk = (self._track or {}).get("ratingKey")
        return str(rk) if rk else None

    @property
    def media_duration(self) -> int | None:
        t = self._track
        if not t:
            return None
        dur = self._st.get("dur") or (t.get("duration") or 0) / 1000
        return round(dur) if dur else None

    @property
    def media_position(self) -> float | None:
        return self._st.get("pos") if self._track else None

    @property
    def media_position_updated_at(self) -> datetime | None:
        at = (self._d or {}).get("at")
        if not self._track or not isinstance(at, (int, float)):
            return None
        return datetime.fromtimestamp(self.hub.server_to_local(at), tz=timezone.utc)

    @property
    def volume_level(self) -> float | None:
        v = self._st.get("volume")
        return max(0.0, min(1.0, float(v))) if isinstance(v, (int, float)) else None

    @property
    def shuffle(self) -> bool | None:
        s = self._st.get("shuffle")
        return bool(s) if s is not None else None

    @property
    def repeat(self) -> RepeatMode | None:
        return REPEAT_TO_HA.get(self._st.get("repeat"))

    @property
    def media_image_hash(self) -> str | None:
        t = self._track or {}
        return str(t.get("albumKey") or t.get("image") or "") or None

    @property
    def media_image_url(self) -> str | None:
        t = self._track or {}
        return t.get("image") if not t.get("albumKey") and str(t.get("image") or "").startswith("https://") else None

    async def async_get_media_image(self) -> tuple[bytes | None, str | None]:
        ak = str((self._track or {}).get("albumKey") or "")
        if ak.isdigit():
            try:
                return await self.hub.client.album_cover(ak)
            except StormAmpError:
                return None, None
        return await super().async_get_media_image()   # (a Tidal track's own cover)

    # ------------------------------------------------------------------ controls (a "control" key)
    async def _send(self, cmd: str, arg: Any = None) -> None:
        try:
            await self.hub.client.command(self.player_id, cmd, arg)
        except StormAmpError as e:
            from homeassistant.exceptions import HomeAssistantError
            raise HomeAssistantError(f"StormAmp: {e}") from e

    async def async_media_play(self) -> None:
        await self._send("play")

    async def async_media_pause(self) -> None:
        await self._send("pause")

    async def async_media_stop(self) -> None:
        await self._send("stop")

    async def async_media_next_track(self) -> None:
        await self._send("next")

    async def async_media_previous_track(self) -> None:
        await self._send("prev")

    async def async_media_seek(self, position: float) -> None:
        await self._send("seek", round(float(position), 1))

    async def async_set_volume_level(self, volume: float) -> None:
        await self._send("volume", round(max(0.0, min(1.0, float(volume))), 2))

    async def async_set_shuffle(self, shuffle: bool) -> None:
        await self._send("shuffle", bool(shuffle))

    async def async_set_repeat(self, repeat: RepeatMode) -> None:
        await self._send("repeat", REPEAT_FROM_HA.get(RepeatMode(repeat), "off"))

    # ------------------------------------------------------------------ choosing what plays (a "play" key)
    async def _ask(self, call):
        try:
            return await call
        except StormAmpError as e:
            raise HomeAssistantError(f"StormAmp: {e}") from e

    async def async_play_media(self, media_type: MediaType | str, media_id: str, **kwargs: Any) -> None:
        ids = parse_media_id(media_id)
        if ids is None:                                   # (words: the best match)
            if not is_search_words(media_type, media_id):
                raise HomeAssistantError(f"StormAmp can't play “{media_id}”: give words to look for, or a "
                                         "stormamp: id from the media browser")
            found = await self._ask(self.hub.client.find(str(media_id)))
            if not found:
                raise HomeAssistantError(f"StormAmp found nothing called “{media_id}”")
            ids = found[0]["playlist"], found[0]["track"]
        await self._ask(self.hub.client.play(self.player_id, playlist=ids[0], track=ids[1], shuffle=bool(self.shuffle)))

    def _item(self, r: dict) -> BrowseMedia:
        """A song or a playlist from StormAmp (find's results, a playlist's songs) for Home Assistant."""
        if r.get("kind") == "playlist":
            return BrowseMedia(media_class=MediaClass.PLAYLIST, media_content_id=media_id(r["playlist"], None),
                               media_content_type=MediaType.PLAYLIST, title=r.get("title") or "Playlist",
                               can_play=True, can_expand=True)
        title = r.get("title") or "Song"
        if r.get("artist"):
            title += f" by {r['artist']}"
        ak = str(r.get("albumKey") or "")
        mid = media_id(r.get("playlist"), r["track"])
        return BrowseMedia(media_class=MediaClass.TRACK, media_content_id=mid, media_content_type=MediaType.TRACK,
                           title=title, can_play=True, can_expand=False,
                           thumbnail=self.get_browse_image_url(MediaType.TRACK, mid, ak) if ak.isdigit() else None)

    async def async_browse_media(self, media_content_type: MediaType | str | None = None,
                                 media_content_id: str | None = None) -> BrowseMedia:
        if not self.hub.can_choose:
            raise BrowseError("This StormAmp key can't choose what plays")
        if not media_content_id or media_content_id == ROOT:
            pls = await self._ask(self.hub.client.playlists())
            return BrowseMedia(media_class=MediaClass.DIRECTORY, media_content_id=ROOT, media_content_type="playlists",
                               title="Playlists", can_play=False, can_expand=True,
                               children=[self._item({"kind": "playlist", "playlist": p["id"], "title": p["title"]})
                                         for p in pls], children_media_class=MediaClass.PLAYLIST)
        ids = parse_media_id(media_content_id)
        if not ids or not ids[0] or ids[1]:
            raise BrowseError(f"StormAmp has nothing to show for {media_content_id}")
        r = await self._ask(self.hub.client.playlist(ids[0]))
        return BrowseMedia(media_class=MediaClass.PLAYLIST, media_content_id=media_content_id,
                           media_content_type=MediaType.PLAYLIST, title=r["playlist"]["title"], can_play=True,
                           can_expand=True, children_media_class=MediaClass.TRACK,
                           children=[self._item({**t, "kind": "song", "playlist": ids[0], "track": t["ratingKey"]})
                                     for t in r["items"]])

    async def async_get_browse_image(self, media_content_type: str, media_content_id: str,
                                     media_image_id: str | None = None) -> tuple[bytes | None, str | None]:
        if media_image_id and media_image_id.isdigit():
            try:
                return await self.hub.client.album_cover(media_image_id, 240)
            except StormAmpError:
                pass
        return None, None

    async def async_search_media(self, query: SearchMediaQuery) -> SearchMedia:
        q = query.search_query
        want = set(query.media_filter_classes or [])
        if want == {MediaClass.PLAYLIST} and "playlist" not in q.lower():
            q += " playlist"                              # ("play the playlist Gym": Assist says which kind)
        found = await self._ask(self.hub.client.find(q))
        items = [self._item(r) for r in found]
        if want:
            items = [i for i in items if i.media_class in want]
        return SearchMedia(result=items)
