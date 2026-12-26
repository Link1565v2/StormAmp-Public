# StormAmp's server on Linux (Docker)

StormAmp's server runs in Docker on 64-bit Linux: Intel/AMD, and ARM (a Raspberry Pi 4 or 5, many a
NAS). Plex can be on the same machine or another one. The phone, TV and Windows apps connect to it
as they do to a Windows server. ARM hasn't been tried on a real machine yet.

**Before you start:** StormAmp is developed on Windows first, and on Linux it has been tested on Debian only. Ubuntu, Arch
and others may work, but expect some rough edges. If something goes wrong, please
[report it on GitHub](https://github.com/Link1565v2/StormAmp-Public/issues), with
your Linux version and what the log says. Leave out passwords and anything else private.

## Setting it up with an app

StormAmp Server Setup, for Debian, Ubuntu and Arch, does the steps below for you: it installs Docker, asks for
your music, music video and other folders, mounts network shares, and starts and updates the server. It has a window
and a command line. To install and open it, in a terminal:

    curl -fsSL https://raw.githubusercontent.com/Link1565v2/StormAmp-Public/main/linux-installer/get.sh | sh

To open it again later, choose **StormAmp Server Setup** in the applications menu, or run `stormamp-server-setup`.
There's also a package to download and double-click: see [StormAmp Server Setup](../linux-installer/README.md).

## Setting it up by hand

There's no ready-made image yet, so it's built from StormAmp's source, which takes a few minutes:

1. Get StormAmp's source: `git clone` its repository, or download it as a ZIP and unzip it.
2. In its `docker` folder, open `compose.yaml` and change the folders on the left of each `:` to yours.
3. Make the data folder and give it to the account in `user:`:
   `mkdir data && sudo chown 1000:1000 data`
4. `docker compose up -d --build`
5. Open `http://<this machine>:8765`, choose **Set up: choose your Plex server** and sign in with the
   Plex account that owns the server.

To stop it: `docker compose down`. Your settings are in the data folder and stay.

**"Bad host":** StormAmp only answers to names and ports it knows. If you changed the port, put it in
`STORMAMP_HOST_PORTS`; if you open it by a machine name of your own, put that in
`STORMAMP_HOST_NAMES` (commas between several).

## The data folder

Everything StormAmp keeps is in `/data`. Back it up, **with `secret.key`**: that's the key the sign-ins
kept there are locked with, and without it everyone has to sign in to their services again. Anyone
with a copy of the whole folder can read those sign-ins, so treat a backup as you would a password.
To keep the key elsewhere (a Docker secret), name its file in `STORMAMP_SECRET_KEY_FILE`.

## Playlist backups

The nightly playlist backups go in the data folder (`data/playlist-backups`), so they're outside the
container already and stay when it's updated. To keep them somewhere else, add that folder to `volumes`
(`/path/to/backups:/backups`), run `docker compose up -d`, then set `/backups/csv` and `/backups/m3u`
in **Settings > Playlist Backups**. StormAmp can only use folders listed under `volumes`, and the account
in `user:` has to be able to write there.

## Your music

Playing, the visualiser and Apple Lossless for iPhones work without it, through Plex. Mount your music
folder for the parts that change files: making Atmos songs stereo, downloads, moving music videos and
deleting songs. Mounting it at the same path Plex uses is simplest; otherwise add the pair in
**Settings > Folders > Where Plex's Files Are**.

## Plex on the same machine

Mount Plex's data folder read-only and set `STORMAMP_PLEX_DATA`, as `compose.yaml` shows, for what's
read from Plex's own database (playlist entries Plex hides). It's used once you've chosen that Plex in StormAmp;
a folder from a different Plex is ignored. With `STORMAMP_PLEX_URL` set as well
(this machine's address, not `127.0.0.1`, which inside Docker is the container itself), StormAmp uses
that Plex without being set up. The account in `user:` has to be able to read the folder.

## YouTube Music

There's no browser in the container, so the sign-in is copied from yours: the YouTube Music page says
how. StormAmp takes it at its https address (see *Away from home* in the main guide). Without one, the owner can turn
on **Allow Sign-Ins over http at Home** there. It's off to begin with, because over plain http
the sign-in crosses your home network unencrypted. The Windows app's own sign-in button always
needs the https address.

## Updating

**Settings > Server Updates** says when there's a new version. How to install it depends on how you set StormAmp up:

- **With StormAmp Server Setup:** open it and choose **Update StormAmp**, or have it tell you or install new versions for
  you, under **Updates And Service**. Use this rather than the commands Server Updates shows.
- **By hand:** in the `docker` folder, `git pull`, then `docker compose up -d --build`.

## The apps

A server built from the source doesn't have the phone, watch and Windows apps to hand out. Get them from
[StormAmp's releases](https://github.com/Link1565v2/StormAmp-Public/releases/latest) instead, and get newer ones there
too. They connect to a Linux server the same way.

## What's different from Windows

- **Pay Back on Tidal** needs a Windows server: its Tidal player is a Windows program.
- **Duplicate Songs** has Copy Path in place of showing the file in File Explorer.
- **Atmos originals** are kept in `.atmos-originals` in the music folder for 30 days, not a Recycle Bin.
  **Settings > Tidarr > Dolby Atmos** lists them, with Put Back.
- There's no tray icon: `docker compose logs -f stormamp` shows the log, or Setup's **Log** page if you used it.
