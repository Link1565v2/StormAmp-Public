# StormAmp Player for Linux

StormAmp's web app in a window of its own, for Linux desktops: the Linux side of the Windows app
(`windows/StormAmpPlayer`). It's built with Electron, which runs the same Chromium engine as the Windows app's WebView2,
so the page behaves the same.

**Not released yet.** This is a work in progress (December 2026). It has been run on a virtual XFCE desktop, but not
yet on GNOME or KDE, not signed in to a real server, and not with a real CD.

## What it does so far

- Opens your StormAmp server. It asks for the address the first time, with Saved Servers and a Home Address, as the
  Windows app does.
- Media keys and the desktop's media controls (MPRIS), through the page's Media Session.
- Tray icon with Show StormAmp, Play / Pause, Next, Previous and Quit. The window's ✕ hides it there, so the music
  carries on (Settings › This App › Close to Tray). GNOME shows tray icons only with an extension, so on GNOME the ✕
  closes the app until you turn Close to Tray on.
- Notifications of finished jobs and new releases, each kind with its own switch.
- Start When I Sign In: an autostart entry that starts it hidden in the tray.
- Full screen: F11, the page's Full Screen button, or a full-screen visualiser or video.
- The Home Address: while it answers (and proves it's your server), everything comes straight from there.
- Updates itself from your StormAmp server. An AppImage replaces itself. A `.deb` or Arch package is installed
  through apt or pacman, and the desktop asks for your password.

- Downloads to a folder of your choosing (Settings › This App › Download Folder), carried on after a break, as the
  Windows app keeps them: an index (`downloads.json`) of the files StormAmp made, and nothing else in that folder is
  ever moved or deleted.
- Music on This PC: the songs and `.m3u`/`.m3u8` playlists in folders you choose, never the whole computer, and
  Playlists on This PC that hold your PC's songs and your library's side by side. Kept on the PC: nothing about them
  goes to your StormAmp server. Tags are read by the app itself (FLAC, MP3, M4A, Ogg, Opus, WAV), with nothing to
  install.
- Show On Discord, beside the Discord desktop app (its socket in `$XDG_RUNTIME_DIR`, the snap's or Flatpak's too), with
  a Discord Application ID of your own.
- Thunderstorm's From My PC pictures: a folder of pictures linked in Your Pictures.
- YouTube Music uploads from this computer, and syncing through it, the same as the Windows app: done by the same code
  (`ytmclient`), in the app's helper program (below). The sign-in is made in Brave, Chrome, Chromium or Edge, and kept in `~/.local/share/stormamp` in a file only
  your user account can read (not encrypted; the desktop keyring is the intended next step).
- Rip CD, the same as the Windows app and by the same code (careful reading, AccurateRip with the drive's read offset,
  FLAC made on the computer, tags and cover, into the library or a folder), in the helper, with a Linux CD reader of its
  own (`linux/helper/LinuxCdReader.cs`: the kernel's CD-ROM calls, so nothing like cdparanoia to install). The drive
  has to be readable by you, which a desktop normally arranges (or the `cdrom` group).

The helper, `stormamp-helper` (`linux/helper`), is the app's .NET half: code the Windows app already has, run
unchanged, one process for YouTube Music and one for Rip CD (started the first time Rip CD is opened), talked to over
stdin/stdout.

## Installing it

Open StormAmp in a browser on the Linux computer, signed in: it offers **Get the Linux App** once a month, and
**Settings › Devices › Linux App** has it any time (not on phones, TVs or Chromebooks, and not inside the apps). It shows
the AppImage, the .deb and the Arch package, for x64 or arm64 (the browser's guess ticked). The kind ticked first is the
one picked last time in that browser, or the one that suits the distro when the browser names it (some Firefox builds
say Ubuntu, Mint, Debian, Arch or Manjaro), or else the AppImage. How to install the one ticked shows under it, each command with a
**Copy** button, and again once the download starts:

- **AppImage** (any Linux): `chmod +x ~/Downloads/StormAmpPlayer-<version>-x64.AppImage` (or Properties ›
  Permissions › Allow executing file as program), then open it. Move it somewhere of your own first, like
  `~/Applications`, if you like: it updates itself where it is. Ubuntu and Mint may need FUSE 2 once:
  `sudo apt install libfuse2t64` (older ones: `libfuse2`).
- **.deb** (Debian, Ubuntu, Mint, Pop!_OS): open it from Downloads in the software installer, or
  `sudo apt install ~/Downloads/StormAmpPlayer-<version>-x64.deb`.
- **Arch package** (Arch, Manjaro, EndeavourOS): `sudo pacman -U ~/Downloads/StormAmpPlayer-<version>-x64.pkg.tar.xz`.

The .deb and Arch package install to `/opt/StormAmp Player` and put **StormAmp** in the apps menu. (1.0.1's and
1.0.2's packages made that folder readable by root only, so the app wouldn't start for anyone else, and couldn't update
itself. Installing 1.0.3 or later by hand puts it right; so does `sudo chmod -R go+rX "/opt/StormAmp Player"`.)

## Building it

Needs Node 20 or newer. In `linux/StormAmpPlayer`:

    npm install --save-dev --save-exact electron electron-builder
    npm run helper                 # stormamp-helper, for x64 and arm64, in helper/ (needs the .NET 8 SDK)
    npm start                      # runs it from the source
    npm run dist                   # AppImage, .deb and Arch package, in dist/

`npm run helper` can be run on Windows or Linux; the helper is self-contained, so nobody needs .NET to run the app. It
adds about 14 MB to each package. Without it the app works and simply doesn't offer YouTube Music uploads or Rip CD.
`npm run dist` wants Node 22 (electron-builder's own requirement), and the Arch package needs `bsdtar`. Without
either on the computer, a throwaway container does it (in `linux/StormAmpPlayer`, after `npm run helper`):

    docker run --rm -v "$PWD":/src -w /src node:22 bash -c "apt-get update -qq && apt-get install -y -qq libarchive-tools \
      && npm install && npx electron-builder --linux AppImage deb pacman --x64 --arm64 && chown -R $(id -u):$(id -g) dist node_modules package-lock.json"

Build it in a folder on a Linux filesystem (on a Linux server, say: copy `linux/StormAmpPlayer` without `dist` and
`node_modules` to `/tmp`, and `chmod 755 helper/*/stormamp-helper` after a copy from Windows), not in a Windows or
network folder: there the folders' modes come out wrong. `build/afterpack.js` makes the unpacked app's modes ordinary
before packaging, and stops the build if anything is still not readable by everyone; `build/after-install.tpl`
(electron-builder's own, plus a `chmod`) and `build/after-upgrade-pacman.sh` (the Arch package's `post_upgrade`, which
electron-builder doesn't give it) put right a folder an older package left root-only, since dpkg and pacman keep a
folder's old permissions on an upgrade. Check a build with `dpkg-deb -c` / `bsdtar -tvf`: `opt/StormAmp Player/`
should be `drwxr-xr-x`.

That makes six packages (about 100-135 MB each). electron-builder names the processor each kind's own way (`x86_64`
AppImage, `amd64` .deb, `aarch64` Arch package); `publish.py` sorts that out. The app tells how it was installed from the
AppImage it runs from, or from dpkg's or pacman's own list of the package's files.

## Publishing it

    python -I linux/publish.py --new-key   # once: the signing key, in private/release-signing (prints its public half)
    python -I linux/publish.py             # dist/'s packages to linuxapp/, with StormAmpPlayer-linux.json

The server offers what's in `linuxapp/` (app.py `linux_release`): `/api/app/linux` says the version and each package's
size, SHA-256 and signature, and `/api/app/linux/<kind>-<arch>` (`appimage-x64`, `deb-arm64`, `pacman-x64`...) is the
package, for the same people the Android and Windows apps are for. A Linux computer's browser is offered the app once a
month (Get the Linux App, or Settings › Devices › Linux App), with all three kinds for x64 or arm64 to choose (see
Installing it). The app
updates from its own kind and processor's package, and only takes one signed with the key whose public half is in
`src/updater.js`; the signed line names the package (`StormAmpPlayerLinux|deb-x64|<version>|<size>|<sha256>`), so a
package can't stand in for another. The AppImage swaps itself; a .deb or Arch package is installed with pkexec, which
asks for the password. `installer/publish-release.ps1` attaches whatever is in `linuxapp/` to the GitHub release.

## Checks

    node tests/check_player.js

These run in plain Node, with no Electron. They cover settings and Saved Servers, the address checks, update
signatures, `/__pc/` file answers, the home address's proof, resumed downloads, the download folder (retries, Cancel,
other people's files left alone, a folder change and one cut short), tags, Music on This PC and its playlists, PC
playlists, Show On Discord (against a stand-in Discord socket: Linux only), the cover lookup, Thunderstorm's picture
folder, YouTube Music uploads and Rip CD (against stand-in helpers; then, on Linux with `npm run helper` done, the real
helper: YouTube Music against a stand-in StormAmp, with no Google account and no sign-in kept, and Rip CD looking for
drives and refusing one that isn't there). `ytmclient`'s own checks run on Linux too
(`dotnet run --project ytmclient/selftest`). The songs in `tests/fixtures` are two-second tones made with ffmpeg.

## Testing a copy without touching your own

- `STORMAMP_PLAYER_DATA=<folder>`: settings, sign-in and logs go there. It also writes `toasts.log`, `opened.log`
  (what it would have opened in the browser, with `STORMAMP_PLAYER_NO_BROWSER=1`) and `trace.log`.
- `STORMAMP_PLAYER_DEBUG_PORT=<port>`: Chrome DevTools Protocol, to drive the page.
- `STORMAMP_PLAYER_MUTED=1`: no sound (MPRIS doesn't show a muted page).
- `STORMAMP_DISCORD_DIR=<folder>`: where to look for Discord's socket instead.
- `STORMAMP_HELPER=<file>`: the helper to start instead.
