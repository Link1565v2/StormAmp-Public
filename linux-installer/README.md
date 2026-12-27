# StormAmp Server Setup (Linux)

An app for Linux that puts StormAmp's server in Docker and looks after it: a window (GTK 4), and a command
line for a machine with no screen. It's for Debian, Ubuntu and Arch, and systems based on them.

**Before you start:** StormAmp is developed on Windows first, and on Linux it has been tested on Debian only. Ubuntu, Arch
and others may work, but expect some rough edges. If something goes wrong, please
[report it on GitHub](https://github.com/Link1565v2/StormAmp-Public/issues), with
your Linux version and what Setup's Log page says. Leave out passwords and anything else private.

It:

- installs Docker and its compose plugin if they're missing (apt or pacman), and starts Docker
- asks for the folders StormAmp should see, and writes `compose.yaml` with them mounted
- mounts SMB and NFS network shares on this machine, now and at every start-up
- builds StormAmp from its source (or pulls an image you name) and starts it
- later: changes folders, updates, starts, stops and restarts StormAmp, shows its log and opens it

## Installing it

**The quick way,** in a terminal, on Debian, Ubuntu and Arch:

    curl -fsSL https://raw.githubusercontent.com/Link1565v2/StormAmp-Public/main/linux-installer/get.sh | sh

(No curl? `wget -qO-` in place of `curl -fsSL`.) It downloads the package, checks it, asks for your password to
install it and what it needs, then opens Setup. You only need it once: after that Setup
[updates itself](#updating-setup-itself).

**By downloading the package:** get the newest `stormamp-server-setup` file from
[StormAmp's releases](https://github.com/Link1565v2/StormAmp-Public/releases): the `.deb` for Debian and Ubuntu, the
`.pkg.tar.zst` for Arch. Double-click it, or install it in a terminal, in the folder it's in:

    sudo apt install ./stormamp-server-setup_*_all.deb          # Debian, Ubuntu
    sudo pacman -U stormamp-server-setup-*-any.pkg.tar.zst      # Arch

**If you double-click it and Install does nothing,** the desktop has nothing running that can ask for your password.
That's common on remote and virtual desktops. Use either of the terminal ways above instead. Setup itself is fine
there: it asks in its own window.

**If it says it couldn't get a lock,** another install or update is running, or is waiting for an answer in another
window. Finish or close it, then try again.

**From StormAmp's source:** `sh linux-installer/packaging/debian/build-deb.sh` makes the `.deb` (in
`linux-installer/dist`), or `makepkg -si` in `linux-installer/packaging/arch` builds and installs it on Arch.

## Starting it

The quick way opens Setup for you. After that, or if you installed it another way, choose **StormAmp Server Setup** in the
applications menu, or run this in a terminal:

    stormamp-server-setup

On a machine with no screen, `stormamp-server-setup setup` asks the same things in the terminal.

## Setting StormAmp up, step by step

The window has four pages: **Server**, **Folders**, **Settings** and **Log**. Nothing is saved until you choose **Save And
Start**. A box that's wrong keeps what you typed and says why underneath.

### 1. Install Docker

![The Server page before Docker is there, with Install Docker](../docs/screenshots/setup-docker.png)

On the **Server** page, choose **Install Docker**, and type your password when it's asked for. If it says Docker is already
installed and running, go to step 2.

- **Install From:** *This System's Own Packages* is right for most. On Debian 12, choose *Docker's Own Packages*, as Debian 12
  has no compose plugin of its own.
- **Let Me Use Docker Without A Password** saves being asked each time, and automatic updates of StormAmp need it. It takes
  effect once you've signed out of this machine and in again. It's also as powerful as root: see [Permission](#permission).

### 2. Choose your folders

![The Folders page: the data folder, and a music folder on this machine](../docs/screenshots/setup-folders.png)

On the **Folders** page, turn on the ones you want. Only the **Data Folder** is needed, and it's filled in for you. Music plays
through Plex without the rest; they're for what changes your files, like downloads.

- **Folder On This Machine** is where the folder really is. **Browse…** picks it.
- **Folder Inside StormAmp** is the name StormAmp sees it by. Make it the same as the path Plex uses for that folder, and
  there's nothing more to set up.
- **Read Only** stops StormAmp changing anything in it.

**For a folder on a NAS or another computer,** change **Where It Is** to **A Network Share**:

![A music videos folder on a network share, with its server, share name, username and password](../docs/screenshots/setup-share.png)

- **Share Type:** SMB for Windows, Samba and most NAS boxes, or NFS.
- **Server:** its name or address, like `nas.local` or `192.168.1.20`. Leave the port empty unless it isn't the usual one.
- **Share:** the name it's shared under, and a folder in it if you like, such as `Music/Library`.
- **Username** and **Password:** ones that can open the share, and write to it if StormAmp should change files there.
- **Mount It At:** where it appears on this machine. The one filled in is fine; the folder has to be empty or not there yet.

What each folder is for is in [the table below](#what-each-folder-is-for).

### 3. Look over the settings

![The Settings page: port, machine names, time zone, Plex's address and where StormAmp comes from](../docs/screenshots/setup-settings.png)

Most people can leave the **Settings** page as it is.

- **Port:** change it if something else uses 8765.
- **Machine Names:** if StormAmp says "Bad host" when you open it by a name, put that name here.
- **Time Zone:** when nightly jobs run. It's taken from this machine.
- **Plex's Address:** leave it empty and choose your Plex server in StormAmp instead.
- **StormAmp From:** its source on GitHub, built here. You can use a source folder of your own or a ready-made image.
- **Install Folder:** where Setup keeps StormAmp's files. `/opt/stormamp` unless you choose another.

### 4. Save and start

![The Server page with StormAmp running, and its address](../docs/screenshots/setup-server.png)

Back on the **Server** page, choose **Save And Start**. The first build takes a few minutes, and the **Log** page shows how it's
going. When it's done, Setup offers to run StormAmp as a service and look for updates.

Then choose **Open StormAmp**, choose **Set up: choose your Plex server**, and sign in with the Plex account that owns the
server. On a phone or another computer at home, open `http://<this machine's address>:8765`.

**To change something later,** open Setup, change it and choose **Save And Start** again. **Start**, **Stop** and **Restart** are
there too.

## What each folder is for

| Folder | Inside StormAmp | For |
|---|---|---|
| Data Folder (always) | `/data` | settings, sign-ins, caches and the secret key |
| Music | `/music` | downloads, Tidarr, making Atmos songs stereo, deleting songs |
| Music Videos | `/videos` | where downloaded and Tidarr videos go, with **Music Videos Go In** at Separate Folder |
| Tidarr's Videos | `/tidarr-videos` | only if Tidarr saves videos somewhere other than the music folder |
| Video Downloads | `/video-downloads` | where yt-dlp downloads videos before they're moved (else the data folder) |
| Playlist Backups | `/backups` | backups kept outside the data folder |
| Plex's Data Folder | `/plexdata`, read only | what only Plex's own database has |
| Other Folders | you choose | anything else |

**Music Videos Go In**, above the Music Videos folder, is where downloaded and Tidarr videos end up: **Separate
Folder** (the Music Videos folder, which you then need), **Alongside The Music** (beside each song in the Music
folder, which you then need, not read only) or **Choose In StormAmp** (StormAmp's **Settings > Folders > Music
Videos**, the usual). The first two are kept for the server, and StormAmp's Settings shows them but can't change them.

Tidarr saves into the music folder, so it needs no folder of its own unless you keep one apart. The folder
inside StormAmp is best the same as the path Plex uses. Otherwise add the pair in StormAmp's **Settings >
Folders**.

**Plex's Data Folder** is only for when Plex runs on this machine; leave it off if Plex is on another computer. Setup
looks for it when you turn it on, or when you choose **Find It For Me**. See
[Plex on the same machine](../docker/README.md#plex-on-the-same-machine) for the rest. Plex's data folder is the one that holds "Plex Media Server":

| Plex from | Its data folder |
|---|---|
| Plex's own package (Debian, Ubuntu) | `/var/lib/plexmediaserver/Library/Application Support` |
| Arch (AUR) | `/var/lib/plex` |
| Snap | `/var/snap/plexmediaserver/common/Library/Application Support` |
| Docker | `Library/Application Support` in the folder its `/config` is kept in |

Setup remembers your choices once you've chosen **Save And Start**, and has them filled in the next time you open it,
even after updating Setup. A network share's password is kept too, where only root can read it.

Audiobooks don't need a folder: StormAmp gets them from Audiobookshelf over the network. Connect it in
StormAmp, under **Books**.

Only the data and backups folders are made if they're missing. For the others, Setup says there's no folder there.

## Updates and running as a service

![Updates And Service, and This Setup App with a newer Setup available](../docs/screenshots/setup-updates.png)

These are under **Updates And Service** on the Server page. After the first **Save And Start**, Setup also offers to
install StormAmp as a service.

**When There's A Newer StormAmp:**
- **Don't Look:** Setup only looks when you choose **Check For Updates**.
- **Tell Me:** Setup looks once a day, even when it's closed. If you're signed in to this machine's desktop you get a
  notification; otherwise it says so when you next open Setup.
- **Install It For Me:** it's installed at the time you choose, or when the machine is next on, which
  restarts StormAmp. If the new version doesn't
  answer within five minutes, the one before is put back, and that version isn't tried again unless you choose
  **Update StormAmp**. A StormAmp you've stopped is left alone.

New means a release, not every change to the source. **Update StormAmp** gets the newest source, which can be a little
later than the release. With your own source folder, updating is up to you.

**Run StormAmp As A System Service:** StormAmp starts with this machine either way, because Docker starts it. As a service
(`stormamp-server.service`) it's also stopped cleanly at shutdown, shows in `systemctl`, and starts again after a restart
even if you'd stopped it. Turning it off leaves StormAmp running.

Both run as you, with the use of Docker (the `docker` group), not as root, and need systemd.

## Updating Setup itself

From Setup 1.0.5, no terminal is needed. When there's a newer Setup, a message with an **Update Setup** button appears. The same
button is at the bottom of the Server page, under **This Setup App**. It downloads it, checks it, asks for your password, installs it, then offers to restart Setup. StormAmp
keeps running. Choose what happens under **When There's A Newer Setup**, then **Save This Choice**:

- **Don't Look:** Setup only looks when you choose **Check For A Newer Setup**.
- **Tell Me:** Setup looks each time you open it, and says so. If it also looks for StormAmp updates once a day, you get a
  notification too. This is how it starts.
- **Install It For Me:** Setup looks once a day, even when it's closed, and installs it by itself. You're asked for your
  password once, when you choose this. If Setup is open at the time, it says so and offers **Restart Setup**.

After the first **Save And Start**, saying yes to the service turns this on as well; the question says so.

It installs the same package the command above would, from StormAmp's GitHub and nowhere else, and only if it's newer and
its SHA-256 matches. Automatic updates run as root (`stormamp-setup-update.timer`), as installing any package does. If
one fails, Setup stays as it was and tries again the next day. From 1.0.4 or before, run the command above once more to get this.

## If something goes wrong

The **Log** page has everything Setup did, and why it stopped. For StormAmp's own messages, choose **Show Server Log**
there.

| What you see | What to do |
|---|---|
| Install does nothing when you double-click the package | Use [the quick way](#installing-it) in a terminal, once |
| "Another program is still installing or updating packages" | Let it finish, or close it, then try again |
| "This release has no Docker compose plugin of its own" | Under **Install From**, choose *Docker's Own Packages* |
| pacman says a file wasn't found | Bring Arch up to date (`sudo pacman -Syu`), then try again |
| "The share didn't mount" | Check the server, share name, username and password. The Log says which was refused |
| "Already has files in it, and mounting the share there would hide them" | Choose an empty or new folder under **Mount It At** |
| StormAmp says "Bad host" | Put the name you opened it by in **Settings > Machine Names**, then **Save And Start** |
| StormAmp can't change or delete files | The account it runs as (yours) needs to be able to write to that folder |
| StormAmp can't reach Plex | See [Plex on the same machine](../docker/README.md#plex-on-the-same-machine), or [on another](../docker/README.md#plex-on-a-different-kind-of-computer) |

Still stuck? [Report it on GitHub](https://github.com/Link1565v2/StormAmp-Public/issues) with what the Log says, leaving out
anything private.

## The command line

    stormamp-server-setup setup            asks for everything, then saves and starts
    stormamp-server-setup status           is Docker running, is StormAmp running
    stormamp-server-setup start | stop | restart | update
    stormamp-server-setup check-updates    look for a newer StormAmp now
    stormamp-server-setup updates off | tell | auto   (--at 4 for the hour to look)
    stormamp-server-setup service on | off
    stormamp-server-setup update-setup     update Setup itself
    stormamp-server-setup setup-updates off | tell | auto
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
- **Service and updates:** `stormamp-server.service`, `stormamp-server-updates.service` and
  `stormamp-server-updates.timer` in `/etc/systemd/system`. What the last look found is in `updates.json` in the install
  folder; `journalctl -u stormamp-server-updates` has the rest.
- **Setup's own updates:** `stormamp-setup-update.service` and `stormamp-setup-update.timer` in `/etc/systemd/system`, when
  they're automatic; `journalctl -u stormamp-setup-update` says what happened.
- **Share passwords:** in `/etc/stormamp/credentials`, readable by root only. Never in the compose file, the
  settings or a log.

Removing the package leaves StormAmp, its data, its service and the mounts as they are, and updates aren't looked for
any more. Before removing it, turn off the service, Setup's automatic updates and the network shares you no longer want and
save, which removes them.

## Permission

What needs root is done by a small helper, `stormamp-setup-helper`, after you give your password (pkexec in the
window, sudo on the command line). In the window your password is remembered for a few minutes, as that
helper is used several times in one save. Many remote and virtual desktops have nothing running that can show the
system's password box: there, Setup's window asks for the password itself, hands it to sudo, and forgets it when
that job is done. It's never saved, shown in the log or put on a command line. **Let Me Use Docker Without A Password** adds you to the `docker`
group, which is as powerful as root: untick it if you'd rather be asked.

## Checks

    cd linux-installer && python3 -m unittest discover -s tests

Debian is the only system it has been used on for real, on a desktop and with SMB shares. On Ubuntu 22.04 and 24.04 and on
Arch, only installing it and parts of Setup were checked, in containers. Updates and the service were checked on Debian 13 and
Arch with a stand-in for StormAmp. Not yet tried: GNOME or KDE, an NFS share, and ARM.
