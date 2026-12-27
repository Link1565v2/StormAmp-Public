<p align="center">
<picture>
<source media="(prefers-color-scheme: dark)" srcset="../branding/stormamp-logo.png">
<img src="../branding/stormamp-logo-dark.png" alt="StormAmp" width="360">
</picture>
</p>

<p align="center"><b>A music player and playlist editor for your own Plex server.</b><br>
Self-hosted, for you and the people you share your music with.</p>

<p align="center">
<a href="https://github.com/Link1565v2/StormAmp-Public/releases/latest">Download</a> ·
<a href="#getting-started">Getting started</a> ·
<a href="../README.md">Full guide</a> ·
<a href="../CHANGELOG.md">What's New</a> ·
<a href="../LICENSE">AGPL-3.0</a>
</p>

![Now Playing: the Flow visualiser over the album cover, with Up Next beside it](../docs/screenshots/now-playing.png)

## What it does

- **Plays everywhere.** In a browser, on Android phones (with Android Auto and a watch app), on Android and
  Samsung TVs, and in a Windows app. One device can play on another, and it casts to Chromecast.
- **Edits playlists properly.** A full editor with undo, duplicate finding, importing lists matched song by
  song, editing song details, and a backup of every playlist each night.
- **Brings your other services in.** Tidal, Spotify and YouTube Music, downloads, audiobooks and more (see
  [Works with](#works-with), below).
- **Listens like a modern app.** Made for You mixes and radio, lyrics, an equaliser, crossfade, downloads
  for offline listening, and visualisers.
- **Made for a household.** Each person signs in with their own Plex account and has their own playlists,
  with shared playlists, listening parties and Home Assistant control.

### Works with

- **Tidal, Spotify and YouTube Music:** your playlists there kept in step with Plex, one way or both ways, and
  new releases on Tidal and YouTube Music from the artists you follow.
- **Tidarr and yt-dlp:** download albums, songs and music videos from Tidal and YouTube Music straight into your
  library.
- **Audiobookshelf:** your audiobooks beside your music, with read-along text made by Whisper.
- **Audible, through Libation:** each person's Audible books downloaded into Audiobookshelf as they buy them.
- **Home Assistant:** each player as a media player, with voice control.
- **Android Auto, Chromecast and Discord:** in the car, on the TV, and what you're playing shown on Discord
  (from the Windows app).
- **MusicBrainz, Discogs, Last.fm and LRCLIB:** song details, genres, covers and lyrics.

| | |
|---|---|
| ![A playlist page with its tracks](../docs/screenshots/playlist.png) | ![An artist's page in the library](../docs/screenshots/artist.png) |
| ![A full-screen visualiser](../docs/screenshots/visualiser.png) | ![The TV app's Home, made for the remote](../docs/screenshots/tv.png) |

<p align="center"><img src="../docs/screenshots/phones.png" alt="On a phone: the playlist list, and Now Playing" width="520"></p>

## The server is required

StormAmp is a **server** that you run next to your Plex server, on a Windows PC or on Linux in Docker.
Everything else (the web app, the phone, watch, Windows and TV apps) is a **client** of that server. The apps
don't talk to Plex on their own and can't be used without a StormAmp server to sign in to.

<p align="center"><img src="../docs/screenshots/how-it-fits.svg" alt="Plex feeds the StormAmp server, which serves the browser, Android, watch, Windows and TV apps" width="760"></p>

### Your server hands out the apps

You don't need to fetch the apps from anywhere. The server carries them and gives them to the people who use it
(a Linux server built from the source doesn't have them: see [Linux and Docker](../docker/README.md#the-apps)):

- **Android phones** are offered the app when they open StormAmp in the browser.
- **Android TV** boxes use that same Android app, which opens a screen made for the remote. The server's owner
  puts it on the box from **Settings › Account › Android TV App** (over the box's Network debugging; the server
  fetches Google's adb for it when asked), and after that it updates itself.
- **Wear OS watches** get the watch app from the phone (**Settings › Account › Watch App › Install on Watch**).
- **Windows PCs** are offered the Windows app in the browser, or from **Settings › Account › Windows App**.
- **Samsung TVs** need the TV app installed by hand (see [TV apps](#tv-apps), below).

Once installed, **each app updates itself from your server**. When the server updates, the apps follow.

### TV apps

The TV apps were designed and tested on two Samsung TVs, a **Q60B** (2022, Tizen 6.5) and an **RU7100**
(2019, Tizen 5.0), and on one Android TV box. Other TVs may work as they are, or may need changes.

The TV apps are offered as they are, **with no warranty, and you use them at your own risk**. If yours needs
changes, an AI coding tool can help you adapt the TV app to suit your own TV: point it at `tizen/` and
`static/tv.html` / `static/tv.js`.

### Why the apps are on GitHub Releases too

[GitHub Releases](https://github.com/Link1565v2/StormAmp-Public/releases/latest) also has the Android, watch
and Windows apps as standalone downloads. They're there **for transparency and convenience**: so you can see
exactly what the server hands out, or install an app before you've opened StormAmp on that device. They are
the same apps, and they still need a StormAmp server to connect to. Most people never need them.

## Getting started

You'll need a Plex Media Server with a music library.

- **Windows (10 or 11, 64-bit):** download **StormAmpServerSetup** from
  [the latest release](https://github.com/Link1565v2/StormAmp-Public/releases/latest) and run it. Everything
  it needs is inside, with nothing else to install. Then open http://127.0.0.1:8765. Details:
  [Installing on Windows](../README.md#installing-on-windows).
- **Linux (Debian, Ubuntu or Arch):** the [StormAmp Server Setup](../linux-installer/README.md) app installs
  Docker, asks for your folders and starts the server. Or set it up yourself with
  [Linux and Docker](../docker/README.md).
  **StormAmp is developed on Windows first, and on Linux it has been tested on Debian only.** Please
  [report any problems](https://github.com/Link1565v2/StormAmp-Public/issues).
- **From source:** `git clone https://github.com/Link1565v2/StormAmp-Public.git`, then see the
  [full guide](../README.md). Running from source needs Python 3.13.

On Windows, the server updates itself from this repository's releases, each one signed and checked before it
installs. On Linux, StormAmp Server Setup can look for updates and install them.

## Learn more

- **[The full guide](../README.md):** every feature and setting, in detail. Your StormAmp shows it too, in
  **Settings › Guide**.
- **The apps:** [Android](../android/README.md) · [Watch](../android/wear/README.md) ·
  [Windows](../windows/README.md) · [Samsung TV](../tizen/README.md) ·
  [Home Assistant](../homeassistant/README.md)
- **[What's New](../CHANGELOG.md):** the newest changes first.

## No warranty

StormAmp is provided **as is, with no warranty of any kind**, and you use all of it (the server, the web app,
the Android, watch, Windows and TV apps, and the Home Assistant integration) **at your own risk**. It changes
your Plex playlists and song details, syncs with Tidal, YouTube Music and Spotify, and can download and delete
files, so keep backups of your music and playlists. The StormAmp authors aren't liable for any loss or damage
from using it. The full terms are sections 15 and 16 of the [AGPL-3.0](../LICENSE).

## Licence

StormAmp is free software under the [GNU AGPL-3.0](../LICENSE). If you run a changed StormAmp for other
people, offer them its source too. Forks, please give yours a different name.
