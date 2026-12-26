# StormAmp for Home Assistant

Shows each of your StormAmp players (the web app in a browser, a TV, the phone app) as a media player in Home
Assistant: what's playing, its cover, position, volume, shuffle and repeat. It can also play, pause, skip,
seek, and set the volume, shuffle and repeat, and (with a key that may choose music) play your playlists and
songs by name, including by voice. Changes show up within a moment: StormAmp holds each request
open until something changes, so Home Assistant isn't polling all the time.

## What it can reach

It works with an **API key** that you make in StormAmp. A key belongs to the person who made it and only
reaches their own players:

- **Sees and Controls Playback**: their players, what's on them, album covers, and the controls above.
- **Controls and Chooses Music**: all of that, and choosing what plays: their playlists (names and songs) in
  Home Assistant's media browser, finding a song or playlist by name, and playing it. See *Playing music by
  name* below.
- **Sees What's Playing Only**: the same as the first, but without the controls.

No key reaches settings or sign-in, and none can change, make or delete playlists. Only a Controls and Chooses
Music key sees playlists or song names, and even then it can only *play* them: StormAmp builds the queue itself
from the playlist or song chosen, so a key can't hand a player anything else. Songs
playing from a phone's own storage are never sent to the server, so they only show as "On the Phone".

The key is shown once, and StormAmp keeps only a hash of it. Each key shows when it was last used and can be
revoked at any time. It also stops working when its person loses access to the Plex server. Making keys needs the
**Home Apps** tick in StormAmp's Settings › People (the owner's); if the owner takes it away, that person's keys are
locked (refused) for 30 days, then deleted, and work again if it's given back before then. If the key is
revoked, Home Assistant asks for a new one.

## Setting it up

1. In StormAmp, open **Settings › Account › API Keys**, name a key (e.g. "Home Assistant"), choose what it can do,
   then **Create Key** and **Copy Key**.
2. Copy `custom_components/stormamp` (also **Download for Home Assistant** in that window, a zip of it) into Home Assistant's `config/custom_components/` folder, then restart
   Home Assistant.
3. In **Settings › Devices & services › Add integration**, pick **StormAmp**. Enter StormAmp's address (e.g.
   `http://192.168.1.10:8765`, or its public address such as `https://music.example.com`) and the key. An
   `http://` address gets a warning first: the key goes over the network unencrypted, which is fine on a home
   network but not over the internet.

If a key stops working, Home Assistant asks for a new one; it has to be the same person's key, or it's refused
(a StormAmp too old to say whose a key is can't be checked).

A player shows up once it has been open since StormAmp last started. When a player is closed or asleep it
shows as unavailable, and comes back when it's opened again. A TV, a phone, the watch and a Chromecast keep the
same player for good. A web browser is different: each tab (and the Windows app each time it starts) is a player
of its own, so a tab that has been gone for a day is taken out of Home Assistant, and a new tab shows up as a new
player. For automations, a TV or the phone is the steadier choice.

## Playing music by name

With a **Controls and Chooses Music** key, each player can be told what to play:

- **By voice (Assist):** "Play In The End from my favourite playlist on the Lounge TV", "Play my Gym playlist
  on the Lounge TV", "Play Numb by Linkin Park on the Lounge TV". Home Assistant passes the words to StormAmp,
  which finds the best match: a song in one of your playlists ("… from my …"), a playlist ("my … playlist",
  "the playlist …"), or a song in the library. A playlist plays from that song on, as if you'd tapped it in
  the app (shuffled if the player has shuffle on). Small slips are fine ("favorite" finds "Favourites").
  If you have more than one media player, say which one ("on the Lounge TV"), or ask from a voice
  assistant in the same area.
- **In the media browser:** your playlists, then their songs, to play from any of them.
- **In automations and scripts:** `media_player.play_media` with words as the content id, or an id from the
  browser (`stormamp:playlist:<id>`, `stormamp:playlist:<id>:<song id>`, `stormamp:track:<song id>`). Words
  are looked for only with a music type (`music`, `track`, `playlist`, `album`, `artist`); another integration's
  id or a URL is refused rather than looked for as words:

  ```yaml
  action: media_player.play_media
  target:
    entity_id: media_player.lounge_tv
  data:
    media_content_type: music
    media_content_id: In The End from my favourite playlist
  ```

A key made before this only controls playback. To choose music, make a new key of this kind, then in Home
Assistant remove the StormAmp integration and add it again with the new key (the players keep their names).
Revoke the old key in StormAmp afterwards.

## Tests

`tests/` runs Home Assistant's own test harness against a throwaway StormAmp. That copy runs the real server
code, with temporary settings and no Plex.

    pip install pytest-homeassistant-custom-component
    pytest            (from this folder; STORMAMP_PYTHON names the Python that runs StormAmp, if not "python")

Or from the StormAmp folder, `python tests\run_all.py --ha` (or `run_all.py homeassistant`), which uses
`homeassistant\.venv` if it's there:

    python -m venv homeassistant\.venv
    homeassistant\.venv\Scripts\pip install pytest-homeassistant-custom-component

Home Assistant itself only runs on Linux; on Windows that check puts `tests\winstubs` (stand-in `fcntl` and
`resource` modules, just enough for the harness to import) on the path.

## No warranty

The Home Assistant integration is provided **as is, with no warranty of any kind**, and you use it **at
your own risk**, as with all of StormAmp (see [No warranty](../README.md#no-warranty) in the main README). The
StormAmp authors aren't liable for any loss or damage from using it. The full terms are sections 15 and 16 of
the [AGPL-3.0](../LICENSE).
