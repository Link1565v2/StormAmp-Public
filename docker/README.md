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
and a command line. [Its guide](../linux-installer/README.md) goes through it step by step, with pictures. To install and open
it, in a terminal:

    curl -fsSL https://raw.githubusercontent.com/Link1565v2/StormAmp-Public/main/linux-installer/get.sh | sh

To open it again later, choose **StormAmp Server Setup** in the applications menu, or run `stormamp-server-setup`.
From Setup 1.0.5 it can update both StormAmp and itself, by a button or by itself, so that command is only needed once.
There's also a package to download and double-click: see [StormAmp Server Setup](../linux-installer/README.md).

![StormAmp Server Setup, with StormAmp running](../docs/screenshots/setup-server.png)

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

**To a new computer:** use **Settings > Server > Move StormAmp** on the old one, from Windows to Docker or back too.
Put the `.stormamp` file it makes in the new one's data folder, readable by the account in `user:`, open StormAmp and choose
**Bring StormAmp From Another Computer**. **To another folder on this computer:** `docker compose down`, move the
folder, change the left side of its `:/data` line in `compose.yaml`, and `docker compose up -d`.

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

## Music videos

Where downloaded (yt-dlp) and Tidarr videos go is StormAmp's **Settings > Folders > Music Videos**: **Separate
Folder** (Plex's music videos folder, mounted as `/videos` at the path Plex uses, or paired) or **Alongside The
Music** (beside each song in the music folder, which then can't be read only). To set it for the server instead,
put `STORMAMP_MV_PLACE: "folder"` or `"alongside"` under `environment:`. If Tidarr saves its videos somewhere
other than the music folder, mount that folder and name it in `STORMAMP_TIDARR_VIDEOS` (e.g. `/tidarr-videos`):
StormAmp looks there too and moves each one where music videos go. yt-dlp downloads into the data folder's cache
first; to use another folder, mount it and name it in `STORMAMP_VIDEO_WORK` (e.g. `/video-downloads`). StormAmp
Server Setup does all three on its Folders page.

## Plex on the same machine

A Plex installed the normal way (its `.deb`, the AUR, a snap) stays as it is. StormAmp runs in Docker beside it and talks
to it over the network, so nothing in Plex has to move into Docker. Updating or restarting one leaves the other alone, and
if Plex stops, StormAmp stays up and carries on when it's back. This hasn't been tried with a real Plex on Linux yet.

With StormAmp Server Setup:

1. **Folders > Music** and **Music Videos:** choose the folders Plex uses, and make the path inside StormAmp the same. If Plex
   uses `/srv/music`, use `/srv/music`, not the `/music` it starts with. If they differ, add the pair in StormAmp's
   **Settings > Folders > Where Plex's Files Are**.
2. **Folders > Plex's Data Folder** (optional): choose **Find It For Me**. It's mounted read-only, and lets StormAmp find
   repeats of a song that Plex hides in a playlist.
3. **Settings > Plex's Address:** leave it empty.
4. Choose **Save And Start**, open StormAmp, choose **Set up: choose your Plex server** and sign in with the Plex account
   that owns the server.

By hand, it's the same in `compose.yaml`: mount the music folders at the paths Plex uses, and for step 2 mount Plex's data
folder read-only and set `STORMAMP_PLEX_DATA`. That folder is used once you've chosen that Plex in StormAmp; a folder from a
different Plex is ignored.

If something doesn't work:

- **StormAmp can't reach Plex:** `127.0.0.1` inside Docker is the container itself, so StormAmp needs this machine's network
  address, like `192.168.1.10`. A firewall on this machine can also stop Docker reaching Plex: allow port 32400 from Docker's
  network.
- **Downloads, Atmos or deleting songs fail:** Plex runs as its own account (usually `plex`) and StormAmp as yours (`user:` in
  the compose file). Yours needs to be able to write to the music folders, and Plex's to read what StormAmp adds. A group
  that both are in, with access to those folders, does it.
- **Plex's Address doesn't skip choosing a server:** giving the address (`STORMAMP_PLEX_URL`) and Plex's data folder is meant
  to use that Plex without being set up. But it reads Plex's settings file, `Preferences.xml`, which often only Plex's own
  account can read. Leave the address empty and choose Plex in StormAmp instead.

## Plex on a different kind of computer

StormAmp on Windows with Plex on Linux, or StormAmp on Linux with Plex on Windows: both are fine, as StormAmp talks to Plex
over the network. Neither has been fully tested yet.

Either way:

- Open StormAmp, choose **Set up: choose your Plex server** and sign in with the Plex account that owns it.
- Plex's computer has to be on, and its firewall has to let port 32400 in.
- Playing, playlists, syncs, the visualiser and Apple Lossless for iPhones need no shared folders. Only what changes your
  music files does: downloads, making Atmos songs stereo, moving music videos and deleting songs.
- Repeats of a song that Plex hides in a playlist aren't listed, as that needs Plex's database on the same machine.

**StormAmp on Windows, Plex on Linux:**

1. On the Linux machine, share the music folder with Samba, for an account that can write to it.
2. In StormAmp, choose **Settings > Folders > Find My Music Folder**, sign in to that machine, and turn on **Let StormAmp
   Change Files**. It links Plex's path to the share for you.

**StormAmp on Linux, Plex on Windows:**

1. On the Windows PC, share the music folder, with permission to change files.
2. In StormAmp Server Setup, add it under **Folders > Music** as a network share, then choose **Save And Start**. Setup
   connects it now and at every start-up.
3. In StormAmp, in **Settings > Folders > Where Plex's Files Are**, add the pair: what Plex says, like `M:\Music`, and
   `/music`.
4. Leave **Plex's Data Folder** off in Setup.

Add the share in Setup, not with **Find My Music Folder**: on a Linux server that only covers making Atmos songs stereo.

## Making Dolby Atmos songs stereo

Chrome, Brave and most phones can't play Dolby Atmos songs, so StormAmp makes a stereo FLAC of each new one in your music
folder (**Services > Tidarr > Dolby Atmos**, on unless you turn it off). It has to be able to write to that folder. How it gets
the folder, and where the Atmos originals go, depends on where StormAmp and Plex run:

| Setup | How StormAmp gets the folder | Where originals go |
|---|---|---|
| StormAmp on Windows, music on that PC | It already has it | Recycle Bin |
| StormAmp on Windows, Plex on Linux | **Find My Music Folder**, with **Let StormAmp Change Files** on | `.atmos-originals` in the music folder, for 30 days |
| StormAmp and Plex on Linux | The music folder added in Setup | `.atmos-originals`, for 30 days |
| StormAmp on Linux, Plex on Windows | A network share added in Setup | `.atmos-originals`, for 30 days |

On Windows, a drive with its Recycle Bin off or too small for the song uses `.atmos-originals` too. Originals kept there are
listed on the Dolby Atmos page, with **Put Back**. More is in the main guide, under
[Dolby Atmos from Tidal, made stereo](../README.md#dolby-atmos-from-tidal-made-stereo).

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

## Docker on Windows

On Windows, use [the Windows installer](../README.md#installing-on-windows) instead: it has every feature, updates itself, and
can run as a Windows service before anyone signs in. Docker is only worth it if you already run everything in Docker Desktop,
and StormAmp **hasn't been tested there**. StormAmp Server Setup is for Linux only, so set it up by hand as above, with these
differences:

- **Linux containers:** Docker Desktop has to be using them (it does unless you changed it).
- **Folders:** Windows paths go on the left, with quotes: `- "M:/Music:/music"`. Skip `chown` in step 3.
- **Where Plex's files are:** Plex on Windows says `M:\Music` and StormAmp sees `/music`, so add that pair in
  **Settings > Folders > Where Plex's Files Are**.
- **Plex on the same PC:** leave out `STORMAMP_PLEX_DATA` and `STORMAMP_PLEX_URL`, and choose your Plex server in StormAmp.
  Repeats that Plex hides in a playlist aren't listed.
- **Starting:** Docker Desktop normally starts when you sign in to Windows, so StormAmp isn't there until then.
- **Speed:** work that goes through a lot of files, like looking for Atmos songs in a big library, is likely to be slower.
- **Moving from the Windows server:** everyone has to sign in to their services again, as those sign-ins are locked to the
  Windows account. Don't run both on port 8765.

What's listed below is missing there too.

## What's different from Windows

- **Pay Back on Tidal** needs a Windows server: its Tidal player is a Windows program.
- **Duplicate Songs** has Copy Path in place of showing the file in File Explorer.
- **Atmos originals** are kept in `.atmos-originals` in the music folder for 30 days, not a Recycle Bin.
  **Services > Tidarr > Dolby Atmos** lists them, with Put Back.
- There's no tray icon: `docker compose logs -f stormamp` shows the log, or Setup's **Log** page if you used it.
