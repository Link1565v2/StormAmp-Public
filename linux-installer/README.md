# StormAmp Server Setup (Linux)

An app for Linux that puts StormAmp's server in Docker and looks after it: a window (GTK 4), and a command
line for a machine with no screen. It's for Debian, Ubuntu and Arch, and systems based on them.

It:

- installs Docker and its compose plugin if they're missing (apt or pacman), and starts Docker
- asks for the folders StormAmp should see, and writes `compose.yaml` with them mounted
- mounts SMB and NFS network shares on this machine, now and at every start-up
- builds StormAmp from its source (or pulls an image you name) and starts it
- later: changes folders, updates, starts, stops and restarts StormAmp, shows its log and opens it

## Installing it

There are no ready-made packages yet. Get StormAmp's source, then:

**Debian and Ubuntu:**

    sh linux-installer/packaging/debian/build-deb.sh
    sudo apt install ./linux-installer/dist/stormamp-server-setup_1.0.0_all.deb

**Arch:**

    cd linux-installer/packaging/arch
    makepkg -si

Then open **StormAmp Server Setup** from the applications menu, or run `stormamp-server-setup`.

## Using the window

1. **Server:** choose **Install Docker** if it isn't there. Debian 12 has no compose plugin of its own, so
   choose *Docker's Own Packages* there.
2. **Folders:** turn on the ones you want. For each, choose a folder on this machine or a network share.
3. **Settings:** the port, time zone, Plex's address, and where StormAmp comes from.
4. **Server:** choose **Save And Start**. The first build takes a few minutes; the Log page shows it.
5. **Open StormAmp**, then choose **Set up: choose your Plex server**.

To change something later, change it and choose **Save And Start** again.

| Folder | Inside StormAmp | For |
|---|---|---|
| Data Folder (always) | `/data` | settings, sign-ins, caches and the secret key |
| Music | `/music` | downloads, Tidarr, making Atmos songs stereo, deleting songs |
| Music Videos | `/videos` | where downloaded and Tidarr videos go |
| Playlist Backups | `/backups` | backups kept outside the data folder |
| Plex's Data Folder | `/plexdata`, read only | what only Plex's own database has |
| Other Folders | you choose | anything else |

Tidarr saves into the music folder, so it needs no folder of its own unless you keep one apart. The folder
inside StormAmp is best the same as the path Plex uses. Otherwise add the pair in StormAmp's **Settings >
Folders**.

Only the data and backups folders are made if they're missing. For the others, Setup says there's no folder there.

## The command line

    stormamp-server-setup setup            asks for everything, then saves and starts
    stormamp-server-setup status           is Docker running, is StormAmp running
    stormamp-server-setup start | stop | restart | update
    stormamp-server-setup logs -f          the server's log
    stormamp-server-setup compose          print the compose file
    stormamp-server-setup install-docker   (--docker-repo for Docker's own packages)

`--install-folder` before the command picks another install folder.

## Where things are kept

- **Install folder** (`/opt/stormamp` unless you choose another): `compose.yaml`, `stormamp-setup.json` and
  StormAmp's source. `compose.yaml` is written again at each save, so put your own additions in
  `compose.override.yaml` beside it.
- **Network shares:** a systemd mount unit each, in `/etc/systemd/system`. Docker waits for them at start-up,
  and still starts if one can't be reached.
- **Share passwords:** in `/etc/stormamp/credentials`, readable by root only. Never in the compose file, the
  settings or a log.

Removing the package leaves StormAmp, its data and the mounts as they are. Before removing it, turn off the
network shares you no longer want and save, which unmounts them.

## Permission

What needs root is done by a small helper, `stormamp-setup-helper`, after you give your password (pkexec in the
window, sudo on the command line). In the window your password is remembered for a few minutes, as that
helper is used several times in one save. Many remote and virtual desktops have nothing running that can show the
system's password box: there, Setup's window asks for the password itself, hands it to sudo, and forgets it when
that job is done. It's never saved, shown in the log or put on a command line. **Let Me Use Docker Without A Password** adds you to the `docker`
group, which is as powerful as root: untick it if you'd rather be asked.

## Checks

    cd linux-installer && python3 -m unittest discover -s tests

Tried on Debian 12, Debian 13 and Arch in containers. Not yet tried: a real desktop (the password prompt), a
real network share, Ubuntu, and ARM.
