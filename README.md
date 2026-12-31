<p align="center">
<picture>
<source media="(prefers-color-scheme: dark)" srcset="branding/stormamp-logo.png">
<img src="branding/stormamp-logo-dark.png" alt="StormAmp" width="360">
</picture>
</p>

# StormAmp (Plex player and playlist editor)

**A music player and playlist editor for your own Plex server**: an alternative to Plexamp that you host yourself,
on a Windows PC, for you and the people you share your music with.

- **Plays everywhere:** in a browser, on Android phones (with Android Auto and a watch app), on Samsung and Android
  TVs, and in a Windows app. Downloads for offline listening, an equaliser, lyrics, Made for You mixes and radio,
  Chromecast, and one device playing to another.
- **Edits playlists properly:** a full editor with undo, duplicate finding, importing lists matched song by song,
  editing song details, and a backup of every playlist each night.
- **Brings your other services in:** Tidal, YouTube Music and Spotify playlists kept in step with Plex, both ways,
  and audiobooks from Audiobookshelf.
- **For a household:** each person signs in with their own Plex account and has their own playlists, with shared
  playlists, listening parties, and Home Assistant control.

![Now Playing: the Flow visualiser over the album cover, with Up Next beside it](docs/screenshots/now-playing.png)

**Download:** [StormAmp Server for Windows](https://github.com/Link1565v2/StormAmp-Public/releases/latest) (Windows 10 or 11,
64-bit). Everything it needs is inside: no Python or anything else to install. Once it's running, your StormAmp
hands out the Android and Windows apps to the people who use it.

**Source:** it's all here. Download it with **Code › Download ZIP**, or
`git clone https://github.com/Link1565v2/StormAmp-Public.git`; to change it, fork it. Running it from source needs Python 3.13
(see **Start**, below). StormAmp is free software under the [AGPL-3.0](LICENSE): if you run a changed StormAmp for
other people, offer them its source too.

The rest of this page is the full guide, which StormAmp also shows in **Settings › Guide**.

**What's new:** see [What's New](CHANGELOG.md), the newest changes first.

Local web app for playing your Plex music library and editing Plex music playlists. Its tabs
are **Playlists**, **Library**, **Books** and (for the owner) **Services**.
**Library** opens the music library (beside the playlist list on a computer, as its own
screen on a phone); **Playlists** shows your playlists: on a computer across the whole window
(picking one, **Library** or the StormAmp logo brings back the list beside the page), on a phone
the list.

**Edit Mode** turns the playlists and their pages into the editor, and off again. Its switch is
the playlist lines with a pencil on them, beside the **Filter playlists** box (a playlist's own
page has an **Edit Mode** button); it lights up amber while it's on, and **+ New** and **Import…** appear beside it. The
music keeps playing when you switch, and the playlist you have open stays open — the same one, now
in the editor (or back on its playing page). It was a tab of its own, **Editor**, until 18 Nov 2026.

The library's pages, Books and the playlists (on a phone, or across a computer's window) have a
**View** button, as Windows Explorer's: **List**, **Tiles** (the usual), **Grid** or **Large Grid**
(cards with bigger pictures). Each kind of page keeps its own choice, on each device, so a phone and
a computer can differ. Songs stay as lists whichever it is.

**Start:** double-click `StormAmp.exe`. It runs the app with no window and puts an icon in
the system tray (by the clock; it may be under the ^ arrow). The first time, it also sets
itself to start with Windows. Then open http://127.0.0.1:8765 on this PC, `http://192.168.1.10:8765`
from another device at home, or https://music.example.com from anywhere. The installer
(see Installing on Windows) brings Python and everything it needs; a copy run from git needs Python 3.13 and
`pip install -r requirements.txt` (NumPy, cryptography, ytmusicapi, requests). The first start reads the whole music
library (~25 s) and caches it in `cache/library.json`. After that it keeps up by itself: it
listens to Plex's live feed of scans and changes, and once Plex has added, removed or edited
music (not plays or ratings) it reads the library again in the background, usually within
half a minute of Plex's scan finishing. It also checks every 15 minutes and on starting, in
case it missed something. **Refresh Library** reads it again now.

- Tray icon: double-click opens the app. Right-click for **Open StormAmp**, **Restart server**
  (after updating the app or changing its settings), **Show log** (`logs\server.log`, where
  the app writes what a console would show), **Start with Windows** (tick on/off) and **Quit**.
- In Task Manager it's **StormAmp**, with the server (`pythonw`) under it. Ending
  StormAmp.exe, by Quit or End task, always stops the server too.
- **Settings › Restart…** (the owner, from any device, at home or away) restarts the server
  too. It says first if that would cut something short: reading the library, a Tidal or
  YouTube Music sync, an upload, a music video being moved. Run by StormAmp.exe, the server
  just stops and the tray app starts it again. Run any other way (run.bat, a console), it lets
  go of the port and starts a new copy of itself with the same arguments. The page waits until
  `/api/status` shows a new start time, then reloads, so it has the server's new pages too.
- If the server stops by itself it's started again after 5 s. If it stops straight away three
  times (e.g. something else is using port 8765) the icon says so with the reason; fix it,
  then **Restart server**. If Plex isn't up yet after sign-in, the app waits for it.
- Only one copy runs at a time. `run.bat` starts the app in a console window instead, for
  troubleshooting (Quit StormAmp.exe first, as both use port 8765).
- StormAmp.exe is built from `tools\tray\StormAmp.cs` by `tools\build_tray.bat` (uses the
  C# compiler that comes with Windows). Rebuild only after changing that file. Moving the
  app folder: untick and re-tick **Start with Windows** so it points at the new place.
- This PC only, no network and no sign-in: `python app.py --local` (Quit StormAmp.exe first).
  Also the way back in if Sign in with Plex ever stops working for you.

## Plex server

- With Plex Media Server on this PC there's nothing to set up: the app uses it.
- **The simplest setup is StormAmp on the same PC as Plex, as the same Windows user**, where
  the folders Plex reports (the music folders, the *Global music videos path*, the Plex
  database) are the folders StormAmp sees. A different Windows user may not have the same
  mapped drives (`L:`, `M:`): either point Plex at network paths (`\\server\share\...`)
  rather than drive letters, or say where the folders are in **Settings > Folders**.
- **Plex elsewhere works too.** On another machine or in Docker its paths are its own
  (`/data/music`), so **Settings > Folders > Where Plex's Files Are** takes pairs -
  `/data/music` to `M:\Music` - and lets any folder be pointed somewhere by hand.
  Playing never depends on it: a file StormAmp can't open is passed through from Plex, and
  what only reads one (the visualiser's sound, the Apple Lossless copy for iPhones, a year
  video's songs, lining a video up with its song) borrows a copy from Plex, kept in
  `cache\plexfiles` up to 2 GB, the longest unused out first (`plexfile.py`, 24 Dec 2026).
  Only what changes files needs the folder itself: making Atmos songs stereo, moving
  Tidarr's music videos, downloads into the library and deleting songs. And the Plex database (hidden repeat entries) is read only where Plex is on this PC.
- Plex on another machine (a NAS, another PC), or no Plex here: open the app and choose
  **Set up: choose your Plex server**. Sign in with the Plex account that owns the server,
  then pick it from the list or type its address (`192.168.1.20`, `192.168.1.20:32400`,
  or a full `http://` / `https://` address), like Tautulli. The first setup only works from
  the home network.
  StormAmp on Windows with Plex on Linux, or the other way round: see
  [Plex on a different kind of computer](docker/README.md#plex-on-a-different-kind-of-computer).
- To change it later: **Settings > Plex > Plex Server > Change…** Only the owner
  of the server in use can change it (the setup sign-in must be that Plex account).
  The login page offers it too while the server can't be reached.
- **Several music libraries:** StormAmp uses all of them, shown as one. **Settings > Plex > Music Libraries** (the
  owner's) unticks any you don't want: its songs leave the Library, search and Made for You, and
  downloads and Dolby Atmos leave its folders alone. Nothing in Plex changes, and it takes effect straight away. One made
  in Plex later is used until you untick it. Playlists keep an unticked library's songs: they still play, and Back to
  Plex, Both Ways and Find Missing Songs still know them, though a song that's also in a ticked library is taken from
  there. Everyone you share with needs every ticked library shared with them in Plex; ticking one that would sign
  somebody out says who first (`musicOff` in `settings.json`, 24 Dec 2026).
- **An artist in several music libraries is one artist**, with the albums, Top Tracks and music videos of each. They're
  matched by name; two acts Plex itself knows to be different stay apart, and so do two of one name inside one
  library. An album in both is still listed twice. Edit Info changes the first library's artist; a new name goes to
  all of them, so they stay one (`browse.merge_artists`).
- The app prefers Plex's encrypted address (`*.plex.direct`); if your router blocks
  those names it uses plain http on the home network, which sends the server's token
  unencrypted across your home network.
- The chosen server and its access token are kept in `settings.json`, the token
  encrypted with Windows DPAPI. Choosing a **different** server signs everyone out (they
  sign in again with Plex), reads its library afresh, and starts each device with an empty
  queue. It also starts Back to Plex, Both Ways, Tidal Backup and shared playlists afresh: each
  file's old links are kept beside it as `<file>.server-<id>-<time>` and then let go, so nothing
  is matched to a playlist number on the other server (2026-11-20). A library read still going
  for the old server is thrown away (the library has a generation, moved on with the change) and the new
  server's read, however the old read ends; a sync still running stops and keeps nothing; each cleared file's
  `.prev` copy is removed, so the old links can't come back by themselves. The same server at a new address changes
  nothing else.
- Back to the Plex server on this PC: `python app.py --forget-server`, then **Restart server**.
- With Plex elsewhere, hidden repeat entries can't be found (that reads the Plex database
  file, only possible on the same PC).

## The data folder

StormAmp keeps its data apart from the program, so an update can replace the program and leave the data
alone: `settings.json` and the other `.json` files (people, sign-ins, shares, Tidal, follows...), `cache\`,
`logs\server.log`, `backups\`, `readalong\` and `private\` (the push and app-link files). The program
folder holds only the code, `static\`, and the published apps (`apk\`, `pcapp\`).

`plays-seen.json` is the ids of the plays already counted (each play has one from the first time it's sent, so
one sent again - a lost answer, another tab, after a restart - is counted once; 60 days, 20,000 at most).
`shares.json` says which Plex server its shares are for (`_server`): on any other they aren't used.

Each `.json` file is written whole to a new file, flushed to disk, and then put in place in one step, with
the copy before kept as `<file>.prev` (`jsonstore.py`, 2026-11-20). One that won't read (a power cut, a
disk fault) is renamed `<file>.damaged-<time>` and the `.prev` copy used, said in the log. Once a day, before
the nightly jobs, every `.json` file in the data folder is zipped into `backups\state\state-<date>.zip`, the
last 7 kept: to put one back, stop StormAmp and copy the file out of the zip.

Which folder: `--data <folder>`, else the `STORMAMP_DATA` environment variable, else the one line in
`data-folder.txt` beside `app.py` (the installer writes it, and always asks where), else the program
folder itself if `settings.json` is there (as it was before 2026-11-13), else `%LOCALAPPDATA%\StormAmp`.
The tray app (`StormAmp.exe`) reads `data-folder.txt` too, for Show Log, and `StormAmp.exe --quit` stops a running
StormAmp (the installer uses it; it ends with 0 once nothing is running). To move the data, use
[Move StormAmp](#moving-stormamp) (from before it was kept apart from the program: stop StormAmp, move `settings.json` and
the rest of the data out by hand, write the new folder's path in `data-folder.txt`, start it again).

## Moving StormAmp

**Settings › Server › Move StormAmp** (the owner's, since 30 December 2026) moves StormAmp to another folder on the same
computer, or to a new computer. Your music isn't part of StormAmp's data and never moves.

**The data folder, on the same computer.** Tap **Move…**, type the new folder and **Check This Folder**: it says how much
there is and how much room. **Move The Data** copies it while StormAmp keeps working, then StormAmp restarts, copies what
changed since, checks every file and starts from the new folder. It works from a phone, and needs no admin. If it's cut
off, there isn't room, or StormAmp doesn't start from the new folder, it goes back to the old one by itself and the page
says why. The old folder is left as it was: **Remove…** deletes it once you're happy (only what StormAmp put there; anything
else in it is left and named), and **Move Back…** takes everything back with what's changed since. In Docker, or when
`--data` or `STORMAMP_DATA` says where the data is, the folder is changed there instead, and the page says so.

**Both at once, with the installer (Windows).** Run StormAmp's installer. It finds the program folder and the data folder
StormAmp uses now, and asks about each: keep it by clicking **Next**, or choose another folder and say **Yes** to moving it.
The program is moved there and then. The data is moved once StormAmp is running, just as **Move The Data** does it, so there's
no long wait in the installer; Settings › Move StormAmp shows how it's going. **No** starts afresh in the new data folder and
leaves the old data alone. A folder that has StormAmp data in it already is only used if you say so, and nothing is moved.

**The program folder, on the same computer (Windows).** Choosing another folder in the installer installs StormAmp there, and brings the Start with Windows entry and the Windows service along (Windows asks for
admin once if there's a service; its account and password stay as they are). The data only moves if you choose that too. The old program
folder is left until you remove it on the Move StormAmp page. If the service couldn't be brought along, **StormAmp Server
Service Mode** in the Start menu offers to. A silent install won't move a StormAmp that runs as a service.

**A new computer.** It works between Windows and Linux or Docker, either way.

1. Beside **New computer**, tap **Move There…**, choose a passphrase of at least 12 characters, and **Make Transfer File…**. The file has the
   settings, people, sign-ins, playlist links, history and backups. **Playback Copies** (songs changed so players can skip in
   them, and year videos) are left out unless you tick them, as StormAmp makes them again. Leave the folder empty to download
   the file afterwards, or give one, such as a USB drive's.
2. StormAmp then goes to sleep on the old computer, so the two never sync the same playlists. Its page says it has moved
   and has the file. **Use This One Again…** wakes it: turn the new one off first.
3. Install StormAmp on the new computer. On its first page, before choosing a Plex server, tap **Bring StormAmp From Another
   Computer…**, choose the file and type the passphrase. From another device, copy the file into the new StormAmp's data folder
   first: a file can only be sent from the computer itself.
4. It restarts with everything in place, and opens a list for the owner: each saved folder that isn't on this computer, and
   each sign-in, tried, with a button to put right the ones that don't work.

What to expect: everyone stays signed in to StormAmp in a browser that reaches it at the same address; at a new address,
people sign in again and the apps need the new address (or give the new computer the old one's). A public web address needs
its proxy pointed at the new computer. Pay Back on Tidal's window and Android TVs have to be signed in or allowed again,
and YouTube Music may ask for its sign-in again. If Plex was on the old computer, StormAmp keeps using it there over the
network; if you've moved Plex too, StormAmp uses the one beside it, or choose it again under Settings › Plex Server.

The file is locked with the passphrase (scrypt and AES-256-GCM, in numbered pieces, so a changed, cut or reordered file is
refused before anything is put in place). Sign-ins are unlocked only inside it, and locked again for the new computer as they
arrive. Nobody can open it without the passphrase, and nor can you: if it's forgotten, make another. Delete the file when
you've moved. (`moving.py`, `transfer.py`, `static/movepage.js`, `static/asleep.js`; `tests/check_moving.py`,
`tests/check_transfer.py`, `tests/check_move_server.py`.)

## Installing on Windows

`installer\build.ps1` builds `installer\dist\StormAmpServerSetup.exe` (about 80 MB), which has everything the server
needs inside: Python 3.13 with the packages in `requirements.txt` (pinned, with their hashes), FFmpeg and ffprobe
(Gyan's essentials build, GPL: its licence, and where its source is, are in `ffmpeg\`), the tray app, and the Android and Windows apps as
published. It takes the server's files as committed in git, never your data, and runs the tests with the bundled
Python before building. Downloads are checked against the SHA-256 their publishers list.

The installer is for one Windows user, with no admin, unless the program's folder is one the user can't write in, such as
Program Files: then Windows asks for admin once, and the user is allowed to change that one folder, so updates don't ask
again (`installer\adminfolder.iss`; a silent install refuses such a folder instead). It always asks for two folders, on every install and upgrade: the program's and the data's (it writes
`data-folder.txt`; another program folder than the one it's in now [moves it](#moving-stormamp)). The data folder can't be inside the program folder, and uninstalling leaves it. A silent
install needs `/DATA="D:\StormAmp Data"` unless it can find the data folder already in use; with `/MOVEDATA=1` the data in use is moved to it,
and without, `/DATA=` is simply the folder to use. Start with Windows is a
choice on the tasks page.

The data folder it offers is the one this PC's StormAmp already uses, so a fresh install into a new program folder
keeps the settings, people and caches that are here: this install's `data-folder.txt`, else the installed copy's
(`InstallLocation` under its key in `…\CurrentVersion\Uninstall`), else an old `%LOCALAPPDATA%` one. Only when
there's none of that does it suggest a folder, `%LOCALAPPDATA%\StormAmp Data`. A folder holding `app.py` or a git
checkout, with no `settings.json` of its own, is refused: that's a program folder, and StormAmp would start afresh
and write its settings, caches and logs in among the program's files. (An older copy whose data does sit beside
`app.py`, as it did before 13 November 2026, is still accepted.)

If StormAmp is running when Setup starts, Setup offers to close it and carry on — `StormAmp.exe --quit`, which asks
the running one to stop through a named event and waits for it to go; its server stops with it. That works whatever
folder the running copy is in, which Inno's own close-applications step can't do (it only reaches programs running
from the folder being installed into). Say no and Setup falls back to asking you to close it from the tray. A
silent install closes it without asking, since there's nobody to ask.

**A silent install (`/SILENT`, which is how the server's own updater installs) never puts anything on screen**: a
message box nobody is there to click would leave the server down until someone found it. Everything it might have
to refuse — no data folder to use, one that isn't a full path, one inside the program folder, a program folder, a
folder this Windows user can't write in — is settled in `InitializeSetup` before any of that, and it writes the
reason to the log (`/LOG="…"`) and ends with 1. The wizard's own messages are for a person, who is there to read
them. (Until 18 November 2026 a silent install could show the data folder's messages.)
With `python\` and `ffmpeg\` beside it, the tray app and the server use those before anything installed on the PC.

Once installed it's an app on the PC like the player is: a **StormAmp Server** entry in the Start menu (and on the
desktop, if that's asked for) and in **Apps & Features** - the name, StormAmp as the publisher, the version, the
server's icon and an uninstaller that takes the Start with Windows value away and leaves the data folder. The
shortcuts are `StormAmp.exe` itself: it starts the server and sits in the tray, and starting it again (its Start
menu entry, while it's already running) opens StormAmp in the browser, as the tray icon's **Open StormAmp** does.
An upgrade closes the running tray app first (`AppMutex`) and replaces the program folder's files.

A development copy run from a git checkout (`StormAmp.exe` started by hand, or from
`Software\Microsoft\Windows\CurrentVersion\Run`) is not that: it has no Start menu or Apps & Features entry, and
never updates itself (`updates.py` looks for `.git`). Installing with the installer is what makes it an app; a
checkout and an installed copy can sit side by side, as long as only one of them runs the server (one port, one
data folder).

`tests\check_installer.py` checks what a script can see of all this (the entry's fields, the Start menu entry, the
uninstaller, the data folder left alone, and that a test build can't be mistaken for the real one).
`installer\build.ps1 -TestTray` builds `dist\StormAmpServerSetup-test.exe`, which installs as **StormAmp Server
(test)** with its own app id, mutex and Run value, for trying an install on a PC that's already running StormAmp.

`tools\deploy_local.ps1` puts the committed server files straight onto an installed server on the same PC,
without building an installer (and, since 20 November 2026, the phone, watch and Windows apps the server hands
out, as the builds last published them into `apk\` and `pcapp\`: a new app build is live after it with no
install and no restart; other people's servers get their apps in the installer): it copies exactly what the installer ships (the same file list, from
`git archive`, so the committed bytes go over, and listed from that commit too, so another session's staged files
are never deployed or pruned), only the files that differ, and restarts the server if any `.py`
changed — which under the tray is the same thing *Settings › Restart* does. It keeps two notes in the server's
folder: `deployed-from.txt`, the commit its files were last brought to, and `installed-from.txt`, the commit it
was last *installed* from (the installer carries it: `build.ps1` stamps the commit it archived), which is what
the "an install is due" warning below is measured from, so it keeps saying so until one happens. Each copy is
read back, so one that didn't take is said then, not found later. Files git no longer has are cleared from the
places a published installer wipes (`static\`, `homeassistant\`, the `.py` files beside `app.py`), since a
development build leaves those alone. And it raises an alarm: every file that needed copying should be one that
changed in git since the last deploy, so one that didn't, yet wasn't what that deploy left, means something else
wrote to the server's files — it's put back, and named in a warning. `tools\check_deploy.ps1` tries all of that
against a throwaway folder. It never touches `python\`,
`ffmpeg\`, `StormAmp.exe`, the data folder or `private\`, and it says when a change needs a real build and
install instead (the tray app, the bundled runtimes, or the apps the server hands out). `-DryRun` says what it
would copy; `-NoRestart` leaves the server running. On this PC a `post-commit` hook runs it after every commit,
so the installed server is always the latest commit. The same hook also brings the owner's Linux test server
(Docker) onto that commit in the background: it sends only the files that differ, rebuilds the container and
checks every file again, so the Windows and Linux servers never drift apart.

What the deploy doesn't do is watch between commits: if something else writes those files (on this PC, **Roll
Back** does — it mirrors the whole kept folder back, the server's own files included), they stay that way until
the next commit's deploy puts them back and names them, or until `tools\deploy_local.ps1` is run by hand. Nothing
is lost in the meantime, since the work is in git; the server just runs the older files for a while. There is an
optional timed repair for that, **not set up** (tried on 18 Nov 2026 and taken off again: a pass every few
minutes was a lot of reading and writing for a rare case): `tools\deploy_task.ps1` adds a scheduled task that
runs `deploy_local.ps1 -Repair`, which puts the files back to the commit in `deployed-from.txt` and never a later
one, logs to `logs\deploy-task.log` in the data folder only when it had to act; `-Every` sets the minutes,
`-Status` shows it, `-Remove` takes it away. Neither the deploy nor a repair touches anything while an update or
roll back is being carried out (the updater is running, or `updates\apply.json` is waiting) — the updater checks
the server answers afterwards, and a restart under it could fail the update. A commit's deploy that meets one
leaves a copy of itself waiting, with no window, which deploys as soon as the update is done (whatever the latest
commit is by then, so one waiter covers every commit made meanwhile) and writes how it went to
`logs\deploy-after-update.log` in the data folder; it gives up after 30 minutes and says so there.

## Linux and Docker

StormAmp's server also runs on Linux, in Docker: see [Linux and Docker](docker/README.md) for
setting it up and what works differently there.

**Before you start:** StormAmp is developed on Windows first, and on Linux it has been tested on Debian only. Ubuntu, Arch
and others may work, but expect some rough edges. If something goes wrong, please
[report it on GitHub](https://github.com/Link1565v2/StormAmp-Public/issues).

[StormAmp Server Setup](linux-installer/README.md) is an app for Debian, Ubuntu and Arch that does it for you:
it installs Docker, asks for your folders, mounts them and starts the server. To install and open it, in a terminal:

    curl -fsSL https://raw.githubusercontent.com/Link1565v2/StormAmp-Public/main/linux-installer/get.sh | sh

To open it again later, choose **StormAmp Server Setup** in the applications menu, or run:

    stormamp-server-setup

## Run as a Windows service

Normally the tray app runs the server, so it runs while you're signed in to Windows. If you'd rather it started with
the PC and kept running when nobody is signed in, turn on **service mode**. It's a choice, and you can go back at any
time.

- **When installing:** Setup asks **Tray App Only** or **Windows Service**. A silent install or an update keeps how it
  runs now.
- **On an existing install, to add or remove the service:** use **StormAmp Server Service Mode** in the Start menu, or
  run Setup again and change the choice. The tray menu's **Run as a Windows Service...** and **Stop Running as a
  Service...** do it too. From a command
  line: `StormAmpService.exe --setup on` or `--setup off`, and `--status` says what's set up now.

What to know:

- **Your own Windows account.** The service has to run as the account that set StormAmp up, because saved sign-ins
  (Plex, Tidal and the rest) are encrypted for that account and Plex's settings are in its registry. Another user
  account can be chosen, but everyone would have to sign in again. Built-in accounts such as LocalSystem are refused.
- **Your password stays with Windows.** Setup opens Windows' Services window, and you type it on the service's
  **Log On** tab. StormAmp never asks for it, sees it or stores it. If you change your Windows password, enter the new
  one on that tab too, or the service won't start.
- **Plex has to be running too.** Plex Media Server normally starts when you sign in and stops when you sign out.
  StormAmp stays up then, but can't play your Plex library until Plex is back. Setup tells you if your PC is like this.
- **Keep Plex Running (optional, off until you turn it on).** Tick it in the tray icon's menu, or run
  `StormAmpService.exe --keep-plex on`. Every 30 seconds it checks, and starts Plex Media Server if it's been missing
  twice in a row. While you're signed in with the tray icon showing, the tray icon does this, so you get the normal Plex
  with its own icon. While nobody is signed in, the service does it, and that copy has no icon. When you sign in, the
  tray icon has the service close its copy (cleanly, or ended after a minute if it won't close), then starts Plex
  normally unless Plex's own start at sign-in already has, so there's never a second copy. Plex is off for up to about
  a minute then. The tray icon gives Plex's own start two minutes first. It leaves Plex alone during Plex's own updates,
  and restarting StormAmp doesn't stop Plex. If you quit Plex yourself it comes back, so untick this first. Keep
  **Show Icon When I Sign In** ticked with it: without the tray icon the service can't tell you've signed in.
- **While Plex is off.** People already signed in keep Books, Tidal and Tidarr, the music services' pages, Settings and
  anything downloaded to their device, and a bar says Plex is off. The library, playlist changes, syncs, parties, API
  keys and new sign-ins wait for Plex. Nobody is signed out, and the app returns to normal by itself when Plex is back.
  StormAmp can't re-check who the server is shared with while Plex is off, so that check resumes when it returns.
- **Locking the folders (recommended).** A service runs whatever is in its program folder, even while you're signed
  out, so Setup offers to limit the program and data folders to your account and administrators.
- **Drives.** The music and data must be on drives Windows attaches by itself. Drive letters mapped to a network share
  belong to a signed-in session, and a service can't see them.
- **The tray icon stays.** While you're signed in it shows the service's state and has Open, Check for Updates,
  Restart, Show Log and the way back to tray-only. It doesn't run the server in this mode, so **Close Icon** leaves the
  server running, and signing out only removes the icon. During an update it closes and comes back by itself.
- **Open StormAmp** (the tray menu, double-clicking the icon, or the Start menu entry while it's running) opens the
  Windows app if it's installed, and otherwise the browser. Untick **Open in Windows App** in the tray menu to always
  use the browser. This works in tray-only mode too.
- **No desktop for the server.** **Show in Explorer** gives the file's path instead. The service's own log is
  `logs\service.log` in the data folder.
- **Restarts, crashes and updates.** Settings › Restart, updates and Roll Back work as usual. If the server stops, the
  service starts it again; a stop or shutdown saves its state first. Only one server can hold the port.
- **Going back or uninstalling.** Run Service Mode again to return to the tray app. Uninstalling removes the service
  first (Windows asks for admin). Neither touches your data folder.
- **Moving the program folder.** Run Setup and choose the new folder: the service comes along ([Moving StormAmp](#moving-stormamp)).

## Server updates

A server installed with the installer updates itself from the project's releases on GitHub (`updates.py`), like
Plex's server: whoever runs StormAmp hosts it, and new versions arrive. Each release carries the phone, watch and
Windows apps of its version, so those update from the server as before.

- **Settings › About** (everyone's): the app's version (Android or Windows; in a browser, the screens are the server's),
  the server's version, and the address it's connected to now (in the apps, the home address or the web one).
- **Settings › Server Updates** (the owner's): Off, Tell Me, **Download and Ask** (the default: fetched and checked,
  installed when the owner says), or Automatic (installed by itself once nothing has played, been transcribed or
  been busy for 15 minutes). Stable or Beta (pre-releases). Skip This Version; Roll Back to the version before.
- **Developer Mode** (in Settings › Server Updates, the owner's, off unless turned on; 20 November 2026) is for
  people changing StormAmp's own code, or running a fork of it. **Turn On…**, then **Tap Again to Turn On**:
  your own work then goes straight onto the server as you commit it (`tools\deploy_local.ps1`, which only writes
  to a server with this on, and says so otherwise), and StormAmp's releases are no longer looked for or
  installed, because an update would replace that work with the release's files. Keeping up with new versions
  is then yours to do. **Turn Off…** goes back to releases, as everyone else has them: the next one installed
  replaces the server's files with its own. A server pointed at builds of its own (`feed.txt`, below) still
  looks there with it on. (No server, in Developer Mode or not, is ever offered a build made before the one
  installed: the build's own time, signed in its list, is compared with the installed build's, kept on its
  `VERSION` file - by more than 26 hours, since the installer restores that file's time as the clock time where
  the build was made, and the PC may be in another time zone. An older test build with a higher number isn't offered, and
  doesn't hide one numbered below it that was built since: the list is gone down until one may be offered.) A server that had files put straight onto it before the switch existed is taken as
  on, so nothing changes for it until it's turned off. Kept as `developer` in `updates\prefs.json` in the data
  folder (`updates.py` `DEV_MODE`).
- **Check for Updates** in the tray menu (right-click StormAmp's icon) asks the server to look now, for whoever
  hosts it (it isn't in the menu while the server is in Developer Mode, below: 20 November 2026). A balloon says what it found: up to date, which version is out, or why it can't look. Updates are still
  managed in the app, as Plex does it — the tray only asks for the look, so **Settings › Server Updates** is where
  a version is fetched, installed, skipped or rolled back. It works through the folder the two of them already
  share: the tray leaves `updates\check-now.json` in the data folder, the server answers in
  `updates\check-result.json` within a couple of seconds (`updates.py` `asked_from_tray`). Nothing signs in and no
  port is opened for it.
- **Only signed releases**: a release's `stormamp-release.json` (version, installer, size, SHA-256, notes, and
  the commit and time it was built) must be signed with the project's Ed25519 key (`PUBLIC_KEY` in `updates.py`),
  and the installer must match it.
- **An update can't take a server's own files back** (18 Nov 2026, after one did, quietly). On the PC StormAmp is
  built on, the server's own files are put straight onto it as they're committed, so they're usually newer than
  the ones an installer carries — it took minutes to build and may wait longer to be installed. Three things stand
  between that and losing them, each on its own enough:
  1. **One writer per file.** A development build's installer (`/DDevKeep=1`, which `dev-release.ps1` and
     `dev-install.ps1` build with) doesn't replace or wipe the server's own files at all: they're the deploy's, and
     it installs one only where there is none. The parts a file copy can't bring — the tray app, Python, FFmpeg,
     the apps handed out, `VERSION` — are the installer's, replaced whole as ever. Nothing is compared, so there's
     no judging which is newer to get wrong, and it doesn't matter which of the two runs first. Such a build says
     `keepsServerFiles` in its signed list. `installer\check_devkeep.ps1` proves it with real installers, into a
     folder of its own: files changed and added after the build are left exactly as they were, and a published-
     style build over the same folder replaces them (so the check can tell the difference).
  2. **An installer that would replace them is held back.** A published release does replace everything, as it
     must, so on a server with files put straight onto it (`deployed-at.txt`, the time of the commit copied) one
     from an older commit isn't offered or fetched, and isn't installed: Settings says why and Install Now is
     off. Both sides are *commit* times from the signed list, not when a build ran. One that doesn't say which
     commit it was built from (builds from before 18 November 2026) is held back the same way, since it can't be
     told apart from an older one (21 November 2026: an 18 November test build was offered in Developer Mode).
     Nobody else's server has that file, so nothing changes for them; Roll Back isn't affected, since going back
     is what it's for.
  3. **The deploy's alarm**, above: whatever replaced a file, it's put back at the next commit and named. That
     includes Roll Back, which puts the earlier folder back whole.
- **Installing is the tray app's**: the server writes `updates\apply.json` in the data folder; `StormAmp.exe` runs a
  copy of itself from `%TEMP%` as the updater and quits. The updater keeps the program folder in `updates\previous`,
  runs the installer silently (the data folder stays as it is), starts the new version and checks it answers as that
  version within two minutes. If it doesn't, it puts the kept copy back and starts that. `updates\update.log` and
  `updates\result.json` say what happened; Settings shows the result. (After a roll back, Windows' list of installed
  apps may still show the newer version number.)
- A git checkout never looks for releases (it changes with its commits), and a copy not installed by the installer,
  or not running from its tray app, doesn't install them.
- Until the project is on GitHub, `FEED` in `updates.py` is a placeholder: set it to
  `https://api.github.com/repos/<owner>/<repository>/releases`.
- **A server can be set to a feed of its own**: one line in `updates\feed.txt` in its data folder (a URL, `#` for a
  comment), or the `STORMAMP_UPDATE_FEED` environment variable, which wins. Settings › Server Updates then says
  where it's looking. It changes *where* releases come from, never *whether* they're trusted: the release list must
  still be signed with the project's key and the installer must still match the size and SHA-256 that list gives.

### The two pathways

Building StormAmp shouldn't mean publishing a release and fetching it back to your own PC, so there are two ways a
new version reaches a server:

- **Release** — `installer\release.ps1 -Version 1.0.1 -Notes "…"`, published on GitHub, for everyone hosting a
  server. Unchanged, and described above.
- **Development** — `installer\dev-release.ps1` builds the next dev version (the `VERSION` file's with a fourth
  number: 1.0.0 → `1.0.0.1`, then `.2`…, so it's newer than the release it came from and older than the next real
  one) as a development build (above: its installer leaves the server's own files alone, so it can wait as long
  as it likes while commits keep landing), signs it with the same key, puts it in `installer\dist\local-feed` with a `releases.json` in the shape
  GitHub serves, and points the installed server on this PC at that folder by writing its `updates\feed.txt`
  (read again while the server runs, so it needs no restart). It then shows in Settings › Server Updates, and is fetched, checked and installed exactly as a published release is
  — so the pathway everyone else gets is the one you tried here. It doesn't commit or tag: that's a real release's
  doing. `-Point:$false` builds it without pointing any server at it; delete `feed.txt` to go back to the project's
  releases.
- **`installer\dev-install.ps1`** is the short way when none of that is wanted: build the installer from what's
  committed and run it silently on this PC, there and then. It starts StormAmp afterwards and waits for the server
  to answer: the installer closes the StormAmp that was running and its *Start StormAmp now* step is
  `skipifsilent`, so a silent install on its own would leave the PC with no tray icon and no server. (An update
  doesn't have that gap — the tray's own updater starts the new version itself.) Use it when a change can't reach the server by a file
  copy (`tools\deploy_local.ps1` says when): the tray app, or the bundled Python or FFmpeg. For the server's own `.py` and `static` files, that copy is quicker and needs no install.

Making a release: publish the apps first (`gradlew publishApk`, `gradlew :wear:publishWearApk`,
`windows\publish.ps1`), commit, then `installer\release.ps1 -Version 1.0.1 -Notes "…"` (add `-Beta` for a
pre-release). It builds the installer from what's committed, as that version, with its tests, signs the release list
with `private\release-signing\stormamp-release-key.pem` (never committed; keep a backup of it; `python -I
installer\protect_release_key.py` puts a passphrase on it, which signing then asks for or takes from
`STORMAMP_RELEASE_KEY_PASSPHRASE`), and only then sets
`VERSION`, commits and tags (a failed build or signing leaves git as it was, so it can just be run again), and prints the
`gh release create` command that publishes the files. `installer\build.ps1 -TestTray -Version 1.0.1` makes test
builds with names of their own, in `dist\StormAmpServerSetup-test.exe`, so they never overwrite the real
installer (`tests\check_updates.py` tests the server's part offline, `tests\check_installer.py` the installer's).

## Settings

![Settings in tabs, here Playback: crossfade, Keep Playing, queue size and more](docs/screenshots/settings.png)

**Settings** (the gear at the top, or on the player) is in tabs, one for each part, everyday ones first:
Playback, Streaming and Downloads, Look, New Releases, Devices (Play On, Set Up a TV, and the Windows, Linux,
watch and Android TV apps), This App, Local Music, Android Auto, Logging, Account and About. Then, after a small
**Server** divider, the owner's: Library (the Plex server, music libraries, information providers, folders,
duplicate, deleted songs and genres), Services (Tidal, YouTube Music, Tidarr, YouTube Music downloads, Pay Back
on Tidal, self-hosted services, the AI helper and push notifications), People (people, playlist backups and
year videos) and Server (the dashboard, server updates, Move StormAmp and restart). Only the parts that apply show: This App,
Local Music and Android Auto in the apps, the server tabs for the owner, Devices and Account once you're signed
in. While you're controlling another player, its own tab (On …) comes first. On a phone the tabs are a strip
that scrolls sideways; on a computer they wrap onto a second line. Each device remembers the tab you had open last (Playback the
first time). Offline, the settings that need StormAmp are greyed out, as before.

**Search Settings** at the top looks through every tab at once: each setting's name, what it says, other words
for it, and the choices in its list (typing `320` finds Streaming quality's MP3 320 kbps). Matches show under
their tab's name, and can be changed right there; tapping a tab's name goes to that tab. It also looks inside
the windows Settings opens (Visualisers, Themes and Notifications): those matches say where they are
("Look › Visualisers", then Thunderstorm, say), and **Go To** opens that window at the setting, lit for a
moment. A match found only among a list's choices says which choice. Clearing the search goes back to the tab.

**Check For Updates** stays at the foot of Settings, whatever tab or search is showing. In the Android and
Windows apps it asks for a new version of the app, as About's App Version row did before (the row still says
what the updater's doing, and Download or Install Now appears beside the button). In a browser it opens Server
Updates for the owner, already looking; for anyone else it checks for newer screens and offers Reload.
(`player.js` `playerSettings`, `setFoot`, `deepIndex`; `tests/check_settings_tabs.py`.)

**The device you're controlling** (2026-12-19): while **Play on…** has another player, Settings starts with a tab named after
it, *On Living Room TV*, with that player's own settings. They change there straight away (not with Save), and the tab
follows what the player says. A TV has its name, volume, music videos, visualiser and Picture Quality; a browser or the
Windows app also has Crossfade, Keep Albums Together, Keep Playing, Loudness Levelling, Streaming Quality and MP3 Only on
Mobile Data (the `set` command in `remote.py`, which takes only those; not with an API key). A phone's app has its name and
volume; a Chromecast has no tab. (`remote.js` `setHtml`, `setWire`; `player.js` `remotePrefs`, `remotePrefsSet`.)

## This guide

**Settings › Guide**, or **Guide** at the top of the Dashboard (the owner's), opens this README as a page of
its own (`static/guide.html`, `guide.js`): the parts listed down the side, the one you're reading lit, and
**Search** at the top (`/` or Ctrl+K), which finds words in any order, lists the parts they're in with a
snippet, and marks them in the page. It reads `README.md` from the server each time (`/api/guide`, anyone
signed in), so it's always this file as it is; the other READMEs it links to (Android, watch, Windows,
TV, Home Assistant) open in it too. Everyone who uses StormAmp can read it, not just the owner — the parts
about setting the server up are there for whoever runs it, and the settings they describe stay the owner's.

## Folders

The owner sets these in **Settings > Folders** (saved in `settings.json`). For Plex's music on another computer or a
NAS, **Find My Music Folder** there does it for you: it finds the computers sharing folders at home, signs in to the
one you choose, finds the folder Plex's songs are in and links it. **Let StormAmp Change Files** is off until you turn
it on; the password is kept encrypted (`netfolder.py`, `netfs.py`, 24 Dec 2026). On Windows, every feature that changes
files then works there. On a Linux server, making Dolby Atmos songs stereo does; moving music videos, downloads, CD rips
and deleting songs still need the folder given to the server itself (`docker/README.md`).

By hand:

- **Editor snapshots**: where a playlist is saved before each change or delete. Empty: the
  data folder's `backups`. Snapshots already saved stay where they were.
- **Plex database**: read (never written) to find hidden repeat entries. Empty: found
  automatically, in Plex's own data folder if that was moved in Plex's settings. Not used
  when Plex runs on another machine.

- **Where Plex's files are**: Plex says where a song's file is in *its* world - the same PC,
  a Docker container (`/data/music`), a NAS (`/volume1/Music`). Where StormAmp sees the same
  files at another path, say so as pairs: **Plex says** `/data/music` **→ here**
  `M:\Music`. Each path Plex reports is checked against the pairs, the longest first, and
  swapped at a folder boundary (`/data/music` never matches `/data/musicvideos`); the rest of
  the path is kept. Nothing matching is left alone, so Plex on the same PC needs no pairs.
  Either side can be a drive, a network path (`\\server\Music` or `//server/Music`) or a
  Unix path, and each keeps the slashes it's written with; matching ignores case, as Windows
  and SMB do. **Each Folder** below the pairs shows what they work out to for every Plex music
  folder and the music videos folder, with a tick if StormAmp can see it - and each can be
  pointed somewhere else by hand, which beats the pairs for that folder.

  It's needed only for the parts that open the file itself: the visualiser's spectrum from the
  server, the Apple Lossless copy for iPhones, moving a music video into place (Tidarr), and
  making an Atmos song stereo. **Playing doesn't need it**: a file StormAmp can't open is
  passed through from Plex instead (`_relay_part`), wherever Plex runs - so pairs that are
  wrong, missing, or a share that's down, cost speed, never the music.

Paths must be full paths (`D:\Music\Backups`, `\\nas\backups`) and must exist; a
snapshots folder is created if needed. The pairs are the exception: their Plex side is Plex's
own world (which may be a container's), so both sides are only checked for being full paths,
not for being there.

The backups Import offers are in the **Playlist Backups** folders (below): the CSV files in
the CSV folder (as "CSV Backups") and the M3U files in the M3U folder ("M3U Backups"),
subfolders included, besides Editor snapshots and uploads. Only these folders' files can be
opened by path. (There was once a Backup folders list here of its own; it's no longer read.)

## Playlist backups

Each night after 4 am (or at start-up, if that was missed), StormAmp saves every music
playlist of the owner's, and of whoever the owner allows (Settings › People › Playlist
Backups), as a CSV and an M3U file, in a folder per
person. The owner sets it up in
**Settings › Playlist Backups**:

- **Back up each night:** on or off.
- **CSV folder** and **M3U folder:** empty means StormAmp's own `playlist-backups` folder
  (`playlist-backups\PlexPlaylistCSVs\<PC name>` and `...\PlexPlaylistM3Us\<PC name>`; the
  environment variable `PPE_BACKUP_ROOT` gives another root).
  Each person's files go in a folder named by their Plex username inside these (the owner's
  too; their shown name if Plex gave no username, as for a managed user).
  Full paths only; a folder is made if need be.
- **Whose:** each person, with how their last backup went, and **Back Up Now** for one, or
  **Back Up Everyone Now**.

The files:

- **Names:** `yy-mm-dd_HHMMss_<playlist>.csv` and `.m3u`, without `\ / ? * : " < > | #`.
- **CSV:** `playlist_order,metadata_id,title,metadata_type,duration_ms,file_path`, with
  commas taken out of titles and paths.
- **M3U:** `#EXTM3U`, then `#EXTINF:-1,<title> - <album artist>` and the file's path.
- **Encoding:** Windows' ANSI code page with CRLF; a character it hasn't becomes its
  nearest (a non-breaking hyphen becomes -) or `?`.

Plex's own playlists (All Music, Recently Added and the like), empty ones, and songs with no
file are left out. Nothing is ever deleted: each night adds dated files. Import offers them
(it looks in these two folders and their subfolders; changing a folder here changes where
Import looks). A person whose Plex access has ended shows
as failed, and the others still run. How each went is kept in `playlistbackups.json`.

### Songs Plex drops from playlists

When a song leaves the Plex library (its file deleted, or replaced by a new one, which Plex gives a new number),
Plex quietly takes it out of every playlist it was in. StormAmp keeps a copy of everyone's playlists (the owner's
and everyone signed in; Plex's own and smart playlists left out) and every 2 hours compares them with Plex's
(`playlistwatch.py`, `playlist-watch.json` in the data folder). A song gone from a playlist that Plex also says
is gone from the library was dropped by Plex; one taken out by hand is still in the library, so it isn't listed. Plex
not answering is never taken as a drop.

Each person sees their own under **Activity › Dropped by Plex** (the page says so once with a message, and the
Activity button counts new ones until the panel's been opened). When the library has the same song again (a
re-download, a FLAC in place of an M4A, found as Import finds songs), the row says *back in your library* and
**Put Back** puts it where it was (after the song that was before it), the same checked write as Apply. Songs the
owner deleted in StormAmp aren't listed for the owner (see Deleting songs); anyone else who had one sees it here. Nothing is
put back without being asked; ✕ or **Clear** takes rows away. The first check, 5 minutes after the server starts
the first time, only makes the copy: songs dropped before it can't be known. Not on the phone's notifications yet.

## Login and network access

- Every device, this PC included, signs in once with **Sign in with Plex**: you with your
  own Plex account (the one that owns the server), others with theirs (see below). There's no
  app password. A sign-in lasts 30 days from the device's last use, so a device you use
  stays signed in (HttpOnly cookie). **Log out**, at the bottom of Settings, ends
  it.
- Plex's page does the sign-in, so passwords and two-step codes go to Plex only. The app
  keeps hashes of session tokens (`sessions.json`); don't share it.
- Each network may start at most 10 sign-ins in 15 minutes (a network: an address, or for IPv6 its /64, since
  one device has as many IPv6 addresses as it likes), with 5 in progress at once. From outside the home
  network at most 60 are started a minute in all; past that a new one waits a minute, while ones from home
  carry on. That keeps the sign-ins in progress below the room there is for them, so nobody's is ever pushed
  out by other people starting theirs (2026-11-21). Signing in needs plex.tv to be
  reachable; devices already signed in keep working without it.
- Requests must name this PC by IP address or by its own name; other host names are refused,
  which blocks DNS-rebinding tricks from websites.
- At home it's plain HTTP, so the session cookie crosses your home network unencrypted. The phone, watch and
  Windows apps send everything over the home address while it answers (2026-11-15), so theirs does too.
  Since 20 November 2026 the home address has to prove it's this server before an app sends it anything: the
  app is given a secret over the web address (https, signed in: `/api/home/secret`), sends the home address a
  number it has just made up, and uses it only if that number comes back signed with the secret
  (`/api/home/proof`, which never answers through the proxy, so nothing elsewhere can pass the question on).
  On someone else's Wi-Fi, a device that happens to be at the same address gets nothing. The app keeps the
  secret, so home still works with the web address down; signing in for the first time needs the web address.
  The secret is given over https, or straight over Tailscale (a plain http web address at a 100.64/10 or
  fd7a:115c:a1e0::/48 address); since 27 November 2026 the apps ask this way whatever the web address is. With a
  plain http web address any other way the secret is refused, and the apps keep to the web address (before,
  the home address only had to answer). An app from before this still takes a bare answer with a plain http
  web address, until it's updated; an updated app with a server from before this uses the web address only.
  The watch app is handed its own sign-in's secret by the phone along with the sign-in (27 November 2026: the
  phone asks for it with the watch's sign-in), since a watch on its own Wi-Fi has no Tailscale to ask over; it's
  kept in the watch app's own settings, cleared by Sign Out, and is no use for signing in.
  They tell the server the page's own address (`X-StormAmp-Origin`); `_page_base` takes it only when it's
  this server's public address, for sign-ins' return addresses.
  That's fine on a trusted home Wi-Fi. Never forward port 8765 itself; outside access goes through HTTPS
  (see Away from home).
- Windows Firewall has to let StormAmp's Python (`python\pythonw.exe` in the program folder, for an installed
  copy) in on Private networks: Windows asks the first time it starts. If a device can't connect, check that
  rule, and that the network is set to Private.

### Other people: Sign in with Plex

Anyone your Plex server shares the music library with can use the app with their own Plex
account. They tap **Sign in with Plex**, sign in on Plex's own page, and come back signed in.
Their password goes to Plex only; the app never sees it. Send them to
https://music.example.com (the sign-in returns to whichever address they started on).

- **Their own:** playlists, play counts, star ratings, Now Playing in your Plex dashboard
  (under their name), and Editor snapshots (`backups\users\<plex-id>`).
- **Owner only:** Play in Plexamp, your backup folders and their files.
  Your plays and ratings aren't shown to them. They can only reach the music library.
- Remove someone's access in Plex and they're signed out of the app within 10 minutes;
  their stored access is deleted too.
- Their server access token is kept in `users.json`, encrypted with Windows DPAPI (only
  this Windows account on this PC can read it). Don't share that file.
- **What else they may do (Settings › People, the owner's):** each person who has signed in,
  with a tick for each of:
  - **Books:** audiobooks and ebooks from Audiobookshelf, signing in with their own account.
    Without it the Books tab isn't there, and the server turns away its books, covers and
    progress. When this tick arrived, everyone already signed in to Audiobookshelf through
    StormAmp kept Books (once; after that it's yours to change).
  - **Read-along text:** make audiobooks' read-along text (see Books). Needs Books.
  - **Audible:** link their own Audible account, so its books download through Libation
    (Books › Audible). Needs Books. Without it the Audible link isn't there, and the server
    turns its pages away.
  - **Tidal** (five ticks, each on its own; your Tidal playlists are never shown to them):
    - **Search:** Tidal's results below the library's when they search, Tidal's artist and
      album pages, and following artists for their new releases.
    - **Play:** play songs from Tidal, through Tidarr's player (your Tidal account).
    - **Download:** download songs, albums and music videos with Tidarr, into your library.
      The server log says who asked.
    - **Download Dolby Atmos** (2026-12-04; off unless ticked, needs Download): also download Tidal's Dolby
      Atmos-only editions. The server looks each song or album up on Tidal first (app.py `_atmos_refused`).
      A release with stereo as well isn't held back: tiddl asks Tidal for its usual stream, which is stereo
      (`atmos_filter = "allow"` only stops it skipping an Atmos answer; it never asks for Atmos). Without the
      tick, Atmos-only editions have no Download button and the server leaves them out (said in the toast;
      refused if nothing else was asked for); if Tidal doesn't answer, they're refused rather than guessed.
      You always may.
    - **Sync Playlists:** copy their own playlists to their own Tidal account, as yours are
      (see Tidal › Everyone's own Tidal). Doesn't need Tidarr.
  - **Playlist backups:** their playlists saved each night as CSV and M3U files, in their own
    folder (see Playlist backups).
  - **Home Apps:** make API keys, so Home Assistant and the like can see and control their own
    players (see Home Assistant and API keys). Taken away, their keys are locked for 30 days, then
    deleted; given back before then, they work again. **Delete Keys** removes them at once.

  The window groups these by what they're for (Books, Tidal, Playlists, Home Apps), with **What Each One
  Does** for the details. One that needs another is greyed until that one's ticked.
  Search, Play and Download need Tidarr connected (Sync Playlists doesn't). (There was once a "Tidal" tick above the
  three, which also showed your Tidal playlists: when it went, those who had it ticked kept
  their Search, Play and Download, and the others got none.) Stays yours: your Tidal
  playlists (the server turns away anyone else's asking), setting up Tidal and Tidarr, the
  Tidal and YouTube Music modes for your own copies (theirs are their own: the ticks above), adding songs to your Tidal playlists,
  the music videos folder's upkeep, and removing read-along text. What they see of your
  playlists and Tidal's results leaves out your plays, ratings and file paths. Kept in
  `settings.json` ("grants").
- Not applied: Plex label restrictions on what a friend may see within the library.
- The queue and position are per device and per person; downloads are per device, so on a
  shared device the next person sees what's already downloaded. A downloaded book's place is each
  person's own: with no connection, someone else opening it starts from their own place, not from where
  whoever downloaded it was up to (2026-11-20; the phone app's own player still keeps one place per book).
  In a browser, when one tab switches who's listening (or signs in as someone else), its other tabs stop
  their music and start again as that person (2026-11-20: the sign-in is the browser's, not the tab's).
- **Settings › Remove All Downloads** deletes everything downloaded on the device in use (songs, playlists,
  albums, books, their covers and ebooks, and anything waiting to download), after asking twice. Music on the
  phone itself and the few songs kept ahead of the queue are left (2026-11-20, `Offline.removeAll`). In a
  web browser, which can't download any more (see Downloads), the row is only there while that browser
  still has downloads from before.
- Downloads belong to the Plex server they were made from (`ppe.dlServer`). If the app is later pointed at
  another Plex server, whose numbers for songs mean other songs, they're set aside: not listed, not played,
  not deleted, and back again if the old server is. Nothing new of Plex's downloads until they're removed
  (asked once when the app's first on the other server: **Remove Them** or **Keep Them Hidden**; after that,
  **Settings › Old Downloads › Remove Old Downloads**). Books and music on the phone stay as they are. The
  phone app's own player and Android Auto, which play a downloaded file by its number whatever the screens
  show, are told which are set aside and leave them alone too (`StormAmpApp.setAside`, `Downloads.kt`; the
  Windows app plays through the page, so it needs nothing more). The watch keeps its own music under its own
  sign-in, and does the same for it (`Store.kt` `aside`): it asks the server which Plex server it uses whenever
  it reaches it, sets what's kept aside while that's another one (songs stream instead), and **Library › On this
  watch** has **Remove Old Music** (a second tap within 5 seconds does it).

### StormLight

StormLight (called Marquee VR until 24 December 2026), a Plex cinema for VR headsets (Meta Quest) and PCs (SteamVR), can show StormAmp on its big screen, with
the visualisers. It has already signed in to Plex, so the first time someone opens StormAmp in it, it asks them in
the headset whether to connect to this StormAmp as their Plex account. If they say yes, it hands StormAmp that Plex
token once (`POST /api/stormlight/signin`, in `app.py` `stormlight_signin`, with the `X-PPE: 1` header and a JSON body of
`{"token", "device", "deviceId"}`): the same checks as **Sign in with Plex** (the server shared with them, with its
music), then a sign-in of its own named for the headset or PC (`device`: *StormLight on Quest* or *StormLight on PC*;
anything else is just *StormLight*), and the token is dropped, never kept. Its sign-in cookie is handed back in the
answer (`cookie`) for StormLight's built-in browser to keep. It's taken only over https, or from the home network
(behind the reverse proxy, only when it passes on a home address), ten tries in 15 minutes from one network and 60 a
minute from outside in all. With `deviceId` (8 to 64 letters, numbers, `-` or `_`, the headset's or PC's own), that
person signing in again on that headset replaces their last sign-in there; without it, each sign-in is kept until it
runs out or is disconnected. StormAmp can't tell StormLight from any other program holding someone's Plex sign-in:
asking in the headset is StormLight's part, and it lets in no one who couldn't sign in with Plex anyway.

The owner sees them under **Services › StormLight** (a page of its own: a tab along the top of Services; `GET`/`POST /api/stormlight`):
each one signed in, whose it is, when it signed in and was last used, with **Disconnect** (asked twice). StormLight
keeps the Plex sign-in and the yes, so Disconnect signs out all that person's StormLights and keeps them out until
**Allow Again** (under **Disconnected**). **Allow Sign-In From StormLight** is off to begin with; turned off, StormLight
can't sign in and everyone signed in from it is signed out (asked twice when any are). Everyone also sees their own
under Settings › Signed-In Devices.

Its old name still works for a copy of the app from before: the addresses `/api/marquee/signin` and `/api/marquee`, and
the `device` names *Marquee VR on Quest* and *Marquee VR on PC*, which show as StormLight's.

**StormLight's own StormAmp screen** (24 December 2026): StormLight can also show StormAmp in a screen of its own
instead of the web page, sending that sign-in cookie (`ppe_session`) with every request, songs and videos too. The
sign-in is an ordinary one for that person, so it reaches what their browser reaches and nothing more: browsing and
searching the music library, playing (with Range), playlists, Made for You, music videos, lyrics, the visualiser's
levels, and Books if the owner has turned Books on for them and they've signed in to Audiobookshelf in StormAmp once,
on any device. Owner-only routes stay closed. Writes need the `X-PPE: 1` header, as from the page.
For its list of videos, `GET /api/videos/all` (`app.py` `all_videos`, signed-in people only; no API key, share link
or party guest) gives every music video at once:
`{ready, missing, total, offset, next, videos: [{artistKey, artist, ratingKey, title, song, variant, live, year,
duration, thumb, container, videoCodec, audioCodec, resolution, width, height}]}`, each as `/api/videos/<artistKey>`
has it, by artist then title, to play at `/api/video/<artistKey>/<ratingKey>` (its picture at `…/thumb?s=120|240|480`).
It's made only from what the server already keeps of each artist's videos (the same artists as the songs' TV icon,
`mv_songs`), so it never asks Plex: `ready` is false until that's been made once (then ask again in a little while),
and `missing` is how many artists haven't been looked at yet. Pages: `offset` and `limit` (1000 to begin with, at
most 2000); `next` is the next page's `offset`, or null on the last. Tested by `tests/check_videos_all.py`.
For the visualisers on its big screen, `/viz.html` (`static/vizpage.js`) is just the visualiser, filling the window: no
player, sound or buttons. It draws with the web page's own code and the person's own settings and themes, and saves
nothing to the server. Once it's ready the player tells it what's on with `window.stormViz.set({rk, title, artist, album,
albumKey, positionMs, durationMs, playing})`, at each change and about once a second, and `window.stormViz.next()` and
`prev()` change visualiser, which that browser remembers (`ppe.vizStyle`). `document.title` is the visualiser's name, or
*Not Signed In* (with no `stormViz`). The levels come from `/api/vizlevels`, which only library songs have: for a Tidal
song or a book the picture moves as in silence. Song Info In Full Screen, your own words and Saved Looks In Turn aren't
shown there. The web page's visualiser menu is there for the player to draw itself: `stormViz.menu(id)` gives one page of
it (`{id, title, parent, rows}`), `pick(id)` picks a row or ticks its box, and `show(id)` shows a shape or scene now
without ticking it. What's picked is kept in that browser only (`ppe.vizPicks`), over the person's own settings, until
the menu's Reset All. Tested by `tests/check_vizpage.py` (Edge or Chrome, with no window).

### Who's listening? (several people on one device)

Like Plex's profiles, several people can stay signed in on one device: a browser, the
Android app, or a TV.

- **Add someone:** Settings > **Switch person…** > **Add someone**. They enter the code
  shown at **plex.tv/link** on their own phone, or use **Or sign in on this device with
  Plex**. (Plex's page may still be signed in as the person before, so the code is the
  safer choice.)
- With more than one person, StormAmp asks **Who's listening?** when it opens, once per
  browser tab or app launch. Under **When StormAmp opens on this device**, choose
  **Open as** someone to skip the question on that device.
- **Switching:** the avatar at the top right (on wider screens), or Settings > **Switch
  person…**. The music stops and the app starts afresh as them. Each person's queue is
  kept for when they come back. In the Android app, Android Auto shows the new person's
  playlists, and their favourite on the play-favourite button.
- **Remove someone…** signs a person out of that device only. **Log out** signs out
  whoever is listening now.
- Each person's sign-in is their own session in an HttpOnly cookie of its own
  (`ppe_prof_…`). Switching copies it into the usual session cookie on the server, so the
  page never sees a session. It lasts 30 days from that person's last use on the device.
  At most 8 people per device.
- **Profile PIN** (Owner PIN 2026-11-20, the owner's only; anyone's own since 27 November 2026,
  Settings › Account › Profile PIN, `/api/my-pin`): off until set, 4 to 12
  digits. Once set, switching to that person on a device where someone else is listening asks for
  it, before the listener's music is stopped (5 wrong tries in 15 minutes from one address, 30 an
  hour in all, counted for each person's PIN apart: the right PIN never counts). They're cleared if the Plex server is changed. Changing it or turning it off (an empty new PIN)
  needs the current one. Only a salted hash is kept (`ownerPin` for the owner, `profilePins` for
  everyone else, in `settings.json`). `/api/owner-pin` still works, for the owner, for a page from
  before. It keeps family out of each other's profiles on a shared TV or tablet; someone with that
  browser's developer tools could still reach the other person's sign-in cookie.
- **A tab left showing someone else** (another tab switched, or signed in as another person)
  sends who it started as with every change (`X-PPE-Uid`); the server refuses the change with
  "This page is signed in as someone else now: reload it" (409), so nothing is done under the
  wrong name before the tab follows.

### Plex Home users (Select User)

An account in a Plex Home can be any of its users, managed users too (the ones with no Plex sign-in of their own),
as in Plex's own apps (26 December 2026).

- **Signing in:** after Plex's sign-in (or the plex.tv/link code on a TV, or Add someone), StormAmp shows **Select
  User** with everyone in the Home. Pick one to listen as them: their own playlists, plays and ratings, as their own
  StormAmp person. Someone with a **Home PIN** is asked for it in StormAmp; it's passed to plex.tv once and never kept.
  A Home user without a Home PIN who has a StormAmp Profile PIN is asked for that instead (but not the account itself,
  picked straight after its own sign-in). An account in no Home signs in as before.
- **Always use this account:** tick it when you pick, and that device picks them by itself at the next sign-in (when
  no PIN's needed) and opens as them (Who's listening's **Open as**). Unticking it at a later pick clears both.
- **Switch User:** in Activity's Quick Settings on a phone or browser, and **Switch User…** on a TV's Who's listening,
  once the device came in by a Plex Home. It's instant: the Home account's plex.tv sign-in is kept for that device,
  encrypted (`homes.json`, DPAPI; its key in the `ppe_home` HttpOnly cookie), as Plex's own apps keep it. Only someone
  signed in on that device through that Home can use it, so a device signed out from Signed-In Devices can't come back
  in this way. It goes with Log Out when nobody else is left signed in on the device, after 30 days unused, if plex.tv
  stops taking it, or when the Plex server is changed. Five wrong Home PINs in 15 minutes from one device are held.
- A Home user the server's music isn't shared with is refused, with the reason under Select User.
- How: `plexauth.home_users` / `switch_home_user` (plex.tv's `/api/home/users` and `.../switch`, as python-plexapi
  uses them), `app.plex_home_pick`, `/api/plex/home`, `/api/plex/home/pick`, `/api/plex/home/face` (a Home user's
  picture, fetched here so the page never gets a plex.tv address). Tested by `tests/check_plexhome.py` with a stand-in
  plex.tv; not yet with a real Plex Home.

### Play on… (control one player from another)

Like Spotify Connect: each person's open StormAmp players (a browser tab, a TV, the Android
app's player) can see and control each other. Only your own: a TV on someone else's profile
isn't in your list.

- **Play on…**: the speaker-and-screen button at the top right (on wider screens), by the
  queue button in the player bar, on Now Playing (in the stars' row), or Settings > **Play on…**. It lists your
  players and what each is playing; **↻** asks again now.
  Choose one and the player bar and Now Playing show and drive it instead (play/pause,
  previous/next, seek, shuffle, repeat, its volume; Now Playing's Up next, a tap there plays
  that song there; lyrics), with **Playing on <name> ▾** under the song: tap it for the
  list. Whatever you then play (a playlist's Play, an album, a song, Play next, Add to
  queue) plays there. To come back, choose this browser (or **This phone**) in the list.
- A TV switched off (or StormAmp put away on it) or a browser tab closed leaves the list at
  once; one that's stopped answering some other way shows dimmed, **Not answering:
  switched off?**. Choose a player that doesn't answer and it says so after a few
  seconds, and the music carries on where it was playing.
- In the Android app, the phone's lock screen, notification, headset buttons and Android
  Auto follow it too while you're controlling another player, even with the app closed
  (its song shows as "Artist · on <name>"); choosing something in the car plays it there.
  A Chromecast is one of them (since 14 November 2026): Google's own Cast notification is
  turned off, so there's one set of controls, not two - and with StormAmp's own media session
  held while casting, Android doesn't leave the app cached and freeze it.
- Switching players: if only one of the two has a queue, that one carries on. If both do,
  the list asks: **Move "…" there** (or **Bring "…" here**) takes the queue you're on over,
  same track, same spot; **Use "…"** (or **Keep "…"**) carries on with the queue already on
  the player you chose. Either way, if something was playing, the one you left pauses and
  the one you chose plays. Choosing this device while you're controlling another always asks,
  even with nothing queued here, and adds **Leave It on …**: you stop controlling the other
  player and it carries on as it is.
- When another of your players is playing, a strip above the player says so: **Control** takes
  you to it, and **Bring Here** beside it plays it here instead. It stays while this one plays
  too (since 10 December 2026); its ✕ puts it away until that player stops or another one plays.
- **Bring Here** (since 16 November 2026) moves what another of your players is playing to
  this one: the same queue, from the same song and spot, and it pauses there. It's on that
  strip, beside **Control** on each of your players in Activity, and beside **Playing on
  <name> ▾** while you're controlling one (in the bar and on Now Playing), so music sent to
  the phone comes back in one tap. On a narrow screen it sits under that line. It works
  for a Chromecast you're casting to as well (casting stops). For a player that's been put
  away since, see **Carry on from another device**.
- **Music videos there** (since 17 December 2026): while you control a browser tab, the Windows app or the TV,
  Now Playing's **film button** is that player's. It shows only while the song there has a music video that player
  can show, lit when its videos are on (**Video On** / **Video Off** in its tip). A tap turns them on or off there,
  just as a press of its own film button would: kept on that player for every song with a video, until turned off
  (from here, there, or with Back on the TV). Turned on, that player opens its Now Playing if it was closed, as
  that's where a video shows. The Android app's own player and a Chromecast don't show videos, so the button
  doesn't show for them (nor for a player that hasn't been reloaded since). Command `video` (true / false).
- **✎** renames a player (e.g. "Living room TV"); the player keeps the name.
- The Android app's player can be controlled while it runs: the app open, or playing, or
  paused in its notification. Once it's swiped away while stopped, it drops off the list.
  A browser tab is listed while it's open (a browser may block a tab from starting sound
  until you've clicked in it once). The TV, while StormAmp is open on it. The TV plays the
  Plex library only, so Tidal songs sent to it are skipped.
- How it works (`remote.py`): each player tells the server what it's playing and holds one
  request open for commands (`/api/remote/…`); none of that is kept on disk (only each
  player's last place, for carrying on: `lastplace.py`). A browser tab holds
  one connection open (browsers allow six per server).

### Chromecast

A Chromecast (or a speaker or TV with Chromecast built in) is one more player in **Play on…**,
controlled from the same bar: play/pause, previous/next, seek, shuffle, repeat and volume. Volume
is the speaker's own (the Cast session's), not a quieter copy of the song. The bar's slider only
has room on a screen wider than 820px, so on a phone it's in **Now Playing** instead (the speaker at the
right of the stars' row) - the same
slider whichever player it is: the one being controlled while you're controlling one, this
player's own otherwise, so a phone someone else is driving shows the volume they're changing.
It moves whichever side the change came from - the slider here, another of your apps, Android
Auto, or the phone's volume keys (the app tells its own screens: `Hub` state `volume`).
In the Android app the phone's own volume keys turn the player you're controlling up and down
(`Away` reports itself to Android as a remote device, `Controlling.kt`), the Chromecast included.

- **In a browser:** Chrome or Edge only, and only on the **https** address (Chrome's Cast
  support needs a secure page). The list has one **Chromecast…** row, which opens Chrome's
  own picker. Other browsers, and the plain http address, don't show it.
- **In the Android app:** each Chromecast on the Wi-Fi is listed by name. While casting, the
  Chromecast is one of the players the phone's media session follows (`Controlling.kt`), like a
  TV or another phone: the notification, the lock screen and the car show the song and drive it
  (Google's own Cast notification is turned off, so there's one, not two). That also keeps the
  app running: without something in the media session, Android leaves it cached while casting
  and a cached app is frozen, which is what left the bar stuck and the controls dead.
- What's sent: the Plex library's songs (Tidal songs are left out, with a note). The
  Chromecast fetches each song itself from the same address the page or app uses, with the
  stream key (no sign-in on the Chromecast; signed with a secret kept DPAPI-protected in
  settings.json as `streamKey`, like the other secrets). A stream key lasts 12 hours at most and names the
  sign-in that asked for it: sign that device out (or choose another Plex server, which signs everyone out)
  and its keys stop working at once (2026-11-20). Formats it can't play are converted to MP3.
- The queue goes over in parts (the songs around the one playing, about 30), topped up as it
  plays **while StormAmp is open** on the phone or in the tab that started it. Closed, the
  Chromecast plays to the end of what it has. A queue of 60 songs or fewer goes over whole,
  so repeat all keeps going on its own too.
- Each song goes over with its album, so the cover shows on the bar and in Now Playing even
  for a song this phone or tab didn't send. Opening StormAmp again while it's still playing
  picks the queue up from the Chromecast itself (the songs it's holding), so Up next and
  **Bring "…" here** work instead of "Its queue isn't known yet". Opening it again also takes the
  Chromecast up as the player being controlled (unless music is playing on the phone or in the
  tab itself), so the bar has its buttons rather than nothing.
- Moving off it (**Bring "…" here**, or choosing another player) stops the casting; the
  queue carries on where you chose, same track, same spot.
- While casting, plays aren't reported to Plex (no Now Playing or play counts from it). It does
  show in **Activity**, though: the phone or tab controlling it tells the server what's playing
  there, under the speaker's name (a player of kind `cast` that only Activity lists - it isn't in
  **Play on…**, where it couldn't be asked for anything; each device offers its own Chromecasts).
- The position comes from the Chromecast itself: the app sends it every second while a screen
  is open, and the whole of what's playing every 10 seconds. Out of touch (the screens closed,
  the phone asleep, the session gone for a moment), the bar stops where it was last heard
  rather than running on and leaving the Chromecast behind, and picks up again when it's
  heard from. Being out of touch doesn't lose the queue: only casting really stopping does.
- How it works: `static/cast.js` (Google's Cast sender in Chrome, the app's `CastLink.kt` in
  the Android app), sending to Google's Default Media Receiver; `remote.js` lists it.

## Sharing

### Sharing playlists

Your own playlists can be shared with others who use StormAmp (`shares.py`, kept in `shares.json`): the
playlist's ⋮ **Share…** (or the share button on its page) lists the people who've signed in, each **Not
shared**, **Can listen**, **Can listen and edit songs** or **Full rights**.

- Plex keeps each person's playlists to their own account, so StormAmp reads and changes a shared playlist
  through its owner's Plex, and only that playlist (`/api/shares`).
- **Can listen:** it's in their list under **Shared with me**, to play.
- **Can listen and edit songs:** also adding and removing songs, from the playlist's page (not in the Editor).
- **Full rights:** also renaming it, its poster and description, and the Editor. Never deleting it:
  only you can do that.
- It stays yours: who it's shared with is only ever your choice. A smart playlist can only be shared to
  listen to. An edit someone else makes is backed up in your snapshots folder first, as yours are.
- **Remove From My Playlists…** (their ⋮, or the bin in the Editor with full rights) takes it out of
  their list; it isn't deleted, and you can share it with them again.
- Shared playlists have a **Shared With Me** section of their own on the Tidal and YouTube Music sync pages.
- **Syncing a shared playlist** (2026-12-20): the people it's shared with, whatever their rights, can only copy
  it out, from Plex to their own Tidal, YouTube Music or Spotify. Only its owner can sync a service into it
  (**To Plex** or **Both Ways**), and the owner keeps every direction, shared or not. With edit rights you can
  still add and remove songs yourself. The server enforces it (`direction.paused`, `direction.refuse_into`), when
  a sync is set up and again at each run, just before it writes to Plex, from the server's own record of who shares what.
  - A sync that already goes into someone else's playlist is **paused**, not deleted or changed: nothing is
    written to either side, its row says why, and its page has **Switch To Plex → Tidal** (with the songs that
    would go on and come off listed first) and **Turn Off**. It carries on by itself if the playlist becomes yours.
  - If a playlist stops being shared with you, your copy on the service stays as it is and isn't synced; if it's
    shared with you again, it carries on. A sync into Plex stays paused either way.
  - If the server can't read its sharing records, syncs into Plex wait rather than guess.

### Parties

A party lets the people you invite add songs to whatever **one of your players is playing**, as Spotify's
Jam does: everyone sees the queue change as it happens, and the music comes out of your player, not theirs.
Playing, pausing and skipping stay with whoever is hosting. It's `party.py` on the server and
`static/party.js` in the app, on top of Play on… (`remote.py`), so it works the same whether the player
hosting is this browser, the phone app's own player or a TV.

- **Starting one:** the **Party** button (by Play on…, and in the player bar). Choose which of your
  players the music comes out of, what it's **playing**, give the party a name, and choose **who can
  join**:
  - **People on this StormAmp** - whoever the owner has let in, signed in with their Plex account.
  - **Anyone with the link** - as well as those, anyone you send `https://music.example.com/party/<CODE>`
    to, with no account at all ("a guest"). They type a name so everyone knows who added what.
  - **Who can add songs** - everyone in the party, or only you for now (a listening party: the others
    see the queue and what's playing, and their own library just plays for them).
  - **Who can play next**, and **Guests can search Tidal** (below).
- **Party Settings** (the host's, on the party screen) changes any of that while it's on: its name, who
  can join, who can add, who can play next, guests' Tidal. Everyone sees the change at once. Closing it
  to guests (Anyone with the link -> People on this StormAmp) asks first, then takes any guests out and
  their link stops working.
- **Taking someone out:** the host's party screen has a ✕ beside each person. They're out at once,
  and their page says so. Someone with an account can't join that party again. A guest's link stops
  working, but a guest has no account to know them by, so they could come back in as someone new:
  closing the party to guests (Party Settings) stops that.
- **Start a Party… from a song, an album or an artist:** every song's ⋮ (the library, Tidal, songs on
  the phone), the player's ⋮ (the bar and Now Playing), an album's ⋮ (its row in the library, and its
  page) and an artist page's Add to Queue… has **Start a Party…**: the party's start screen, with that
  song, album or artist's songs chosen to play. Starting puts it on the chosen player, then the party opens on it. Not there
  while you're in a party (one each: its menus add to that one), nor for a book.
- **Play Now (the host):** a song the host taps has **Play Now** too: it plays straight away, first in
  the party's queue, and the rest carries on after it (one already coming up moves to the front).
- **Into a playlist:** anyone in the party with an account has a **+** beside each song of the library
  in the party's queue, and the one playing, to add it to a playlist of theirs (as the app's own Add
  to Playlist). Not Tidal's songs, which can't go into a Plex playlist.
- **Pictures:** the party's people, and "added by" in its queue, have a small round picture: the
  person's Plex picture for anyone with an account (the server fetches it from plex.tv, so a party
  page, a guest's included, never gets a Plex address), else the first letter of their name.
- **The party bar:** in someone else's party with nothing of your own playing on that device, a
  small bar sits where the player would be, with the party's song, its artist, and the party's name
  and player. It has no controls (the music isn't playing there), and tapping it opens the party.
  Play Here, or playing anything else on that device, puts the usual player back in its place; stop
  that and the party bar comes back while you're still in the party.
- **Guests' Tidal:** the **Guests can search Tidal** box only shows for a host who can search and
  play Tidal themself (the server refuses it from anyone else). Ticked, the party's guests can search
  and add from Tidal for that party only, while it's on, and only while the host still has Tidal.
- **A song once:** a song can't be added to the party while it's playing, still to come, or on its way
  to the player (sent but not picked up yet, held while the player is away, or added in the last 20
  seconds). Adding several, the ones already there are left out and the rest go in. A song that has
  already played can be added again. The host's own adds on the party's player are checked the same way.
- **Opening a party's link** (`/party/<CODE>`):
  - on an Android phone with the app, the link page has **Open in the StormAmp App**, joined as
    yourself (the app has no server's address built in, so links open their page first);
  - in a browser already **signed in** to StormAmp, it goes straight to the **full site** (`/?party=`),
    joined as yourself - not the guest page;
  - otherwise the link page offers **Sign In with Plex** (the full site, as yourself: the party is kept
    through signing in, then joined) or, for a party open to the link, **Join as Guest** with a name.
- **Turning what you've got into a party:** **Playing** on the start screen is how a party is made out
  of something that's already there, instead of having to put it on first.
  - **Whatever's playing** - that player's own queue, as it always was.
  - **This queue** - the queue in this browser or app. If the party is hosting somewhere else (the TV,
    say), the queue is sent there first, the same way Play on… sends one; songs that live on the phone
    itself are left out of a party, as they always are, and it says how many.
  - **One of your playlists** - it's put on that player (built on the server from the playlist's id, so
    it works whichever kind of player is hosting), then the party opens on it. With no name typed, the
    party takes the playlist's name.
  - Two shortcuts for the same thing: **Start Party** in the play queue's header, and **Start a Party…**
    in a playlist's ⋮. Both open the Party screen with that queue or playlist already chosen.
  - A party is **one each**: while you're hosting one, starting another from somewhere else means ending
    that one first (the app says so rather than quietly replacing it).
- **A party's code** (six letters and numbers, like `72E2AM`) can be typed in instead, under **Join by
  Code**. Parties running on this server are listed in the Party panel for everyone signed in.
- **What anyone in a party can do:** add songs to the end of the queue, see the whole queue live with who
  added what, and take back a song they added that hasn't played yet (✕). The host can take out any of
  them. Nobody but the host can pause, skip or re-order.
- **Adding from the app** is the app's own searching and browsing - a search, a playlist, an album, the
  queue's ⋮ - which say **Add to the Party** (and **Play Next in the Party**, where you may) while you're
  in one. That holds for the host as well: while the party plays on another of your players, what you
  queue from the library goes to the party, not to the device in your hand.
- **The party's own search** is behind **Search** on the party screen, beside its other buttons: handy
  for adding a song without leaving the party. The **link page** is nothing but that search, since a
  guest has no library to browse.
- **Play Next in a party:** when you start one you choose **who can play next** - **only me**, or
  **anyone in the party**. Whoever may gets a **Next** button beside **Add** in the party's search,
  and their **Play next** in the app's own menus puts the song in next instead of at the end.
  Everyone else adds to the end, so nobody can push in front of what others queued.
- **Nothing you add goes quietly nowhere.** A song added while the player hosting is asleep, in the
  background or off the network is held for it (`remote.py`: a queue's adds wait fifteen minutes,
  where playing and skipping go stale in thirty seconds, so a phone waking up doesn't suddenly start
  playing). Until that player picks them up the party shows them under **Waiting for <player>**, with
  who added them, and says if the player isn't answering just now. A waiting song can be **taken
  back** (✕) like any other you added: one the party is holding is simply dropped, and one already on
  its way to the player is followed by a "remove", so the player does both in order. Only a song that
  had reached the player before it went quiet has to wait - the party says so rather than pretending. If that player has been quiet long
  enough to drop off your players altogether, the party **holds** the songs and gives them to it the
  moment it's back, rather than refusing them.
- **Tapping a song while you're in a party** (in a playlist, an album, search, Tidal, For You)
  asks where it goes, rather than quietly playing it somewhere:
  - in someone else's party: **Play Here** (on your device, not the party), **Add to the Party**, or
    **Play Next in the Party** (where the host lets you);
  - in your own: **Start a New Queue** (from that song, in its list, on the party's player - the
    party carries on with it), **Add to the Party** or **Play Next in the Party**, and **Play Here**
    as well when you're on a different device from the party's player.
  Play All, Shuffle and the like don't ask, and nor does a song that lives on this phone (it can only
  play here).
- **Moving the party:** when the host moves the music to another of their players - **Bring Here**,
  or Play on…'s move - the party goes with it: what people add, and take back, reaches the player
  it's on now, and everyone sees that one (`/api/party/device`; only a player of theirs that's open,
  not a Chromecast).
- **Getting out of the party screen:** **Close** (or Escape, or a tap outside it; on a phone, swipe
  it down, as Now Playing). The party carries
  on, the Party button stays lit, and what you add from the library goes to the party - the menus say
  so while you're in one ("Add to the Party", "Play Next in the Party").
- **Covers** all come from this server, never from anywhere else (the app is only allowed to load
  images from here). A song from Tidal keeps its cover on Tidal, so the party fetches that one too
  (`/api/party/cover?u=`, and only addresses that really are a music service's) - which a guest can
  reach, where the app's own `/api/tidal/img` is the owner's. One that won't load leaves an empty
  frame, not a broken picture.
- **Songs from Tidal:** someone who's allowed Tidal's search (Settings › People) sees Tidal results in the
  party's search as well, and can add them if the player hosting is allowed to **play** Tidal. A
  guest gets Tidal results only if the host ticks **Guests can search Tidal** (starting it, or in Party
  Settings): for that party only, ending with it, and it's the owner's Tidal searching for them. They
  still only add to the host's player - nothing is played to them. Someone signed in goes by their own
  Tidal permission either way.
- **Save As Playlist** (the host's) keeps the party as a Plex playlist of your own: the songs in the
  queue, in order, each once (the library's songs; a Tidal song isn't in Plex to put in one).
- **End Party** (the host's) stops anyone adding. The music carries on. A party also ends by itself after
  six hours with nothing happening, and when the server restarts - nothing about it is written to disk.
- **Play on… moves the party with it:** send the music to another of your players and the adds follow.
- **A guest is never streamed a note.** Their party sign-in is a cookie of its own (`ppe_party`, 12 hours,
  only its SHA-256 kept) that reaches the party's own endpoints and nothing else: no streaming, no
  playlists, no library browsing, no settings (`PARTY_GUEST` in `app.py`). Album covers come through the
  party, by album key only. The standing rule holds: **a link never plays this server's music to someone
  without an account.** Leaving the party, or the party ending, takes the sign-in with it.

### Share links

**Share…** on a song (its ⋮, or Now Playing's), an album or an artist gives two links:

- **StormAmp:** `https://music.example.com/link/song/<id>` (the public address if there is one, else
  the page's own). It opens that song (its album, the song lit), album or artist in StormAmp, after
  signing in; on an Android phone with the app, its page has an **Open in App** bar. A link's page shows a preview (title and cover) only for things someone has
  shared, so the library can't be browsed through them. Each shows for a year after its link was last
  made (making it again starts the year afresh), at most 20,000 kept (`link-previews.json`).
- **Tidal:** the same song, album or artist on Tidal (for those allowed Tidal's search), from the Tidal
  backup's match, or else a search.

Nobody can play music through a link without signing in: there's no public player.

## Install as an app

StormAmp is an installable web app (its own window, taskbar/Start menu or home-screen
icon). The server (StormAmp.exe, or the installed StormAmp) still has to be running on the StormAmp PC.
On Windows, the StormAmp Player app (see Windows app) does the same, with notifications and updates of its own.

- **Windows:** open http://127.0.0.1:8765 in Edge or Chrome, then the install icon in the
  address bar (or ⋮ > Apps > Install this site as an app).
- **Android:** Chrome only offers a real install for HTTPS addresses, and the network
  address (`http://192.168.1.10:8765`) is plain HTTP. Install it from
  https://music.example.com instead (Chrome > ⋮ > Install app); that works at home
  and away, and can open offline. (On a phone there's also the Android app, which plays the
  music itself: see Android app.)
- **iPhone and iPad:** open https://music.example.com in **Safari**, then the Share button
  (the square with the arrow) > **Add to Home Screen**. It opens in its own window, with no
  Safari bars (`manifest.webmanifest` `display: standalone`), and offline from its downloads.
  It runs behind the status bar in StormAmp's own colour; a copy added before 23 November 2026 needs
  removing and adding again for that.
  It has to be Safari: Chrome and the other browsers on iOS can't add a web app, only a
  bookmark. And it has to be the https address, as on Android. Signing in works from the
  home-screen app; if it ever sticks, open https://music.example.com in Safari itself, sign in
  there, and go back to the app. Apple's browsers can't seek in
  FLAC, so the server sends those songs as Apple Lossless instead (see **FLAC on an iPhone or
  iPad** under Player).

Icons are drawn by `python tools\make_icons.py` from `tools\logo-amp.svg`, StormAmp's logo since 27 December 2026:
the SB mark of `tools\logo-mark.svg` (bolt in Plex orange, traced from `tools\source-logo.png`) as the speaker of a
radio, with three tuning slots beside it (at 48 px and under the icons are only the speaker: the dark circle and S on a white square, amber for the server). It draws the web app's icons, the header logo, the logos in `branding` (their STORMAMP lettering is kept in
`tools\lettering-logo.png` and `tools\lettering-wordmark.png`), the Android and watch launcher icons, the Samsung TV icon, and the Windows app's and tray's icons, and the server's icon
(`tools\tray\server.ico`: the same radio on an amber square). After running it, rebuild StormAmp.exe (`tools\build_tray.bat`, with
StormAmp quit) and the apps. The Android TV banner and the Tizen 5.0 TV's icon aren't drawn by it (their painted
backgrounds were kept when the logo changed). The pictures of the plain S logo used before 27 December 2026 are kept in
`branding\plain-s`. Discord's developer portal pictures (app icon, Rich Presence art, cover, banner) are in
`branding\discord`.

## Away from home

https://music.example.com reaches the app from anywhere, with no VPN:

phone → Cloudflare (proxied DNS record, HTTPS) → nginx on a home server (192.168.1.20, site
`/etc/nginx/sites-available/music.example.com`, a certificate for the domain) → this PC at `192.168.1.10:8765`.

- The app accepts that name only for requests from that server, and only trusts its
  `X-Real-IP` (the visitor's address, for the lockout) and `X-Forwarded-Proto`. The login
  cookie is HTTPS-only there. Saved in `settings.json` by
  `python app.py --public music.example.com --proxy 192.168.1.20`
  (`--public off` turns it off). Restart the app after changing it.
- If this PC's address changes from 192.168.1.10, update `proxy_pass` in the nginx site.
- ⇱ Plex can't start Plexamp from outside (it falls back to Plex Web); everything else works.
- Remotely, the player streams from this PC over your home upload connection.

## Home Assistant and API keys

**Settings › Account › API Keys** (for each person with the **Home Apps** tick, see People) makes keys for Home
Assistant and other home apps: each person's own, up to 10, named, shown once (only a hash is kept,
`apikeys.json`). Each is one of:

- **Sees What's Playing Only** (read): that person's players and what's on them, and album covers.
- **Sees and Controls Playback** (control): also play, pause, next, seek, volume and the like.
- **Controls and Chooses Music** (play): also their playlists, a library search, and playing a playlist or a
  song by name ("play In The End from my favourite playlist").

A key reaches nothing else: not Settings, not other people's players, not the library as a whole
(`API_KEY_PATHS` in `app.py`, `keyplay.py` for names). **Revoke** ends one.

The Home Assistant integration is in `homeassistant/` (also **Download for Home Assistant** in that window):
each player is a media player in Home Assistant, and with a play key it can browse and search too, and
answer the voice assistant. Setting it up: [homeassistant/README.md](homeassistant/README.md).

## Phones

![On a phone: the playlist list, and Now Playing with the Waves visualiser](docs/screenshots/phones.png)

Below 820 px wide, the playlist list and the editor become separate screens (the amber list
button at the top left goes back to the playlists), and tracks show as two-line cards. Tap tracks to select them; the selection bar
(Up / Down / To top / To bottom / Remove …) sits at the bottom of the screen. Reorder by
dragging the ≡ handle, which works with a finger as well as a mouse (with a finger, rest on it
a moment first, so scrolling past the handles never moves anything).

## Samsung TVs

![The TV app's Home: the playlists as big tiles, for the remote](docs/screenshots/tv.png)

`tizen/` is a Samsung TV app, sideloaded in the TVs' developer mode. It opens `static/tv.html`:
a player made for the TV remote (favourite, pinned and all playlists, the library, Now Playing),
signed in with a code at plex.tv/link. Several people can be signed in on one TV ("Who's listening?",
with a default per TV), as in the web and Android apps. Installing it and what it does: [tizen/README.md](tizen/README.md).

**Which TVs:** the TV apps were designed and tested on two Samsung TVs, a **Q60B** (Tizen 6.5) and an
**RU7100** (Tizen 5.0), and on one Android TV box. Other TVs may work as they are, or may need changes.
The TV apps are offered as they are, **with no warranty, and you use them at your own risk**. If yours needs
changes, an AI coding tool can help you adapt the TV app to suit your own TV: point it at `tizen/` and
`static/tv.html` / `static/tv.js`.

The remote's arrows move between the things on screen. The player bar at the bottom is part of a ring with the tabs
along the top: **up** from the tabs goes round to the player bar, and **down** from the player bar goes round to the
tabs (the one that's on), so it's never more than a press or two from the top of a page. Up from the player bar goes
back into the page, and down from a page's last row still reaches it too (`move` in `tv.js`).

A Samsung TV app has to be signed with your own Samsung certificate and installed through each TV's
developer mode, so StormAmp can't hand out a ready-made one. The server does it for you instead
(27 December 2026): **Settings › Devices › Samsung TV App** (the owner's) signs the launcher with your
certificates and installs it on your TVs, in the background, and can keep them up to date by itself
(`samsungtv.py`; how, in [tizen/README.md](tizen/README.md)). In the StormAmp app for Windows or Linux it's done by
that app instead, so the certificates stay on that computer (`tvsign/`, `tvrelay.py`), and anyone the owner allows
(the "tvapp" grant) can put StormAmp on their own Samsung TVs. The player it opens (`static/tv.html`) comes
from the server, so it keeps up with StormAmp either way.

A song plays on to the next when the TV's player says it has ended. Some TVs' players don't always say so (a
Tizen 5.0 Samsung, at the end of a FLAC in MP4 from Tidal, 25 November 2026), so the page also goes on by itself when a
song has sat at its end for 4 seconds, or run 5 seconds past its length, and leaves an `end-missed` line in the
server's log (`logs/server.log`) with the song and where the player was.

Music videos play on the TV as they are when it can. A TV that can't play a video's format (the Tizen 5.0 Samsung
and AV1, which most downloaded videos are) has Plex convert it as it plays (HLS, H.264 and AAC), as the
iPhone does; the TV's player fetches that with the stream key, as it does the songs. Each way is noted in
the server's log (`mv-convert`, `mv-playing`, `mv-failed`).

**Android TV** boxes use the Android app itself: on a TV it opens the same `static/tv.html`
(and plays with that page's `<audio>`, as the Samsungs do), so leaving StormAmp with Home pauses
it. The server's owner puts the app on a box from any StormAmp page, **Settings › Devices › Android TV App**
(`tvinstall.py`, with Google's adb, which the server fetches from Google when asked: **Get ADB**), and after that it
updates itself. See [android/README.md](android/README.md#android-tv).

In Flow, the Linkin Park theme includes a traced Reanimation mech and Hybrid Theory Winged Soldier.
Waves gives the mech plated limbs, blade wings and a diagonal flag in 3D.

The Dragon Ball Z theme includes Shenron and a three-dimensional logo in Waves, with outline versions in Flow.
Waves also includes Goku's Capsule Corp spaceship to Namek.

In Waves, the Power Rangers theme shows its logo and the Power Coins (the zords were taken out on 28 November
2026). The Doom theme includes a floating
Cacodemon whose jaw moves with the music, along with Cyberdemon, Mancubus and Icon of Sin.

The **visualisers** are on the TVs too (`static/tvviz.js`, the bars button on Now Playing): the
same six as the web app's, always full screen, with the song small in the bottom-left
corner, shown as *Song Info In Full Screen* says (below). OK brings up the player bar (below). ▶ or ▼ the next one, ◀ or ▲
the one before (OK used to be the next one too, until 24 November 2026); Back leaves it; the media
keys work as usual. The visualiser settings are each person's (`/api/prefs` "viz", kept on each device
too, for offline; a device that had its own before sends them up the first time), so the TV
uses the settings of whoever's listening, and their accent colour, when it starts or they're
switched to. To send a change to a TV that's on (there's no settings screen on the TV):
*Settings › Visualisers › On a TV* lists the
person's TVs that are on, with *Send* (that app's settings and visualiser), *Send and show*
(and open it there) and *Close it* (the remote control's `viz` command). While the app controls a TV or a browser
player (*Playing on …*), its visualiser menu shows and drives that one, saying *On <its name>* at the top: the
visualiser, Cover, scenes, shapes, looks, pictures, *Colour* and the themes (ticked, *No Theme*, *Reset To Auto*) go
there, and a change in *Settings › Visualisers* is sent too (`viz` with `set`, `style`, `open`, `theme`; each reports
`state.viz`: tvviz.js `remote`, viz.js `VizRemote`). Not the Android app's own player (its native remote, Remote.kt). Samsung's TVs play
`<audio>` in their own media player, where Web Audio hears nothing, so there it listens another
way: the server sends the song as plain sound, 10 s at a time (`/api/vizpcm/<id>`: mono, 32-bit
floats at 22.05 kHz, about 860 KB a piece, made by ffmpeg from the song's file, so it needs ffmpeg on the
StormAmp PC and the music on it), and the TV plays that silently, in step with the song, and
listens to it. Elsewhere it listens to the `<audio>` itself; one where that hears nothing for 10 s
of music is marked (for 30 days) and the page starts again in that other way, the music going on
where it was. Each TV reports how it went (heard or not, frames a second for
each visualiser) as lines in the server's log (POST `/api/diag`, once the TV is signed in), read
in `logs/server.log`. How finely it draws is measured as it goes (*Picture Quality*, below): at an even
30 frames a second, starting about 800 to 960 px across and going up to the TV's own 1920 while frames come on
time (a `res` report says each change). Mist and Fire aren't blurred on the TVs (the canvas blurring
itself took Fire down to 4 frames a second), and Flow keeps its picture between frames (on the
frames it skipped, a TV showed an old or empty one: a bad flicker). Beats, each a flash, are at
most every 0.35 s here and in the web app: under 3 a second. While it's open the page under it is hidden, so the TV isn't also repainting Now Playing's
blurred background. The bars rise and fall by the time gone, so a slow frame doesn't change how
they move. The `fps` reports, over 20 s from 2 s after opening, say how long frames took to draw
and analyse, the browser's own frames a second (`rawFps`), gaps over 0.1 s (`stalls`), the
longest gap and when (`worstAt`, s after opening; `worstAfterLoad`, ms after a piece of sound
arrived), the share of pixels, how long a piece took to fetch, and how often the sound was
re-synced.

**Music videos** are on the TVs too (`static/tvmv.js`): a song with one has the film button on Now
Playing, which plays the video full screen with its own sound from where the song is (the song
waits). OK brings up the player bar (below), ◀ ▶ skip 10 s, the media keys and *Play on…* work it (next and previous go
to the next song, and its video if it has one); Back goes back to the song, from where the video
got to. The choice is kept on that TV: while it's on, each song with a video plays it. The TV
put away (Home, another app) pauses the video where it is; back, it carries on if it was playing. The TV's
media player fetches the video with the stream key, as the songs. Not yet: an artist's videos
on the TV's artist pages.

The **player bar** over the full-screen visualiser and music videos (`static/tvbar.js`, 28 December 2026) is for
remotes with no play/pause key: OK (the centre button) brings it up with the song, a progress line and Previous,
Back 10 s, Play/Pause, Forward 10 s and Next, Play/Pause chosen. ◀ ▶ move along it, OK presses the one chosen, and
it goes after 5 s with no key pressed (each key keeps it up longer). Back puts the bar away first; Back again leaves
full screen. With the bar away the keys are as above, and the media keys work either way. Its keys are taken on
`window` before `tvviz.js`'s and `tvmv.js`'s (on `document`), and it wraps `ppeBack` for the Android TV app's Back.

## Android app (and Android Auto)

`android/` is an Android app: these same screens, with the music played by the app itself,
so it works in Android Auto, on the lock screen and in the background. Building,
installing and switching it on in Android Auto: [android/README.md](android/README.md).
Inside the app, `static/native.js` hands playback to the app's player. Only the phone's own
parts (notification, lock screen, Bluetooth, the Assistant), Android Auto, a watch and
StormAmp itself may use its player and album art; other apps are turned away (`Callers.kt`).

When a song won't load because StormAmp can't be reached (no signal, or the server
restarting: Cloudflare's 502 page, a refused or timed-out connection), the app doesn't skip
it. It tries the same song again every 3–15 seconds for up to 5 minutes, and the car shows
"Can't reach StormAmp: trying again" instead of the player's "Source error". After that it
stops ("Can't reach StormAmp"; press play to try again). Just after StormAmp starts, while it
reads the library from Plex (about 20 seconds), songs are refused with a 503 marked
`"loading"`: that's waited for the same way ("StormAmp is reading the library: playing once
that's done"). The web player (`player.js` holdSong) and the TV do likewise: when a song
fails they ask `/api/status`, and if StormAmp is down or still reading the library, the same
song plays from where it was once it's ready, rather than skipping through the queue. A song
StormAmp itself refuses (its own JSON error) is skipped as before, or for Tidal, played from the library's copy (Hub.kt
onPlayerError). The car's playlist lists use the copy kept on the phone if StormAmp doesn't
answer within 8 seconds or answers with something that isn't StormAmp's (a sign-in or error
page). Tested by RetryTest, with `tests/outage.py` standing in for Cloudflare in front of a
restarting StormAmp (`adb reverse tcp:8769 tcp:8769`).

With the server off, Cloudflare answers the app's page with its own error page (523 "Origin is
unreachable", or 502). That counts as no connection: the app's copy of itself opens instead
(`sw.js`: a 502-504 or 520-530 from the proxy), and the web app goes offline with the
downloads (`app.js` api: such an answer that isn't StormAmp's own JSON error). The Android app's
own "Can't reach StormAmp" page only shows when that copy didn't open (the first time, before
it was kept). Tested 2026-11-09 on the emulator with a stand-in proxy answering 523.

Also in the Android app (details in [android/README.md](android/README.md)):

- **Notifications** of the server's jobs (Tidal downloads, uploads, syncs, backups, Audible, read-along text),
  each with a switch in **Settings › Notifications**, through Google's push with no names sent through
  Google (`push.py`, `Notify.kt`). The owner sets up a Firebase project once, in **Settings › Services ›
  Push Notifications**.
- **A home-screen widget** (the song, its cover, previous, play/pause, next) and a **quick-settings tile**
  that plays or pauses.
- **The equaliser** (see Player), in the app's own player.
- **Play Phone Songs On Other Devices** (5 Dec 2026; Settings › Local Music, in the Android phone app only; off unless
  turned on): while the phone is playing on another device (Play on…), songs stored on the phone can play there too.
  Three choices, each with its pros and cons said in the setting: *Off* (as before: left out, and it says so); *Only
  Directly* (the other device fetches the sound straight from the phone over the home Wi-Fi, from a little server the
  app runs only while lending: the StormAmp server never holds the sound; works only to the StormAmp app on another Android phone
  or tablet, on the same network - elsewhere, browsers and TVs included, the songs are left out); *Directly When Possible,
  Otherwise Through The Server* (when it can't go directly the phone uploads the song to the server, only once the
  other device asks for it; the server hands it over and deletes its copy when lending ends, after 6 hours at most,
  and at every start). In any choice but Off the song's title, artist, album and length pass through the server in the
  "play this" message (kept in memory only), and nothing else: not its file name, address or cover. A lent song is
  never reported to Plex, rated, kept in Recent Queues or the last place, added to a playlist, or shown on Discord;
  the player it's on reports it to the server as "A song from your phone". Limits: 600 MB a song, 2 GB and 40 songs
  a person on the server at once. The Windows app's On This Computer songs and iPhones don't lend. How it's built:
  `lent.py` and the `/api/lent/...` routes (own sign-in only; a TV's stream key for the song itself; never an API key,
  party guest or share link), `net` and `caps` on each player in `remote.py` (whether two look to be on one network,
  and whether a player can fetch directly), `Lend.kt` / `LendRule.kt` in the phone app, `remote.js` `send()` (a player must say `lent` in its `caps` to be lent anything; Leave It On… keeps the lends, `lendLeave`) and the
  players' `lentSrcs` (player.js, tv.js). Checks: `tests/check_lent.py`, `tests/check_lent_page.js` (run by `tests/check_lent_page.py`), `LendRuleTest.kt`.
  Not yet tried on real devices.
- **Music on This Phone:** Library › On This Phone plays the songs stored on the phone, and its .m3u
  playlists; **Phone Playlists** mix them with the library's. None of it goes to the server: not names, paths,
  tags or plays (the page stops any request that carries one). **Settings › Local Music** has *Search Music on
  This Phone*, which shows them in the library's search too, marked Phone.
- **Updates itself** from the server, with a notification when there's a new version.

## Watch

`android/wear/` is a Wear OS app (Galaxy Watch 4 and later, Pixel Watch):

- **The phone's player:** shows and drives the player on the phone (or the player the phone is
  controlling): the cover, the song, play/pause, previous and next, shuffle, the favourite, repeat and
  the queue, with the bezel or crown for volume, over the watch's own link to the phone app. The
  phone's library can be browsed from the watch, to play on the phone.
- **▶ with nothing queued** plays your favourite playlist, shuffled (as ★ does; on the phone
  with its Shuffle Settings), or with no favourite chosen, one of today's For You mixes, picked at random. On the phone and
  when the watch plays by itself alike.
- **Its own player:** whole playlists kept on the watch (as MP3s, fetched over Wi-Fi), or StormAmp's
  playlists streamed, through Bluetooth earbuds or the watch's speaker, with the phone left behind.
- **Tiles:** the player, and Recent (the favourite and playlists played lately).

- **Installing:** Wear OS only installs apps from its Play Store or over wireless debugging, so the
  first time it's from the phone: **Settings › Devices › Watch App › Install on Watch**, with the watch's
  Wireless debugging on (pair once with the code it shows). By hand with adb works too.
- **Updates:** after that the watch updates itself from the server: it looks about twice a day and notifies
  when there's a new version; tapping it installs (the watch asks to confirm).

Details: [android/wear/README.md](android/wear/README.md).

## Windows app

`windows/` is **StormAmp Player**, StormAmp in a window of its own (Microsoft's WebView2): it plays on
from the tray with the window closed, works with the media keys, downloads to a folder you choose, plays
**Music on This PC** (the folders you choose, and **PC Playlists**, none of it sent to the server), shows
notifications of the server's jobs, can start with Windows, and updates itself from the server.
It can also show what you're playing on your Discord profile ("Listening to StormAmp", with the song,
cover and a progress bar) — whether that's playing on the PC itself or on your phone or a TV — **Settings › This App › Show On Discord**, off until you turn it on and make a
free Discord application of your own. Discord fetches the cover itself, so your own library's covers are
served from your StormAmp at an address it signs for that one cover: your Plex token stays put and the
library can't be read through it, but the server's address is visible to anyone who looks closely at your
status. That only works beside the Discord desktop app on the same PC:
Discord gives a server or a phone no way to set someone's status, so there's no Android or iPhone
version of it, and each person runs it on their own PC for their own Discord.
**Rip CD** (Activity › Quick Settings, in this app only, since 18 December 2026) rips an audio CD in the PC's
drive: looked up on MusicBrainz by its disc ID (then by its track lengths, then gnudb; or skipped), the
release picked and its names edited, then each track read carefully (twice, compared, a piece that differs read
again until two reads agree; or thoroughly, for a damaged disc, up to 40 tries; or once, for speed), made into FLAC on the PC and tagged with the cover, and saved
**into the library** (one of Plex's music folders, as `Album Artist\[Year] Album\NN. Title`, Plex told to look) or
**into a folder** on that PC of the person's choosing. FLAC, ALAC, MP3 (320 or V0), AAC, Opus or WAV: anything but
FLAC is made by the server's ffmpeg. It warns when the library has that album already (the strict match New
Releases uses). Tracks that are there already are asked about: replace them (in the library, the owner only) or save in
another folder, `Album-1`. Otherwise it never replaces a file, but for a better read of a track it has just ripped
(**Rip Bad Tracks Again**, for the ones with possible errors). A disc ripped before is known again when it's put in
(**Ripped Already**, by the disc's own ID, while its files are still there), with the names it was given and only the
missing tracks ticked. A stuck track can be skipped, and **Past Rips** keeps
how each rip went, with the times to listen at. Who may: **Settings › People › CDs** — Rip CDs, and Rip To
Library and/or Rip To Folder (`ripcd.py`; checks: `python tests\check_ripcd.py`, and `windows/rip-selftest`).
Each track is also checked with **AccurateRip** (what other people's rips of the same pressing came out as),
with the drive's read offset put right (from AccurateRip's list of drives, or as set): *Accurate*, *Not
Accurate* or *Not in AccurateRip*; a match only when shifted offers the drive's right offset.
A disc found nowhere, or with nobody answering, still rips: with nothing typed it's *Unknown Artist*, *Unknown Album
(date and time)*. MusicBrainz slow or busy is asked again for up to 75 seconds; **Skip Lookup** doesn't wait, and
**Look Discs Up Automatically** unticked never asks. For a mixtape or compilation nobody has listed, **Find** beside a
track works out what it is from its sound, with nothing to type: the app reads 12 seconds of it and the server has
Shazam name that, as Identify Song does (**Find All**: every track with no name yet). Shazam answers about 3 asks a minute, so it waits its turn and carries
on by itself. A song that plays faster or slower than the record is used when two parts of the track agree, else
offered to check. When its sound can't be named,
the track can be searched for by title and/or artist instead, its length helping put the matches in order. How it went is said (*Found 3 Releases*, *Not Found*, *Lookup
Skipped*, *Couldn't Look It Up*), with **Search Again**. **Find Close Matches** lists up to 25 MusicBrainz releases
like the artist and/or album typed, misspellings allowed, with how close each is (its names and number of tracks);
the one chosen fills the names in (`POST /api/rip/search`, `/api/rip/release`).
**Choose Picture** uses a cover of the person's own (made a JPEG of at most 1400 pixels in the panel, kept in the
server's memory for that rip), and every CD drive is listed with its make and what's in it.
A real CD has not been ripped with it yet.
A Windows browser signed in to StormAmp offers it once a month; **Settings › Devices › Windows App** any time.
Details: [windows/README.md](windows/README.md).

## Linux app

`linux/StormAmpPlayer` is the same app for Linux desktops (27 December 2026), built with Electron (the same Chromium
the Windows app's WebView2 is): tray, media keys (MPRIS), downloads to a folder, Music on This Computer and its
playlists, notifications, **Start When I Sign In**, Discord, Your Pictures from this computer, and, with its built-in
helper (`linux/helper`, .NET, self-contained, so nobody needs .NET), YouTube Music uploads and **Rip CD** as on
Windows. It comes as an AppImage, a .deb and an Arch package, each for x64 and arm64, and updates itself from the
server only with a package signed with the Linux app's own key (`linux/publish.py`, which puts them in `linuxapp/`;
`GET /api/app/linux`, `GET /api/app/linux/<kind>-<arch>`, for the same people as the Android and Windows apps). A
Linux computer's browser signed in to StormAmp offers it once a month; **Settings › Devices › Linux App** any time.
Both show all three packages for x64 or arm64, with the distro's own one ticked where the browser names the distro
(else the AppImage), and how to install each. Published since 1.0.1; not yet run on GNOME or KDE or with a real CD.
Details: [linux/README.md](linux/README.md).

## Player

![The library: an artist's page with Play, Shuffle and Radio, their top tracks and albums, and the playlists on the left](docs/screenshots/artist.png)

![The Waves visualiser full screen, with the song in the corner](docs/screenshots/visualiser.png)

- **Artist and album links** in song lists: a song's artist and album are links to their pages,
  in playlists, the library's search results and album pages, the queue, and Tidal's search,
  artist and album pages (a Tidal song's go to its pages on Tidal). Inside the library they
  open as its next page, so the crumbs lead back to the search. (`songLinks` in app.js; plain
  text offline, and in playlists and the queue on touch screens, where a tap on the row plays it.)
- **Posters and descriptions**: each playlist shows the poster set in Plex (or Plex's collage
  of its covers) in the list, and at the top of the playlist with its description from Plex
  (its first line; click it to read it all). Offline, the first track's cover stands in.
- **The top of a playlist's page** is laid out as an artist's and an album's (30 Dec 2026, `style.css` `.ar-head`):
  the picture beside the name, the Play row, then **+ Add Songs**, **Edit Mode**, **☆ Favourite**, **Pin To Top**,
  **Share…**, **Select** (a computer's) and **Open In Plex Web ↗**. One on a service has **Download Missing**, where its
  songs play from (Tidal's), **Pin To Top** and **Open On Tidal ↗** (In YouTube Music, On Spotify). Favourite and Pinned To Top
  are in the accent colour while on. They were small icons beside the name before. A Made for You mix, the year in music
  and On This Phone's pages have the same top, and so has the editor (Edit Mode).
- **The playlist list's sections fold away**: click a heading (Pinned, Playlists, Smart,
  Shared With Me, On Tidal, On YouTube Music, On Spotify, Phone Playlists, Downloads). Smart
  and the services start folded, and a service's playlists are only fetched from it once its
  section is opened (or one of them is pinned, or you search the list, or Add to playlist lists
  them). Each device remembers which are open; while searching the list they all are.
- **Arranging the sections**: the **≡ with an arrow** beside the Filter box (or *Settings ›
  Look › Playlist Sections › Change…*: the same window) lists the sections you have, first at
  the top, with ↑ and ↓ to move each and **Show** to untick one you don't want in the list.
  Nothing is deleted — a hidden section comes back by ticking Show again, and the list's last
  line says how many are away ("2 sections hidden · Edit Sections", which opens the window);
  **Show All in the Usual Order** puts everything back. The usual order is Pinned, Playlists,
  Smart, Shared With Me, On Tidal, On YouTube Music, On Spotify, Phone Playlists, Downloads.
  With **Pinned** hidden, pinned playlists aren't lost: they sit among the others where they'd
  otherwise be. It's each person's own, kept with the pins in `prefs.json` (`plGroups`, and
  `plGroupsOff` for the hidden ones), so it's theirs on every device they sign in on — the web
  player, the Android app and an iPhone alike — and on this one from the start; arranged with
  no connection, it's saved once StormAmp's back. Sections someone doesn't have (On Spotify
  without Spotify, Phone Playlists off the Android app) keep their places among the others, and
  a section StormAmp learns later falls in at its usual place rather than at the end, so an
  order saved today still makes sense after an update. `PL_GROUPS` and `Groups` in `app.js`,
  `plSectionsDialog` in `player.js`.
- **A Plex playlist's ⋮** in the list (beside its count, on phones too) does what its page does
  without opening it: Play, Shuffle, Shuffle Settings… (with a ● when it has some), Play Next, Add to End of Queue, Download (or Stop, Update
  or Remove Download), Edit This Playlist (Open in Edit Mode for a smart one), Pin to Top / Unpin, and
  Delete Playlist… (typed name to confirm, a backup first, as in the Editor). Offline: playing
  its downloaded tracks, and removing the download (`app.js` plMenu).
- **Pinned playlists**: the pin on a playlist in the list (it shows on hover) or the pin
  beside a playlist's name (in the Editor too; the way to do it on a phone) keeps
  it under **Pinned** at the top of the list, in every mode and offline, in the order pinned.
  Plex, Tidal and YouTube Music playlists can all be pinned. Pins are each person's own,
  kept on the server in `prefs.json` beside `settings.json` (`/api/prefs`), so they follow
  you to every device; each device keeps a copy for when there's no connection.
- **Each tab keeps its place**: leave a tab and come back, and it's where you were (the page, and
  how far down, and what's typed in its search or a playlist's Find box, however you got there: a search
  typed on another tab is the Library tab's). Tap the tab you're already on to go to its front page. (For this visit: after a
  reload, the tabs you weren't on start at their front pages.)
- **Refresh comes back to where you were**: a reload (the browser's, the app's Refresh button, the one
  after an update) reopens the page that was open rather than the start page: a playlist, an album or
  artist, a search with its results, Made for You and a year, On This Phone, Books and a book, a
  service's page or one of its playlists, with how far down it was scrolled, and Settings on its tab if
  it was open. A reload keeps the browser's history entry, and each entry already says which page it is
  (as back and forward use), so starting up goes there (`app.js` navRestore); each browser tab has its
  own. The apps (Android, Windows, an iPhone's home-screen one) start afresh after an update or when the
  phone has put them away, so for them the page is also kept on the device (`ppe.place`) and used if the
  app was last on screen under ten minutes ago; later than that is a fresh start, at the start page.
  Nothing goes in the address or to the server. A page that's gone since (a deleted playlist), someone
  else signed in, a link being opened, or no connection: the start page, with nothing said. Now Playing,
  the visualiser, a book's reader and other windows aren't reopened.
- **The tabs** (Playlists, Library, Books, and the owner's Services)
  show their names whenever they can: on one row with the rest of the header if it fits;
  else snugger (no "StormAmp" word, tighter tabs and gaps); then with the search box as a
  magnifier; else, 600 px wide and over (tablets,
  opened foldables), on a row of their own under it. On a phone (under 600 px) the header is two
  rows: the search box fills the top one beside the buttons, and the tabs are on a row of their
  own under it, with their names if they fit, else icons. Icons beside the rest only when none of
  that fits. `fitModes` in `app.js` measures, again whenever the page's width changes (and a
  moment later, as a folding phone settles). On a computer (wider
  than 820 px) the search box comes before the tabs, just after back and forward.
- **Settings' own windows** (Accent colour, Tab order, Visualisers, People, Playlist Backups,
  Self-Hosted Services, Folders, Duplicate songs, Deleted Songs, Genres, Restart) have **‹ Settings** at the top, back to Settings
  (as Cancel, then Settings again). `dlgFrom` in `app.js` is set for that window only.
- **Self-Hosted Services** (the owner): *Settings › Services › Self-Hosted Services* has
  Tidarr, Audiobookshelf, the read-along transcriber and the Libation helper together, each
  with whether it's answering (Connected, its version or model, or the error), its address
  (http:// or https:// from a drop-down; one typed or pasted into the box moves into the drop-down) and,
  but for Audiobookshelf, its key (left empty, the saved one is kept). **Save** checks it
  the same way that service's own set-up does before keeping it; **Disconnect** (click it
  twice) forgets it, and for Audiobookshelf signs everyone out of Books, as another
  Audiobookshelf address does. `GET`/`POST /api/services` in `app.py`
  (`services_status`, `services_change`).
- **Text boxes keep what's typed** (23 Dec 2026): when what's in a box won't do, or what it was for fails, the box
  keeps it, with why beside it. A window that checks what's typed does it with the window still open (`dialog`'s
  `check` in `app.js`: the reason under it, everything left as it was; Enter in a box is OK there, not Cancel); a page
  says it in place rather than drawing itself again. Every address that needs http:// or https:// has them in a
  drop-down in front of the box (`urlBox` in `app.js`; Tidarr, the Plex server, where Plex's own choice is **Either**,
  Audiobookshelf, the transcriber, the Libation helper, Self-Hosted Services, and the apps' StormAmp server). A whole
  address typed or pasted in has its scheme moved into the drop-down; what's saved is still the whole address, so
  nothing saved before changes. The port has its own box after the name, with the service's usual one said beside it
  (Tidarr 8484, Plex 32400, Audiobookshelf 13378, the transcriber 9300, the Libation helper 9310, StormAmp 8765);
  empty means no port, so `https://music.example.com` works, and one pasted with the address moves into it. A page
  drawn again behind the person's back (a sync ending, coming back to the window) keeps what's typed too: `tdRefresh`
  in `tidal.js` puts it into the new boxes, and Services › Tidarr isn't drawn again by either.
  `tests/check_keep_typed.py` fails if any of it comes back.
- **Tabs**: *Settings › Look › Tabs › Change…* lists the tabs you have, first on the left,
  with ↑ and ↓ to move each and **Show** to untick one you don't use, which hides it in the
  header (one at least stays showing; Show All in the Usual Order resets both). The usual
  order is Playlists, Library, Books, Services (Editor was one until 18 Nov 2026: it's Edit Mode
  now, a switch on the playlists, so there's no tab to order or hide). It's each person's own, kept with the
  pins in `prefs.json` (`tabs`, and `tabsOff` for the hidden ones), so it's theirs on every
  device they sign in on (and on this one from the start). Tabs someone doesn't have
  (Services for anyone not given a service) keep their places after the others. A hidden
  tab's page can still be reached in other ways (a search's books open Books, say).
- **Favourite playlist**: **☆ Favourite** at the top of a Plex playlist makes it your
  favourite (click again to unset it). The **play-favourite** button (▷ with a little star)
  plays it from a random track, with shuffle and repeat all turned on. If the favourite is
  already the queue (here, or on the player being controlled), it isn't started again:
  shuffle and repeat are turned on if they were off, and it plays if paused. The button is in the header,
  at the top of every page, phones included (on narrow phones, 420 px and under, as just its
  icon beside the search box, so it stays in view however far a list is scrolled). Offline it plays the downloaded tracks. In the Android app's car screens the
  favourite is first in Playlists and has its own *Play favourite, shuffled* button (the shuffle-with-star icon), which also leaves an already playing favourite carrying on. It's each
  person's own, kept with the pins in `prefs.json`.
- **Accent colour**: *Settings › Look › Accent colour* opens a picker for each person's own:
  ten swatches, or your own colour from a shade square, a hue bar or its #hex (or, on a
  computer, picked off the screen), starting from the colour you have now. A preview shows it
  on the light theme and the dark; the whole app takes it as you pick, *Save* keeps it and
  *Cancel* puts back what you had. *StormAmp's own* goes back to amber. Kept with the pins in
  `prefs.json`, so it's theirs on every device they sign in on (and on this one from the start).
  It's made to read in both themes: darkened on the light one if needed, with white or black
  on it. The StormAmp logo follows it, as StormLight's does: the bolt and "Amp" take your colour
  (in the header, the sign-in page and the loading screen, in a browser and in the Android and
  Windows apps, which show the same page), the radio, the S and "Storm" stay in the text colour. Amber, or a
  grey so near the text colour that the bolt would vanish into the S, leaves them Plex orange.
  The TV player takes it too, for whoever's listening (its buttons, focus, progress bars and
  logo, lightened like the dark theme's), and so does its splash while it starts (the glow, the
  bar and the logo, in the last listener's colour kept on that TV: `static/tvaccent.js`, loaded
  first). The Samsung TV app's own launch screen before it takes the last listener's colour too
  (TV app 1.0.7: it makes an id of its own, the TV page tells the server who's listening under it,
  and the app asks `/api/tvlook` for that person's colour and keeps it: `tvlook.py`); an older TV
  app's stays orange. The Android app's own screens (car, notification)
  keep amber, and the home-screen and launcher icons can't change, so they stay orange.
  **Per app** (28 Dec 2026): the picker's *Use It On* is *Same On All Apps* (the usual: one colour
  for all your apps, as before), *Only This App*, or only one other kind of app: the Android app,
  iPhone and iPad, the Windows app, the Linux app, web browsers, or TVs (which have no picker of
  their own). An app given its own keeps it when you change the one for all; *Settings › Look ›
  Apps With Their Own Colour* lists them, each with *Match All Apps* to follow the one for all
  again (and choosing *Same On All Apps* in this app's picker does that for this app). It's by
  kind of app, not by device, so a new phone or PC takes its kind's colour straight away and a
  cleared browser doesn't lose it. Kept in `prefs.json` as `accentApps` (`auth.py`); the page
  shows its kind's (`static/app.js` `Accent`), reads them again on coming back to the app (at most
  once a minute), and the TV page at its five-minutely read. Someone's colour from before is
  simply their colour for all, so nothing changes until they pick otherwise. The watch app
  stays amber.
- **Playlists with Edit Mode off** have the basic edits only: **+ Add Songs** (the first
  button under Play) opens the library to add from, with a bar at the
  top saying which playlist: every page works as usual (search, artists, albums, play, ⋮), and
  each song has a **+** beside its ⋮ that adds it to the end (**✓** once it's in; tap a ✓ you
  just added to take it out again). On an album, **Add Album to "…"** adds its songs that aren't
  in yet. **Done** goes back to the playlist; so does going to another tab or playlist. A track's **⋮ → Remove From This Playlist** takes it out (with **Undo** for
  a few seconds). Each goes to Plex straight away, backed up and checked like Apply, made to
  the playlist as Plex has it then. Not for smart playlists.
  On a touch screen, **swipe a song left** to remove it: a red Remove shows behind it as it slides,
  and letting go past about 40% of the row asks **Remove Song?** first; short of that, or **Cancel**, it
  slides back. After Remove, **Undo** puts it back where it was (offline it waits in the queue for
  StormAmp, as ⋮ does). A swipe only counts when the finger goes left at least twice as far as up or
  down, so a scroll never removes anything; a touch at the very edge of the screen is left to the
  phone's back gesture. It works in playlists you can change (yours, and ones shared with full rights);
  not smart playlists, ones shared to listen to, or service playlists. In **Edit Mode** the same swipe
  takes the song out as an unsaved change (Apply saves it, Undo puts it back), and in a **Phone
  Playlist** it's taken out on the phone, with Undo too. A mouse doesn't swipe: it has ⋮. Sort (playlist order, artist, album, title, year,
  duration, date added, most played, recently played, rating; ↓ Reverse flips it) only
  changes what you see and the order it plays in. The **Edit Mode** button under Play opens the same playlist in the editor, for everything else; the
  one on the editor's own page, lit amber, brings it back here. Double-click a track (tap on a phone) to play from there; **Play** plays in
  order, **Shuffle** shuffles.
- **Shuffle Settings** (the button beside **Shuffle** on a playlist's page: the shuffle sign with a slider's
  knobs, with its name beside it on wider screens; or **Shuffle Settings…** on its ⋮ in the list) change how
  that playlist plays when it's shuffled. The settings are in three sections, set out as Settings is: **Plays
  First**, **New Songs** and **Play More or Less Often**. They're each person's own,
  kept on the server with their other settings (prefs `shuffle`, by playlist id), so the web app, the
  iPhone and Windows apps, the Android app, Android Auto, the watch, the TV and Home Assistant all shuffle
  it the same way; **Play** in order isn't changed. When a playlist has some, its Shuffle button has an
  amber dot and the button is lit.
  - **Favourite Song**: always plays first. **Choose…** takes you to the playlist's page with a banner
    (*Tap the song to play first…*, and **Cancel**) and the cursor in Find in Playlist: tap the song
    and the dialog comes back with it, the rest of your changes kept. **Favourite Artist**: with no
    Favourite Song (or one no longer in the playlist), one of theirs, chosen at random, plays first.
    Tick **All Their Songs First, Then the Rest** and all of their songs in the playlist play (shuffled,
    with their More or Less Often) before anyone else's; the Favourite Song still goes first.
  - **Recently Added First**: *Newest in Library* (by when Plex got each song) or *Last Added to
    Playlist* (the songs at the end, where new ones go: Plex doesn't record when a song joined a
    playlist). The newest come up early, the oldest as usual, those between in step. **Which Songs**
    narrows down which count as new: *Added in the Last Week / 30 Days / 90 Days / Year* (Newest in
    Library only) or *The Newest 10 / 25 / 50 / 100*; only those are moved up, newest soonest, and
    the rest shuffle as usual (none added lately, none moved up). **Start With the Newest** plays the
    newest one first (of those that count as new: none, and nothing is put first for it), after the
    Favourite Song and before the Favourite Artist's.
  - **Play More or Less Often**, for artists and songs (a song's own level wins over its artist's):
    **More Often** plays it twice in each pass through the playlist and **Much More Often** four
    times, its plays spread through the pass; **Less Often** plays it once, nearer the end on the whole;
    **Never in Shuffle** leaves it out. The same song never plays twice in a row. **Add Song…** picks
    a song on the playlist's page the same way as Choose…. A song's ⋮ in the playlist also has
    **Set as Playlist's Favourite Song** (✓ when it is: choose it again to unset) and **How Often in Shuffle…**.
  - **Reset** (the red-outlined button at the bottom) clears all of that playlist's settings. A song or artist no longer in the playlist is
    shown as such and simply skipped over until it's back or taken off.
  - Phone songs in a playlist: their part of the settings stays on that phone (never sent to the
    server), as does a phone playlist's; Android Auto and the watch don't see that part.
  - Only starting a playlist shuffled uses them (Shuffle, ★ Favourite, the car's and watch's Shuffle,
    the TV's, Home Assistant's). Turning shuffle on part way through a queue shuffles it as before.
    With no settings, a playlist shuffles exactly as it always did.
  - **★ with the favourite already playing**: it isn't started again. If the favourite playlist has a
    **Favourite Song** that isn't playing, it's moved to now playing and the rest are pushed down (the
    song that was playing plays straight after); with a **Favourite Artist**, the next of their songs
    in the queue is moved up to play next (or to now playing, with no Favourite Song). One already in
    its place is left there. On the web page, the iPhone, Windows and Android apps a dialog says what
    will move first (**Change the Queue** or **Leave It**); in the car, on the watch and on the TV it's
    done straight away. With neither set, ★ is as before: "already playing" (the TV starts it again).
    Not when ★ is controlling another player (Play on…): that just carries on, as before.
    `ShuffleRule.bump` in the same three files, checked by `tests/check_shuffle.py` too.
  - One rule, written three times and tested against each other: `static/shuffle.js` (web screens
    and TV), `shuffle_rule.py` (server) and the Android app's `ShuffleRule.kt`; `tests/check_shuffle.py`
    runs the same seeded cases through all three (the Kotlin ones via `ShuffleRuleTest` on a phone or
    emulator). Changed offline, they're sent once StormAmp's back, as other settings are.
- **Poster & Blurb** (in the Editor, where the poster also shows beside the name; click it) changes the playlist's poster and
  description in Plex straight away (no Apply needed). Choose a picture (JPEG, PNG, WebP or GIF), one of the
  playlist's artists' pictures in Plex (shown under the buttons, the artists with the most songs first, as Plex's
  collage is drawn from them), or **Adjust Current Picture** for the poster it has now; each opens in a square crop
  first (drag to move, zoom with the slider, wheel, two fingers or +/-, from the whole picture at half the square, a blurred copy of it
  round it, to 8 times closer; **Use This Crop**), and the crop is sent as a
  JPEG of at most 1000 px (never more than the picture's own pixels). Or go back to Plex's collage of the covers.
  The result is read back from Plex: an uploaded poster is checked by the SHA-1 Plex files it under.
- *Find in playlist* (on desktop, top left, before Sort) works like Spotify: it only finds the track. Playing a found track plays
  the whole playlist (in the order shown) from there, not just what matched.
- **Music Library** on the home page (the **Library** tab): artists, their releases in Plex's sections, albums with
  Play / Shuffle / Download / Add to playlist, and search by artist, album or song. An album's ⋮ (its row in the library,
  on an artist's page and in search) has Add/Remove From Playlist… too: the same window as a song's, with all its songs
  in track order (ones already in a playlist are skipped). Tidal's and YouTube Music's albums have it too, on their page and in
  their ⋮, downloading the songs you haven't got first (Tidal songs in your playlists, below).
  Tapping an album's row (2026-12-08) shows its songs in place, under it, to play (a tap on a phone, a double-click or
  ▶ on a computer: on through the album, as on its page) or use their ⋮; tap again to hide them. Its page is
  **Go to Album Page**, first in its ⋮. In Edit Mode a tap still opens the album, to add from.
  An artist's page has **Add to Playlist…** too (2026-12-08): all their songs from their own releases (not Appears
  On), each once, in the same window. Tidal's artist page and a library artist's **On Tidal** have one that asks
  which kinds of release first (Albums, EPs & Singles, Other Releases; Dolby Atmos editions left out), and a library
  artist's **On YouTube Music** one adds what it shows there; the songs you haven't got are downloaded first and go
  in in order, as with an album (Tidal songs in your playlists, below).
  The top of an artist's page, and of an album's, is the same for the library's, Tidal's and YouTube Music's (30 Dec 2026,
  `pagehead.js` `arHead`): the picture beside the name, then the Play row, then the other buttons in one order, all one size. **Open In Plex Web ↗** on the
  library's opens Plex's own site; **Open In Plex** on the other two opens the artist's or album's page in the library here.
  So are a book's and a series', Following, Made for You, Recently Downloaded, On This Phone, the editor's, and a playlist's sync page in
  Services (30 Dec 2026): `pagehead.js` draws them all.
  On a phone those buttons are small square icons, running on from Play and Shuffle, so they take one or two rows (30 Dec 2026). **Hold one** to see
  its name; that does nothing else. Some keep their words: one that says how many or which (**Download Missing (12)**, **7 Days**), a download
  under way or out of date, and a button that's the only one there. `style.css` "icons on a phone" has the pictures; a new button shows its words until it's given one.
  **Keep Top On Screen** (a phone, 30 Dec 2026): the small button to the right of a page's search bar, like Excel's Freeze Panes. Off (as it
  starts), the top scrolls away with the page and only the search bar and the button stay; on (in the accent colour), the whole top stays
  and the list scrolls under it. One choice for every page, kept on the device (`ppe.keepTop`). With the phone on its side it counts as off, with no button, as
  the top would leave no room for the list. A page with no search box of its own has **Find on this page** there, which hides the rows
  without the words. On a phone every page scrolls as one (its `.view`: `scrollerOf`); on a computer the list still scrolls by itself, with no button.
  An artist's page has a search box under its header (2026-12-27, `artistfind.js`): **Search only** that artist. In the
  library it finds their albums and songs, and songs on others' albums that credit them (`browse.py` `within`,
  `GET /api/browse/artist/<ratingKey>/find?q=`), then more of theirs from On Tidal and On YouTube Music (one that's folded
  away isn't asked until it's opened). Tidal's artist page, YouTube Music's and On This Phone's have it too, each searching
  only that artist there, by their id on that service, so another artist of the same name doesn't come up
  (`GET /api/tidarr/artistfind`, `GET /api/ytmfind/channel/<id>/find`). While there are words in it the rest of the page is
  hidden; clear it to have the page back. Back, Forward and a refresh keep the words. On the TV
  (`tv.js` `artistSearch`) it searches the library only, as the TV's Search does: ↑ from the first album to reach it, OK
  to type, ↓ to the results; Back shows all their music again, and Back once more leaves the page.
  `python tests\check_artistfind.py` checks it with made-up artists.
  An artist's page starts with **Top Tracks** (2026-12-12, `toptracks.js`, `toptracks.py`): their most popular songs,
  10 at first and **Show More** for up to 25. Tidal's popular list for them comes first (if you may browse Tidal),
  then their other songs by Plex's popularity, then by your own plays; each song once. Tidal's artist must have the
  same name and share albums or songs with yours (an artist someone follows breaks a tie), and only songs crediting
  them are kept, those you haven't got only if on one of their own releases; when it isn't sure, Tidal's list is left out (16 Dec). Tidal's part is found ahead of time:
  once a week (Monday 2 am, `topcache.py`) the server goes through every library artist, the most played by anyone
  first, one about every 20 seconds, and keeps the answers in `top-tidal.json`, so a page shows it at once; an artist
  with no answer yet (new to the library) is asked as soon as it's opened, showing the library's list and Tidal's
  songs a few seconds later, and one Tidal failed on is asked again after an hour. Deleting `top-tidal.json` (server
  stopped) makes it ask about everyone again. Songs you have play from the
  library; ones you haven't are marked TIDAL, with Preview, + Playlist and Download as on Tidal's pages. Playing one,
  or the heading's **▶ Play**, plays on through the list. The rows have the usual ⋮, + Playlist and multi-select.
  + Playlist sits just left of each row's ⋮, which is always the furthest right (a Tidal row has Download between
  them, as on Tidal's pages), and an album's songs (on its page, or opened under its row) have one there too. An album's own row has one as well,
  left of its ⋮, for the whole album. In these song lists (an album's, Top Tracks, For You) each song's ▶ is shown to the
  left of its number on a phone (on a computer the number turns into ▶ when pointed at); a song with a video shows its TV beside its length.
  Plex's popularity is read when the library is next refreshed. On the TV it's a Top Tracks tile with the library's songs.
- **⋮** on a track: Play next, Add to end of queue, Start Radio, Download Song (or Remove Download),
  Add/Remove From Playlist…, Go to album, Go to artist, Share…, Get info, Find music video on Tidal… (the owner,
  with Tidarr), and Find Song On Tidal ↗ / YouTube Music ↗. Offline: the queue, Remove Download
  and Add to playlist… (sent once StormAmp's back).
- **Select several songs** (2026-12-08, `multisel.js`): on a phone, a long press on a song; on a computer, Ctrl-click or
  Shift-click it, **Select** on a playlist's page, or **Select** in any song's ⋮. Then a tap or click ticks more songs,
  Shift-click ticks a run of them, Ctrl+A or **Select All** ticks every one shown, and Esc or **Cancel** stops. With a
  mouse every song's row has a tick box at its start, always shown (as Windows Explorer's can): click one to tick it
  and start selecting, Shift-click another for a run; the box in a playlist's header ticks them all (a dash shows when
  only some are), and clicked again unticks them. Ticks are kept by song, not by row, so typing in Find or a filter,
  clearing it, a new search, sorting or the list drawn again keeps them, and rows that come back show ticked; Shift-click
  ticks the run as the list shows now. Every ticked song is acted on, hidden ones too: the bar says how many are
  hidden (**5 Selected (2 Hidden)**), so does Remove's question, and **Only Showing** acts on just the ones showing
  (since 18 Dec 2026; from 11 Dec hidden ones were left out). Ticks follow their songs when the playlist is read again. It works in
  a playlist's page, an album's page (and albums opened in place), search (your library's songs, On Tidal's and On YouTube
  Music's), Made for You, On This Phone and the queue (Up Next beside the player and in Now Playing). A bar at the bottom
  says how many and does them all at once: **Play Next**, **Add to Queue**, **Add/Remove From Playlist** (the same tick
  list as one song's, with them all; Tidal and YouTube Music songs you haven't got then get their own window, downloaded
  first and waiting on the playlist's page as one such song does), **Remove From This Playlist** (in a playlist you can
  change: one checked write for them all, asked first, with Undo; offline, kept for later), **Download** (to this device,
  in the apps), **Get From Tidal** (Tidarr) and **Get From YouTube Music** (yt-dlp, one request for them all), each only
  for those allowed it, and for the server's owner **Delete From Library** (see Deleting songs). In the queue it's **Play Next** (moved up, in their order), **Remove From Queue** and
  Add/Remove From Playlist; the song playing stays where it is. A mixed selection: each action does the songs it can
  (a button's (n) says how many when that's not all) and says how many it left out and why; a button is greyed only when
  it can do none. The playlist editor (Edit Mode) keeps its own selection. Not on the TVs, nor in Android Auto. Tested
  by `tests/check_multisel.py`.
- **Get info** (a track's ⋮, the player's and Up next's ⋮, an album's **Get info** or **Add to queue…**):
  what Plex has on it, as Plex's own Get Info: details, your plays and rating, and the file (format,
  bitrate, bit depth and sample rate, loudness, size). Only the owner sees where files are on the
  server; everyone else gets just the file or folder name (here and in every track list the server sends).
  With Edit Mode off, *Add/Remove From Playlist* is a list to tick, like YouTube's: each playlist you can add to
  (yours, and those shared with you to change) is ticked if the song's already in it (part-ticked if
  some of several are). Tick one to add to its end in Plex (songs already in it are skipped); untick
  to take them out; a part-ticked one goes ticked, unticked, then back as it was. Nothing changes until
  **Done**, which makes every change at once (each the same backup and read-back as Apply); **Cancel**
  leaves everything as it was. **New Playlist…** adds one to make with them on Done; Tidal, YouTube Music,
  Spotify and phone playlists are below it, a tap each to pick them (✓), added on Done too
  (your own on each service you're allowed and signed in to: the owner's are only the owner's).
- **Play From…** (a song's ⋮, in lists and on the player bar, Now Playing and Up next): the playlists the song
  is in, and picking one opens it and plays it from that song, just as tapping the song there does. It starts
  at the song's first place in the playlist. **In Order** (the default) plays the songs after it in the
  playlist's order with shuffle off; **Shuffle the Rest** plays the song first and the others shuffled, as a
  tap does with shuffle on. The list has your own Plex playlists and those shared with you, to change or
  only to listen to (asked of the server as Add to playlist's ticks are: `POST /api/playlists/having` with
  `listen`), but not smart playlists or Tidal, YouTube Music and Spotify ones. In the Android and Windows
  apps it also has the phone's (or PC's) own playlists the song is in, worked out on the device and never
  sent to the server, so a phone song offers only those. A song in no playlist says so. Not offered for
  Tidal songs or audiobooks, or offline except for the device's own playlists.
- **Player bar**: previous / play-pause / next, seek, volume, shuffle, repeat (off → all →
  this track), the play queue (jump, remove, *Clear up next*), and **⇱ Plex** to hand the
  track to Plexamp (Android app, or Plexamp running on this PC) or Plex Web. Space pauses.
  On a phone the lock screen and headset buttons work. On an iPhone the lock screen shows
  previous and next (never skip 10 s): the page gives its buttons and state again each time a song starts
  (never on a timer: iOS showed > after one), since iOS ties it to whichever of the player's two
  audio elements is playing, and the
  "allowed to start" step a tap does on the idle one is muted, so it never takes the lock screen.
  With the iPhone locked, next and previous play on the same audio element that was playing (Safari
  pauses a second one started then, a few seconds in), and the next song is readied without being put
  in the other element (iOS moved the lock screen to that silent one); it goes in when the page shows.
  **A call (or Siri, or another app) taking the sound away** is told apart from a pause you asked for: every
  pause and start the page itself asks for is marked, so one with no mark came from iOS. A pause by hand is
  remembered, and if something outside the page starts that player again it's stopped at once: a call can't undo it.
  The lock screen's play and pause each do only what they say. After an interruption StormAmp doesn't start the
  music itself, because a page can't tell a call from Siri and could play over a ringing phone. If iOS brings the
  music back, that's left alone; otherwise it waits at the same place for a press of play. iOS gives a web page
  no way to see a call coming or to choose the speaker. A page whose sound has stopped is also frozen by Safari
  within seconds, so after a long call the lock screen's play may do nothing until StormAmp is opened.
  When the page wakes, iOS sometimes marks the music as playing with no sound, so the lock screen's play
  arriving then pauses and plays it again, which brings the sound back.
  In the log the lines are `lock screen asks: …`, `lock screen play while playing: …`, `taken away at …` and
  `started from outside the page …`.
  **Safari shutting the web app down** is a separate thing and isn't fixed: after about sixty songs played in
  one page (63 on 18 Nov 2026, 64 on 19 Nov, both near four hours of playing; the most a page has survived is
  54) the page is killed outright — no `pagehide`, and it comes back needing a tap, carrying on from the
  remembered place. It isn't how long the page has been up (one lived 18 hours), how much was read (6 GB in
  15 minutes lived: one song over and over), the visualiser (one of the two kills never ran it) or the
  IndexedDB fault (neither kill had it). Nothing in the page holds a song once it's done, so it looks like
  Safari's own memory for sixty-odd 20–30 MB copies read into it. While this is being chased, a phone's page
  logs `page holds: n songs played, n MB made into copies, n copy URLs open (n made, n let go), queue n,
  n elements, up n min` every two minutes, so the line before the next kill says where it stood.
- **Picks up where you left off**: each device remembers its own queue (shuffle included),
  the track and the position in it. When the app opens again they're back, paused; ▶ carries
  on from there. The bar and the time beside it hold that place all the way through: a player given a
  song reads 0:00 off its own clock until the song has been read far enough to move it to where you
  were, so the place wanted is shown until the player really is there (`player.js` pendingAt, from the
  `wantAt` left on the deck by seekWhenReady; the same holds when a song's copy is read again part way
  through). Tested by `tests/check_bar_hold.py`. **Stop** (■, at the right of the player bar, phones too) ends playback, forgets the queue and closes the player (the place reached is still sent to Plex, or to Audiobookshelf for a book). While you're controlling another player, its bar's ■ stops it there (and anything waiting here) and stops controlling it; a TV lets go of its queue and closes Now Playing (and a music video playing) too. Each address counts as its own
  device, so 127.0.0.1, 192.168.1.10 and music.example.com each keep a separate queue.
- **Now Playing** (click the artwork or title on the bar): big artwork, star rating (saved to
  Plex; click the same star again to clear it; the rating and play count shown are checked
  with Plex, so a downloaded song or one rated in Plexamp shows its rating now, not the one it
  had when it was saved), and up next, with lyrics on the second tab. Under the artist and album,
  the stars are at the left of a row whose right end has **Add to Playlist**, the **play queue** button, **Play on…** and the
  volume speaker (on an iPhone only while controlling another player, as an iPhone can't set
  its own). The player bar has the same order: Add to Playlist, the queue, Play on…, then its own buttons.
  Add to Playlist opens the same window as the ⋮'s item (a Tidal song's goes through Tidal's; a song on the phone
  only into the phone's own playlists; none for a book or a song lent by your phone, and it's away while offline).
  The song's ⋮ stays beside its title. The play queue button opens the queue panel itself (shuffle, repeat, Archived Queues, Clear Up Next, a party);
  closing that goes back to Now Playing. On a phone the panel's header is two lines: its name and
  ✕, then its buttons.
  **Filter Up Next**: the box above Up Next (and above the play queue panel's list) shows only the
  songs whose title, artist or album have the words typed, in any case and with or without accents
  ("beyonce" finds Beyoncé, "motley crue" Mötley Crüe, "pink" P!nk: spelt as the library search spells), with "3 of 412" beside it. The whole queue is
  searched, songs already played too (greyed, as usual); each match keeps its number in the queue,
  and the song playing stays in its place, lit, even when it isn't a match ("· playing now"). A tap
  plays that very entry, so a song in the queue twice plays the copy tapped; ⤒ (play next), ✕
  (remove) and ⋮ act on that row too (the queue lists have no drag or swipe to worry about). The ✕
  in the box, Escape, or closing Now Playing or the panel clears it, and the list goes back to where
  it was scrolled. It only changes what's shown: the queue, its shuffle order, Archived Queues and the
  queue your other players see are untouched. A very long queue shows at most 300 matches at once
  (around the song playing; type more to narrow it). While you control another player, Up Next
  filters its queue the same way. Not on the TV page, which has no Up Next list (just "Next: …").
  `player.js` qFilteredHtml; tested by `tests/check_queue_filter.py`.
  **Search Library** (computers only: a window wider than 900px, with a mouse): the box at the top left of
  Now Playing, beside the close arrow. A moment after you stop typing, or on Enter, Now Playing closes and the
  words go to the header's library search, focused so typing carries on there; the results, and playing or
  queueing them, are the library's own. Escape clears the box (and stops the hand-over);
  with it empty, Escape leaves it, and the next closes Now Playing. Hidden
  offline, on phones and tablets (the header's search is a tap away) and on the TV page. `app.js` npSearchGo.
  Lyrics come from Plex; timed ones follow the song, and clicking a line jumps there.
  For a song Plex has none for, **Find lyrics online** looks on [LRCLIB](https://lrclib.net)
  (free, no account; often timed) by its title, artist and length (`lyricsfind.py`). What's
  found is kept in `cache/lyrics` (one file per track), so it's there next time, for
  everyone, and downloads take it too. Under lyrics that are shown, **Find New Lyrics** looks
  for other ones and **Remove Lyrics** takes them off the song, for everyone (Plex's own too:
  they're only hidden here, and nothing in Plex or the music file is changed). The removed ones
  stay in the track's file in `cache/lyrics`, marked `removed`, so a search never brings the same
  ones back; the song then offers **Put Lyrics Back** (the same ones) and **Look For Lyrics
  Again** (other ones, online). Anyone who can see the song can do this, as with Find New Lyrics.
  LRCLIB's own entry can be wrong (another song's words under the right title, artist and
  length): no matching rule can tell, which is what Remove Lyrics is for.
  **Music videos** are Plex's: video files it lists as an artist's extras (here, the
  `M:\Music Videos` folder). Plex doesn't tie them to songs, so `videos.py` matches them by
  title ("Artist - Song (Official Video) [4K]", "Song - Artist" and the like; about 93% of
  them find their song, the rest are mostly songs not in the library). With the film button
  at the top of Now Playing turned on (off to begin with; remembered), a song with one plays
  it in the cover's square, and while it shows it is what plays, with its
  own sound: the song waits, and the player's controls, seek bar and lock-screen ▶ work the
  video. Switched to the cover (the film button again), Now Playing
  closed or the app put away, the song carries on from where the video was; back again,
  the video picks up from where the song is. When the video ends the next song plays, with its own
  video if it has one.
  **The TV icon** (4 December 2026): in the song lists a song with a music video has a small TV at the
  right end of its title (*Has A Music Video*; only a sign, a tap on it does what a tap on the row does).
  It's in playlists (yours, shared ones and a service's synced ones), Edit Mode, the library's search,
  album pages, Up Next and the queue panel (another player's too), Made for You's mixes, Recently
  Downloaded, a party's queue and search (in the app, not on a guest's party page), Phone Playlists (their
  library songs; the phone's own never), and Tidal's and YouTube Music's rows where you have the song (by
  your library's copy). The server works out which songs once for the library (`app.py` `mv_songs`, made in
  the background from `artist_videos`, the same matching as Now Playing's, for each artist with a folder,
  or a loose *Artist - Song* file, in the music videos folder) and a page asks for the whole list once
  (`/api/videos/songs`, signed-in people only; no API key, share link or party guest), keeps it for
  offline, and asks again when an artist's videos change. It's made again when it's half an hour old
  and someone asks. A server that can't see that folder (Docker with no folders given, Plex on another
  computer), or that keeps videos alongside the music, asks Plex about every artist instead, once
  after it starts and then twice a day at most (31 December 2026). Not on the TVs, nor in the Android app's own screens (Android Auto, the widget).
  Tested by `tests/check_mvsongs.py`.
  **Where the song is in the video** (23 November 2026): a video is seldom the song exactly (an
  intro, a scene where the music stops, an outro, a part cut out), so the server matches the two by
  their sound (`mvalign.py`: an onset curve of each, every 10 s of the song looked for in the video)
  and keeps the answer (`cache\mvalign`, a second or two the first time). Handing over between the
  song and the video goes by that, and so do the lyrics: while the video plays, the line lit is the
  one being sung in the video, held through a scene with no song. While a video plays the song, the
  **seek bar**, its times and the lock screen show the video's own time and length, and dragging it
  moves through the video; back on the cover they're the song's again. Plex, the place kept and the
  other devices still hear the song's place. A video that isn't the same recording (a live video, a
  different mix: tried on the library, a-ha's Take On Me video matched neither album version) is
  found to be so, and its lyrics show without a line lit. Till the answer comes (the first time), or
  if it can't be had (no ffmpeg or NumPy on the server, the files not on this PC), a video much longer
  than its song is taken to have an intro that long, as before. The TVs use it too.
  **The app put away** (switching apps, the screen locked, minimised, another tab): the song takes
  over the moment the page is hidden, from where the video was, playing if it was (`mv.js` `away`).
  It has to be at once: Android's WebView pauses a video as the page is hidden, and Safari stops it
  too, so anything that waited first would find it paused and the music would stop. Back again, the
  video picks up from where the song got to. Inside the Android app the page first hears from the
  app where its player is now (it hears nothing while in the background: the song may have been
  paused from the lock screen, or moved on), waiting a second and a half at most; if the server
  doesn't answer just then (a phone's network waking up) the videos it knew of are used; and a
  video Plex was converting (HLS), whose conversion Plex let go while the app was away, gets a new
  one instead of "won't play here" (twice at most). On the iPhone, Safari may not let the song start
  while it's hidden: then it's paused at the video's place and carries on from there when you're
  back. The Windows app keeps the page awake, so a video there plays on while it's minimised.
  **Picture-in-picture** (the Android app, 23 November 2026 on): Home or switching apps while a
  video plays (Now Playing's or an artist page's) puts the app in a little window with just the
  video, playing on; its button pauses and plays it, and tapping it out brings the app back as it
  was. Locking the phone then, Now Playing's song carries on from the video's place (an artist
  page's video just pauses, as Android pauses it); closing the little
  window stops it (the song doesn't start). Android 12 and later go into it with a swipe home too.
  An older app version, or a phone that doesn't allow picture-in-picture (Settings › Apps ›
  Special app access), does as above: the song carries on. On to a song with no video while
  in the little window, that song plays (it used to wait, paused), and the window shows the
  visualiser if it's on, else the cover (square), with its button pausing and playing the song.
  A jump far into a video whose read is lost (seen on a phone with an AV1 file) loads the
  same file again from there, twice in half a minute at most, before Plex's conversion is tried;
  the seek bar stays where it was dragged meanwhile. A song heard as its video mostly won't count as a play in Plex (its own player hardly ran). Tap it for it big, with
  the seek bar (the video's time), Previous, Play / Pause and Next under it (`fullctl.js`, 2026-12-01) and full screen; in
  full screen those and the top row are over the video, shown by a tap or the mouse moving and gone after 2.5 s, or
  at once with another tap (2026-12-19; a finger's: a mouse click pauses or plays) (the Android app from 1.261106.0317: landscape, bars hidden;
  back leaves it); ✕, Esc, Android's back or a tap goes back to the square, where it was.
  An artist's page has a row of all their videos; one of those plays over everything with
  its own sound, the music paused, which carries on when it's closed.
  **A format the device can't play** (most videos from Tidal are AV1 with Opus sound, which an
  iPhone without AV1 hardware can't play): Plex converts it as it goes (H.264 and AAC, as HLS,
  which iPhones and Android play), passed through this server so Plex's token never reaches
  the device. The device's browser is asked first whether it can play the file's format; one
  that errors anyway gets Plex's conversion too, once. It needs Plex's transcoding allowed (it
  is unless turned off in Plex's settings) and takes a few seconds to start; a device that
  plays neither says the video's format can't play there.
  **Versions:** a song can have several videos (KISS's Psycho Circus: the 1998 original and
  the Alive IV one). Each video's version comes from the `.nfo` beside it (its album and
  year), else from its title's extras ("MTV Unplugged", "1975"); a live one is told by words
  like live, alive, unplugged, concert, tour, Midnight Special, or a date. A song gets the one
  from its own album first, then one as live as it is (a live album's song: a live video; a
  studio or best-of song: the original), then the closest in length. With more than one, the
  **versions button** (two squares, with how many) beside the film button lists them; the
  one chosen is remembered for that song on this device. The artist page's row shows each
  one's version and keeps a song's versions together; the TV shows the best one. Tidal's
  "Find more" says "you have another version" for a version you haven't got (not ticked to
  begin with). An `.nfo` year that isn't a year is ignored.
  The file is sent as it is (most are AV1, which desktop browsers and recent phones play).
  The **visualiser** (the bars button at the top of Now Playing, on and off) has twelve styles.
  **Picture Quality** (*Settings › Visualisers › General*, or the visualiser menu under *Theme*; kept on each device; a TV's is
  under *On a TV*, or in the menu while it's controlled) says how finely
  they're drawn (`static/vizqual.js`, since 19 December 2026). *Auto*, the usual: it starts from a guess for the device,
  goes up a size while frames come on time with room to spare, comes down when they don't, and keeps where each
  visualiser settled on that device, so the next time it opens there. No finer than the screen's own pixels: up to 3840
  across on a PC, 2560 to 3200 on a good Android phone, 1920 on an iPhone (Safari reloads a page that uses too much memory), 1920
  (3840 for the flat ones) on a TV. Frames come evenly, every one of the screen's or every second or third, never a
  mix: a phone's 120 a second screen is drawn at 60, a TV at 30. A size that turned out too much isn't tried again for
  3 days (10 minutes, if it had run well a while first: a phone warming up). With the battery at 20% or less and not
  charging, Auto is Battery Saver (not on iPhones, which don't tell a page). *Battery Saver*: an even 30 at 960 across at
  most, drawn simply. *Balanced*: 1280 across at most, at 60. *Sharpest*: the screen's own pixels, at a slower even
  pace if that's what it takes. Weak devices (a TV, a phone with 3 GB or less) also draw the same picture by
  quicker ways.
  The **visualiser menu** beside the button (`static/vizpick.js`) picks one straight away (or *Cover* for the art), and
  also a scene or shape inside one, or a theme. With a mouse (a computer, the Windows app) it opens sideways like the
  Windows Start menu: hover (or the arrow keys) opens the next level, Enter picks, Esc or ← goes back, a letter jumps to
  the next item starting with it; it opens to the left, the button being on the right, where there's room. On a touch
  screen (phones, the Android and iPhone apps) it's a sheet from the bottom with big rows: a row with › slides in its
  page, with *Back* at the top (Back, Android's back button or a tap outside goes back or closes it). A swipe down closes it (from its top bar, or the list scrolled to its top; the full-screen visualiser's rule). A row that's picked and has more inside (a visualiser and its scenes, a Vaporwave scene and its looks) picks with its name and opens with its arrow, set apart by a line (2026-12-01); one that only opens (*Theme*, *Colour*) opens with a tap anywhere. Under *Vaporwave*
  and *Psalms* are their scenes, under *Flow* and *Waves* their usual shapes, then (2026-12-01) *Bands*, *Games*, *Holidays*, *Movies* (and *Religion*), each theme a page of its own shapes (`VIZ_THEME_SHAPES` in `vizset.js`, held to vizflow.js `THEME_SHAPES` and vizmesh.js `THEME_MESH` by check_vizpick.js; one picked is held as a usual one is, Waves' as `VIZ_MESH_HELD` + its place), under *Oscilloscope* its shapes; the first
  row, *Take Turns* or *Any Shape*, goes back to changing. A scene or shape picked there is the same as picking it in
  that visualiser's settings (held, and the same on your other devices). Since 2026-12-02 Flow's, Waves' and
  Thunderstorm's shapes and pictures (Thunderstorm's theme pictures by theme too, from `VIZ_STORM_THEME`) and Vaporwave's
  and Psalms' scenes are tick boxes, the menu staying open: one ticked is held as picking it was; two or more take turns,
  just them, whatever theme is on, the arrows going round them and one just ticked coming up at once (the setting's
  `pool`, `vizPool` in `vizset.js`; its Shape, Scene or Picture on *Any Shape* or *Take Turns*); unticking the last goes
  back to the first row. A theme's row ticks or unticks all its own (part-ticked when some are; its arrow opens them),
  and the one up says *Showing*. *Saved Lists*, at the end, keeps what's ticked by a name (*Save Ticked As…*, up to 20
  each); a saved one's name ticks just those, its arrow has *Save Ticked Over It* and *Delete* (`saved`, on the
  server with the rest). Picking a Shape, Scene or Picture in Settings lets the ticked ones go. Oscilloscope's shapes
  stay one picked. Vaporwave's looks are tick boxes too: each ticked one is its scene with that look, `city|zelda` in the ticked list (`vizVaporEntry`; a scene alone, By The Theme's), so two looks of one scene take turns as two scenes do; one ticked is held as the scene and its `look<Scene>`, and two or more set those looks back to By The Theme. Thunderstorm's *Picture Duration* (Settings › Visualisers, `storm.turnFor`, 30 seconds to 30 minutes, 3 minutes as before; `vizStormTurn`) is how long each picture shows while they take turns; Vaporwave's and Psalms' *Scene Duration* (`vapor.turnFor`, `psalm.turnFor`, the same choices, `VIZ_TURN_FOR`; `vizTurnFor` in `vizset.js`) the same for their scenes. *Shuffle* (`storm.shuffle`, `vapor.shuffle`, `psalm.shuffle`, on unless turned off, 2026-12-03, the user's; in Settings under the duration, and in the visualiser menu inside Take Turns, whose note says Shuffled or In Order) has them take turns in a random order instead of the list over and over: each once a round, a new order each round, never the same one twice running (`vizTurnNext` in `vizset.js`; one stepped past with the arrows keeps its turn). In the menu's window a row's arrow only opens it, so Take Turns can be opened for Shuffle without picking it and letting go of the ticked ones. A shape's, picture's or scene's *name* tapped (2026-12-03) shows it now without changing any ticks, its *box* ticking or unticking it (Enter as the name, Space as the box): the row's `show`, `VizVisit` in `vizset.js`, taken by the visualiser as it next draws. One not ticked stays a turn while the ticked ones take turns, then they carry on; with one held it stays until the setting or ticks change; it says *Showing* beside it. On a device the menu drives, it's sent as `visit`. Every list in the menu goes A to Z past its first rows (`vizPickAbc`), Saved Lists too. Each sub-category (a group such as Anime, and Standard) has its own tick box too (`vizPickGroupBox`, 2026-12-04, the user's): ticking every picture or shape in it, a dash while some are; a tick box with more inside (a group, a theme, Standard) opens when its name is tapped or clicked, only its box ticking. The Theme menu's groups have the same (2026-12-04): all their themes ticked or unticked at once (`VizTheme.toggleMany`, sent to a TV or player the menu drives as `theme: { many, on }`), a theme turned Off left out. On a big screen (700 × 480 or more: a desktop, an open Fold or a tablet either way up, not a phone on its side) *Open As Window*, at the foot of the menu's first level, shows it as a window instead (2026-12-03, the user's): every level a column side by side, the one showing's opened at the start, a name clicked opening its column (a visualiser or a scene shown as well) and a tick box only ticking, so a theme's or a list's own can be changed without turning it on or off; it stays open until Done, Esc or a click outside, and is kept for next time on that device (`ppe.vizPickWin`) until *Small Menu*. Under 1000 wide its columns are narrower with each note under its name, and on a touch screen its rows are finger-sized. The keys are the menu's (arrows across the columns, Enter as the name, Space as the box). Thunderstorm's theme pictures are only in their theme's page, not in the list above too (`vizPickStormThemed`). Flow's, Waves' and Thunderstorm's own shapes and pictures are in a *Standard* page under their first rows (2026-12-03), and Australia Day's are an *Australia* page under *Real World Locations* rather than in Holidays (`VIZ_PICK_PLACES`; the Theme menu keeps Australia Day under Holidays). A *Select All* row (2026-12-03, `vizPickSelAll`) after a visualiser's first rows ticks its whole list (theme pages, and Vaporwave's scenes with their held looks, included), and one tops Standard and each group's page; with all ticked it shows *All Ticked* and unticks them all, back to the first row (a list is kept to 300, the server's `MAX_VIZ_LIST`). The theme groups go A to Z (Anime (2026-12-04, the user's: Dragon Ball Z, Code Geass and Gundam, by their `menu`), Bands, Games, Holidays, Movies (2026-12-03: `film` in `viztheme.js`, apart from Games; Shooting Stars, a song, under Bands by its `menu`), and Religion, the Christian theme's own (`faith` in `viztheme.js`, only with Christian Visualisers And Themes on): `VIZ_PICK_GROUPS`, and Settings › Themes, its themes sorted too). Settings › Visualisers' Colour, Palette, Shape, Scene and Picture lists go A to Z past their first rows too (Waves' theme shapes after its own), and *Edit Settings For* (`VIZ_EDIT`). The visualisers themselves go A to Z (`VIZ_STYLES` in `vizset.js`, so the menu, Settings, the taps, *Next*/*Previous* and the TV all follow it), and *Reset All*, the menu's last row, asks, then puts only what the menu sets back to its first rows (`vizPickReset`: shapes, scenes, pictures and ticks, Vaporwave's looks, colours, and since 11 Dec 2026 each visualiser's drop-downs the menu lists, such as Mood, Background and Lines) and the theme back to Auto, on a device the menu drives too; Saved Lists, switches, sliders and the rest of Settings › Visualisers are left alone (*Back to the Defaults* there resets everything but Saved Lists and their looks). (The server takes the visualisers' settings two levels in, with lists, since then: before, every
  save was turned down once Thunderstorm's framing was kept; check_viz_prefs.py.) After the arrows (next or previous shape) have
  moved a Thunderstorm picture or a Vaporwave or Psalms scene on from the one picked, its name shows for a moment, as a
  Flow or Waves shape's does (2026-12-03, `stepName` in `static/viz.js`: "Neon City: Clock Town (Zelda)" with a look), the menu ticks the one showing
  (the setting left as it was; `stepped()` in each, `shownCfg` in `static/viz.js`), and picking one there shows it
  over the arrows' (`unstep()`), the same one too. Each Vaporwave scene has its looks a level
  further: *By The Theme* (the usual: the theme showing decides, as ever), *Plain* (no theme's look), then each theme's
  look (Doom, Mario, Power Rangers, Dragon Ball Z, Christian, Halo, Zelda, Command & Conquer), with their random picks
  as rows of their own: Neon City's *Clock Town (Zelda)* and *C&C Soviet*, *C&C Allies* or *C&C Yuri*, Pastel Sea's
  *C&C Carrier* or *C&C Dreadnought*, Sunset Drive's green or red Shenron. One picked shows that scene with that look
  only, whatever the theme (the theme itself, its colours and sky things, stays as it is), and is kept like the scene
  (`VizCfg.c.vapor.lookGrid` ... `lookSea`, `vizVaporLooks` in `static/vizvapor.js`). Under *Theme* are *Reset To Auto* (the songs and
  holidays decide, as always) and every theme by *Bands*, *Games*, *Holidays*, *Movies* (and *Religion*), each with a tick box that
  leaves the menu open, so several can be ticked: they're mixed, held on that device only, over a song's own theme and a
  holiday's, until *Reset To Auto* (*Showing Now* says so). In a mix the first ticked leads (Vaporwave's look, Flow's
  and Waves' own shapes); all their effects show together, their colours take a minute each, and the others' shapes
  come into Flow and Waves one at a time, 3 minutes each. Beside *Theme*: the one or two ticked, or how many. On Auto, the themes it has on now are
  ticked and named beside *Theme* (*Auto: Christmas*), and ticking another holds them with it. *No Theme*, under
  *Reset To Auto*, turns them all off on that device (whatever the songs and holidays say), and so does unticking the
  last one ticked, Auto's included; ticking one then shows it alone. A theme set
  *Off*, or a holiday while *Holiday Themes* is off, shows greyed and can't be ticked (one ticked before is left out). What's picked has a tick at every
  level, and its name beside the row above. The menu is made from the visualisers' own lists (`VIZ_STYLES`,
  `VIZ_PICK_SUBS`, `VIZ_THEMES`), so a new scene, shape or theme shows in it by itself (`tests/check_vizpick.py`).
  The TVs keep their remote's own way (up and down for the scene, left and right for the visualiser). Tapping the art goes
  round the cover, *Aquarium*, *Bars*, *Bouncing Logo*, *Fire*, *Flow*, *Lava Lamp*, *Maze*, *Mist*, *Neon Slice*, *Oscilloscope*, *Pipes*, *Psalms*, *Spikes*, *Star Gazer*, *Starfield*, *Thunderstorm*, *Vaporwave*, *Waves* (A to Z, as the menu lists them, since 2 Dec) and back to the cover (a tap on the visualiser's right half: the next; on its left half, 2026-12-01: the one before, the cover before the first); on changing, or coming on, its
  name shows small in the top left for a couple of seconds. The first four are 2D, in the
  spirit of the classic desktop players' (`static/vizclassic.js`, over the dimmed art):
  *Bars*, the music's spectrum, with lighting effects like an RGB keyboard's (static, a wave
  of colours moving across, spectrum cycling, breathing, reactive: lit as they jump, ripples
  from the middle on the beat, starlight twinkles, or coloured by loudness), optionally lit
  in blocks like keys and glowing; *Spikes*, the
  spectrum as spikes round a ring, turning with the music; *Mist*, the spectrum rising as a
  coloured haze; and *Fire*, the spectrum as flickering flames. Then four scenes, 2D too, so they work
  wherever Bars does, the TVs included (`static/vizscene.js`): *Thunderstorm*, a picture of a stormy night over
  a mountain valley (`static/storm-night.webp`; a drawn starry sky until it's loaded), or one of four more
  (*OoT Hyrule*, *XP Bliss*, *Luna by the Harbour*, *Luna on the Garden Path*, *BotW Hyrule*, *Termina* (its clock as in the game; *Termina (Variant)*, the same with the moon's face on the clock), the Command & Conquer bases *C&C Yuri*, *C&C Allies* and *C&C Soviet*, Red Alert 2's superweapons *Psychic Dominator*, *Weather Control Device* and *Nuclear Missile Silo*, *Tiberium Field*, Tiberian Sun's *Twin Juggernauts* and *Mammoth Mk. II*, Red Alert 2's *Apocalypse Tanks*, *Paratrooper Invasion* and *Kirov Airships*, and the *Hand of Nod* (all C&C's), *Kowloon Walled City*, *Bangkok*, *New York City*, *Eiffel Tower*, *Blade Runner 1*, *2* and *3*, *Damocles Fortress*, *Guren vs Lancelot*, *Gawain* and *Zero on the Gawain* (the Code Geass theme's), *Char and the Red Zaku*, *Amuro and the Gundam* and *08th MS Team* (the Gundam theme's), *Akira Bike Slide*, *Yugi and Slifer*, *Kaiba and Obelisk*, *Marik and Ra*, *Joey and Red-Eyes*, *Kaiba and the Blue-Eyes*, *Yugi and the Dark Magician* and *Yugi and the Magician Trio* (the Yu-Gi-Oh! theme's), Death Note's *L Beneath the Storm*, *Light and Ryuk* and *Ryuk at Sunset* (under Anime with Akira, no theme), *Doom Fortress*, *KISS Stage* (its fireworks and the stage's fire moving, from the user's GIF: only those pieces stored, `parts`), *Linkin Park Stage*, *North Pole*, *Christmas Street*, *Christmas Market*, *Christmas Plaza* and *Christmas Rink*, *Whoville* and *Mount Crumpit* (those six the Christmas theme's with the North Pole), *Vegeta* (flashes only, no bolts), *Capsule Corp*, *Cell Games Arena*, *Namek*, *Kai Grasslands*, *Future Trunks*, *Deftones Stage*, *Three Days Grace Stage*, *Halo Ring*, *Mushroom Kingdom*, *Green Hill Zone*, *Sims Suburb*, *Command Center*, *Purple Ute* (the user's pixel-art ute by a river, no theme), *Uluru*, *Haunted House*, *Freddy vs Jason 1* to *4* (the Freddy vs Jason theme's, and Halloween's with the Haunted House), *Medieval Village*, *Hogwarts*, *Ganon's Castle*, *Kakariko Graveyard* and *Lake Hylia* (those three the Zelda theme's with the Hyrules and Termina), *Isle Delfino* (the Mario theme's), *Valhalla* and *Blood Gulch* (Halo's), *Brisbane*, *Perth*, *Adelaide*, *Sydney*, *Melbourne* and *Gold Coast* (Australia's; the Gold Coast's sea moves, its waves rolling in: the moving part's frames in one sheet laid over the picture in turn, `anim`, `vizStormAnim`), *Ocean View Hotel* and *Grove Street* (Grand Theft Auto's), *Stark Tower* and *Stark Mansion* (Marvel's), *Seaside Plaza* and *The Cross* (the Christian theme's, and only with *Christian Visualisers And Themes* on: picked, taking turns or by the next-shape button, never otherwise), `VIZ_STORM_PICS`, each with its own strike places and the part it's of, `fx`, kept in view on a phone held upright; under *Picture Fit*'s *Whole Scene*, the usual, shrunk where a narrow screen can't show that span, `keep`, with a blurred copy round it, and on a screen wider than the picture shown whole, top to bottom, the blurred copy at its sides (unless filling would cut under a tenth of its height), or *Fill Screen*; the picture button by its name, and in full screen, opens *Adjust Picture*: the fit, and the picture showing moved and zoomed, kept for it and for upright, square or wide screens, `storm.frame`, *Reset All* under *Picture Adjustments*), picked
  under *Picture* in its settings or in the visualiser menu, or all taking turns, 3 minutes each (the next-shape
  buttons and the TV remote's up and down step through them; a change dips to dark and back; under *By The Theme*, the
  usual, and *Take Turns*, while the Command &
  Conquer, Zelda, Doom, KISS, Linkin Park, Deftones, Three Days Grace, Christmas, Halloween, Australia Day, Dragon Ball Z, Halo, Mario, Sonic, The Sims, Christian, Grand Theft Auto, Harry Potter, Freddy vs Jason, Fourth Wing, Marvel or
  Power Rangers theme is on with its Shapes, its own pictures show (taking turns),
  otherwise the night mountains or all of them; a picture picked always shows, whatever theme is on; none of the theme's unless
  *Theme Pictures* is off, `VIZ_STORM_THEME`; while Christmas is on with its Effects, a snowstorm instead of the rain:
  flakes blown sideways, near ones streaking, fine snow behind (drifting on its own places), a white haze low down and no lightning, unless *Snow At Christmas* is off (how many flakes follows the loudness over a couple of seconds, the last ones fading rather than popping in and out: 2026-12-03, `ST.flakes`);
  and with its Shapes, a picture's Christmas version where it has one, snowy with lights and Santa hats, the one picked or the theme's own (a KISS
  song at Christmas: the festive KISS stage), unless *Christmas Versions* is off, `VIZ_STORM_XMAS`), rain that gets heavier as the
  music gets louder and forked lightning on the bass hits, each bolt coming out of the picture's clouds onto its
  skyline (the night's places are in `VIZ_STORM_SITES`, only ones that show on that screen's shape) and lighting the
  clouds round it (for photosensitivity the flashes are soft and capped: never more than one every
  1.5 s, eased in and out, at most a quarter of the way to white, and none at all with Reduce Motion on;
  *Rain*, *Lightning*, *How Often* and *Flash Brightness* in its settings); *Starfield* (on the TVs `static/vizstars.js`, WebGL: every star in one draw, 2026-12-19; `vizscene.js`'s where there's no WebGL), flying through streaking
  stars at one steady, fairly fast speed (*Speed* in its settings), each glowing gently with its own part of the
  spectrum; *Oscilloscope*, a
  glowing scope trace with phosphor trails as a line, a circle or a Lissajous figure (made from the
  music's levels, the same on every device, not the raw waveform); and *Lava Lamp*, slow blobs (a minute or two to rise and fall) rising,
  merging and splitting, swelling with the bass. And *Vaporwave* (`static/vizvapor.js`), pixel art with smooth
  neon over it, in four scenes: *Grid Mountains* (a striped sun setting behind jagged mountains, a neon grid floor
  rushing at you), *Sunset Drive* (down a neon road at night, palms going past, a purple ute ahead, its tail lights glowing),
  *Neon City* (a skyline going by over water, each building's windows lit and going along with it, mirrored in the water) and *Pastel Sea* (dusk over a
  calm sea, pink pixel clouds, the first stars, palms at the sides). It all rushes past faster as the music gets
  louder, and the neon flares a little on the beats (softly, the neon only). Its settings: *Scene* (one of them, or
  *Take Turns*, a new one every 3 minutes; the next-shape button goes on to the next), *Speed*, *Neon Flicker*,
  *Windows* (Neon City's windows: *Static*, each fixed to its building, or *Audio Spectrum* (*Like Bars* before 2026-12-02), lit from the bottom up by
  its part of the music, low notes on the left), *Car* (Sunset Drive's: *Purple Ute*, the user's pixel-art ute seen
  from behind, `static/ute-rear.png`, cut exactly from their sheet and lit for the scene (driving towards the sunset, its back in shadow, tinted by the dusk, a faint glow from the neon road, its tail lights bright),
  on every theme without a car of its own; *Classic*, the old plain car; or a theme's: *Link's Horse*, *Mammoth Tank*, *Mario's Kart*, *Santa's Sleigh*),
  *Theme Cars First* (on: a theme with its own car, Zelda's, C&C's, Mario's or Christmas's, drives that; off: always the car picked),
  *Stars* (and the odd shooting star) and *Scanlines* (off to
  start). The scene is laid out the same every time, so turning the phone or going full screen never brings new
  clouds or windows. With Reduce Motion on: half speed, no flare, no shooting stars. At Christmas (2026-12-02) each
  scene has its Christmas version, over whatever look is on: snow on Grid Mountains' peaks, a sleigh and reindeer crossing Sunset Drive's and Pastel Sea's sun now and then, the Grinch in Santa's hat and coat driving
  Santa's sleigh (seen from behind, two reindeer galloping ahead) in place of Sunset Drive's car (not with Mario's, Zelda's or C&C's own), Sunset Drive's palms
  swapped for fir trees with fairy lights and a star and snow on its skyline's roofs, a string of fairy lights
  wound round Pastel Sea's palms with baubles hanging from them, snow and fairy lights along Neon City's rooftops (Clock Town's and the C&C
  bases' too, found from the pictures' own top edges; the pictures themselves aren't changed; Clock Town also has
  evergreen garlands with twinkling fairy lights across its clock tower and its shops and stalls, kept inside their outlines: `townGarland`), and a Santa hat on every character (the Megazord, the Cyberdemon, Mario, Gotenks, Link and the rest:
  `HATS`, each placed by hand). It shows while the Christmas theme is on with its Shapes, unless *Christmas Versions*
  is off (one switch with Thunderstorm's, on both pages), or always with *Christmas* picked as a scene's look in the
  visualiser menu (*Plain* has none); coming or going, a dip to dark and back. *Psalms*
  (`static/vizpsalm.js`) is from Jesus and the Holy Bible, all drawn by hand in code, in six scenes: *The Good Shepherd* (Jesus himself on a hillside at golden hour, a lamb across
  his shoulders, his flock round him, the low sun behind him, his halo glowing with the bass and the beats), *Rose Window*
  (a cathedral's rose window, each ring of its glass lit by its own part of the music, coloured light falling to the
  floor with dust drifting in it), *The Star* (Bethlehem at night, the Star over the stable swelling with the bass,
  the wise men on their camels going along the far hills), *A New Song* (an illuminated page of Psalm 96 by
  candlelight, its gold glowing with the music and a sheen going over it on the beats, the chant notes on its staff
  rising and falling with the music), *The Covenant* (storm clouds parting, the dove with the olive leaf, the
  rainbow's seven colours each lit by its own part of the music, red the bass to violet the treble, the ark on the
  mountain) and *He Is Risen* (Easter sunrise, light coming from the empty tomb, the stone rolled away, the three
  crosses empty on the far hill, the sun rising slowly through the scene). Its settings: *Scene* (one of them, or
  *Take Turns*, a new one every 3 minutes; the next-shape button goes on to the next), *Speed*, *Glow On The Beat*
  (the light swelling softly on the beats, never a flash; none with Reduce Motion) and *Verses* (a short King James
  verse as each scene comes in, for about 12 seconds). Then *Flow*, shapes
  drawn from the music trailing through a moving picture that changes shape, motion and
  colours every 15–30 s and kicks on the beat (`static/vizflow.js`, WebGL). Its motions
  include a kaleidoscope, a lens, liquid, a butterfly twist, a mirror, a pinwheel, breathing
  (in and out with the bass), rain, wind and a galaxy; its shapes include a rose, a lissajous,
  an atom, a DNA helix, a heartbeat, a square tunnel, an infinity sign, a bloom, and space ones:
  Saturn with its rings, banded Jupiter with its Great Red Spot, a black hole and a spiral galaxy
  (each motion and shape can be held in its settings); now and then two shapes are
  drawn at once, but only pairs that suit each other: a shape in the middle (ring, flower, knot,
  three rings, hexagons, rose, atom, bloom) with a line across the screen (scope, mirrored scope,
  heartbeat), or the lightning orbs round a plain ring, flower or hexagons, and never two busy ones.
  The shapes that fill the screen (spiral, starburst, Lissajous, DNA helix, square tunnel, infinity)
  and the space ones are never paired. Never more than two at once: a second shape goes before the
  shape changes, and a change from one busy shape to another fades the first out before the next
  comes in (*A Second Shape* turns pairs off); a beat throws out sparks and flashes the colours; a new song's title and
  artist show low in the picture for a few seconds, with the song's cover above, then melt
  into it (*Time To Appear*, 0 to 30 s, *Fade In/Out Duration*, 0 to 6 s each way, and *Time On Screen
  Duration*, 0.5 to 30 s, in its settings; they run one after the other). *Hide When Song Info Shows*
  leaves them out of the picture while the song's details are showing in the full-screen corner
  (these timings are only Flow's own title in the picture, not the corner's). They show once each time a
  song plays: not again when the app comes back from the background, the page reloads, the TV's visualiser
  is opened again or Flow is switched away and back; the same song played again later (or on Repeat One)
  shows them again. They come in, and go the same way, with an effect picked at random for each song (never
  the same twice running), from those switched on under *Effects*: *Melt* (the flow's tear), *Ash* (crumbles into specks
  that drift away), *Digital Glitch* (blocks pop away, rows jolt, colours split), *Burn* (a glowing ragged
  edge) and *TV Static* (breaks up into snow, and tunes in out of it); all on to begin with, Melt with none on, and a
  plain fade with Reduce Motion on in the device's settings. Whole, between the fades, they're left sharp. Among its shapes, *Lightning orbs*: two glowing orbs circling each other, forked
  lightning arcing between them (more bolts the louder it is). In a theme (below) it takes the
  theme's colours (not turning round the colour wheel) and its shapes: a Christmas tree, star,
  snowflake, bauble and candy cane (and since 2 December a stocking, wreath, holly, mistletoe, gingerbread man, sleigh,
  reindeer and bell); a pumpkin, bat and ghost; an Easter egg and bunny; the
  Southern Cross and a boomerang; a waving flag and fireworks; a clock racing to midnight; a
  sugar skull and a marigold; an aura and an energy beam; a lightning bolt and five diamonds
  (*Theme shapes*: only those, or mixed with the rest).
  Since 10-11 December 2026 Flow also takes in G-Force's ideas, all drawn as StormAmp's own: about seventy more usual
  shapes (gears, a spirograph, spectrum walls and bars, Platonic solids, a disco ball, a harmonograph, a sunflower,
  a Sierpinski triangle and many more), twelve more kinds of motion (tiles, mosaic rings, a fractal, sand, a floor,
  a sphere, a waterfall and fountain, splitting...), and now and then a second motion in part of the picture (boxes,
  diamonds, a donut, a strip, a cone, flicking in rings), small particles (meteors, fireflies, raindrops, comets,
  paint splats, planets...), light layers (beams, lightning, a starfield, a turning sphere of dots), colours bending
  through the picture, and the song's cover drifting faintly through the trails once its title has gone. More title
  effects: *Shatter*, *Square Shatter*, *Fold*, *Swell*, *Unfurl*, *Beam* and *Flare*. *Off-Centre Scenes* often
  puts the motion's middle (and the usual shapes) to one side, in a corner or wandering; a theme's own shapes keep to
  the middle. Settings › Visualisers › Flow adds *Mood* (Any, Calm, Intense, Kaleidoscope, Fractal, Space,
  Infernal, Voltage), *Flash On The Beat* (Off, Gentle, Strong: eased in, at most about a third brighter and three
  times a second; but for Strong, brightness, line width and trails follow the song's loudness over a second or so, not
  each kick: `swell`, `tests/check_flow_pulse.py`, 20 December), *Background* (Glow, Deep Colour, Sky, Black or Any), *Light Layers*, *Light Backgrounds* (light
  palettes with dark lines), *How Often Two Motions*, *Particles Stay*, *Line Thickness*, *Title Size*, and a switch
  for each new part. Flow's *Colours* is called *Colour Mode* since 10 December. KISS faces, logos and theme shapes
  are still never bent, split or mirrored (`kissDraw`, the `bend` hold; `tests/check_kiss_faces.py`).
  *Which Second Shape*, *Which Particles*, *Which Two Motions*, *Which Light Layer* and *Which Colour Bend*
  (11 December, the user's, after G-Force's control panel) hold each part to one (`flow.shape2`, `part`, `split`,
  `light`, `bend`; -1 Any, None is its switch off). Flow's page of the visualiser menu ends in *Control Panel*
  (`vizpanel.js`): a small window over the picture, in full screen too (a sheet from the bottom on a phone), with a row
  for each part (shape, second shape, motion, Two Motions, colours, colour bend, particles, light layer, background,
  Mood): pick one, step with ‹ ›, *Hold* the one showing (*Let Change* lets it go), and what's showing under each;
  *Hold All*, *Let All Change* and *Copy What's Showing* (every part up now by name, with the theme, as text to paste:
  `VizPanel.report`, 20 December) at the foot (opened from *Open As Window*). The same rows but the shape are that
  page's pages too, A to Z, each Any, None and its choices (`vizPickFlowPanel`; both read `vizFlowPanelRows` in
  `vizpick.js`), and so aren't among Flow's other rows in the menu. They're the same settings, kept for the person.
  Waves has its own *Control Panel* too (later on 11 December, after WhiteCap's toolbar): Shape, Colour Scheme, Palette,
  Base Colour, Style, Scene Behind and Lines (`vizWavesPanelRows`; Style's and Scene Behind's None are `"off"` and -2),
  on Waves' menu page and as a window, the window made again for whichever one it's opened for. Each part's own change
  time (G-Force's per-layer slideshow): Settings › Flow and Waves › *Timing* (`shapeEvery`, `motionEvery`, `colourEvery`,
  `partEvery`, `sceneEvery`, seconds, 0 as *Change Every*). A part picked by hand comes in quickly (Flow 0.8 s, Waves
  1.2 s, `morphLen`), the usual ones slowly. Waves' usual pace since 21 December (after WhiteCap's own slideshow
  settings and 91 minutes of its footage): each part holds 27 to 33 seconds, counted from when its last change finished,
  then changes over 6 seconds (`hold`, `GLIDE` in `vizmesh.js`; shapes, colours and the scene behind each on its own).
  *Real-World Objects* (`waves.things`, `VIZ_FLOW_OFTEN`, Rarely to begin with; which ones: `VIZ_MESH_THINGS` in
  `vizset.js`) leaves the usual shapes' things out of most shuffled rounds, never a theme's own or a picked or ticked one. *Saved Looks In Turn* (`lookTurns`, minutes) shows each look kept in
  Saved Lists in turn, this device's own turns. Flow has an *In The Club* mood (`club`): quick, strobing, laser lights.
  Settings › Visualisers › General has *Sound Sensitivity* (`gain`, how strongly they all react, the TV too), *Show
  Names As They Change* (`showNames`: a part's name for a moment when Flow or Waves changes it, `.np-viz-cap`) and
  *Words Over The Visualiser* (`words`, 40 letters, shown with *Show The Words*, `wordsOn`; on the TV too). The
  menu's *Save A Picture* saves the visualiser as it is as a PNG (into Pictures in the phone app; your words aren't in it).
  As many usual shapes as G-Force and WhiteCap (12 December, the user's): Flow 200 (new 281-385, `GF_MORE`, the centred
  ones in `GF_MORE_MID`/CENTRES, the rest BUSY) and Waves 90 (new 226-266, `more3Ids`, solid 3D, four with their own
  gentle cameras), all our own drawings, none a double of another shape in the same visualiser. Waves has 290 since
  21 December: 20 more after watching WhiteCap (267-286, `more4Ids`: sound surfaces, rings and ribbons, some small and
  off to a side, some in two or three copies a moment apart by `rowPart`), then 30 more (287-316, `more5Ids`: fields that flare, swing, fold, step or ripple, rings that burst, spiral or petal, tunnels, pipes and arcs;
  the flat ones tipped towards you by `lean`/`LEAN5`), then 30 more again (317-346, `more6Ids`:
  lattices, pleats, steps, saddles, hoops, stars, lenses, fans, prisms, orbits, meridians, ladders; `LEAN6`), and 30 more
  (347-376, `more7Ids`: ripples, hills, wedges, fans, dishes, turning polygons, roses, cones, spirals,
  towers, fanned and paired planes, interference, swirls, a rope, an egg crate, tiers; `LEAN7`), and 30 more again
  (377-406, `more8Ids`: crowns, cups, boxes, puffs, beads, tubes, bowls, stars, cones, squares,
  canopies, pinwheels, tiles, orbits, scope curves, saddles, falls, columns, chains; `LEAN8`), and 30 more after a second hour of WhiteCap
  (407-436, `more9Ids`: a quarter dome, a W wall, a twin bulb, pointed and crossed ovals, stacked
  and fanned arcs, ramps, spirals, tunnels, columns, tilted rings, ribbons, walls, cone and sawtooth fields; `LEAN9`), and 30 more after a third hour (437-466, `more10Ids`, the last in
  `SHAPES`: torn, dimpled, spiked and twin globes, ruffs, frills, rays, mirrored bars, frames, blades, drapes, veils, a
  soft cube that squares and rounds again, tiles and fans; `LEAN10`; torn shapes hide points by the music's `shown`). A ticked list holds
  up to 500 now (`MAX_VIZ_LIST`, `tidy()`), since Flow has 408 shapes in all. The crosshairs particle
  sweeping about the screen is Command & Conquer's only, as its shape. And Flow keeps an eye on how full the picture
  is (16 x 9 points read back every 8th frame): more than a quarter bright, or a third bright on average, and the
  trails fade faster and the shapes dim till it's down again, so a kaleidoscope over a big shape no longer washes the
  whole screen near white (`fill()`, `tests/check_flow_panel.py`).
  Closer to G-Force again, where the sound draws a line and the motion makes the picture (20 December, the user's: "too many
  real world objects"): 22 more abstract shapes (386-407, `FORMS`: sound lines, orbits, loops and nets, never the same twice)
  and seven kinds of motion (`FAMS` 12-18: parting, rays, currents, eddies, pull, spiral stream, shear). On 21 December,
  after watching G-Force for half an hour, 20 more (408-427: copies of a small ring, square and zigzag waves, frames, stars,
  rings in space, arcs, wings, a helix, a lattice, wipers...), three motions (`FAMS` 19-21: drift, turning rings, orbit pull)
  and six colour maps (26-31, two banded, so a fading trail leaves rings of colour); a line that runs lengthways across a
  wide screen runs down an upright one. Then mirrors (`FAMS` 22-23, four-way and top and bottom, reflecting, so held off
  over theme shapes) and bead shapes (428-431), then 432-438 (funnel coil, four circles, bow ties, trefoil weave, capsule wave,
  crescents, split ring) and 439-447 (hex ring, ring stack, teardrop, diamond in a ring, slashes, streamers, pinched
  frame, horizon rays, bubble trail) and 448-454 (zigzag cross, ring of five, wave chain, hooks, triangle fan, twin
  boxes, target spots) and 455-466 (three spirals, gear, blade ring, double spiral, field lines, ringed planet,
  breaking wave, swept line, cusped star, spinning pyramid, stacked lines, quatrefoil) and, on 22 December, 467-476 (lightning
  rays, pinwheel, square chain, hatched wave, star polygon, spine, zigzag fans, tendrils, zigzag brackets, spoked wheel) and 477-512, from going back over the recordings a picture every 2 seconds (inner commas,
  pleated fold, yin yang, scope grid, slot star, celtic seal, gothic arches, threaded hoop, hooked cross, barbell wave, star of dials,
  book pages, trefoil sectors, cube cluster, lens cross, meridian globe, tumbling squares, tangent circles, rounding triangles, tri
  scope, overlapping squares, viewfinder corners, truncated cube, wave packet, bitten ring, trumpet bells, trapezoid chain, ornate
  frame, coil ring, hatched cross, key petals, notched rings, wave cross, triangle wheel, feather propeller, open arcs). Shapes get the levels eased (`lvS`: quick up, slower down) instead of raw,
  unless Flash On The Beat is Strong; a line can be drawn fainter (`fade()`), so rings and rows fade in and out. The abstract shapes
  (`airy()`) are drawn fine, the brightest winning instead of adding up (`EXT_blend_minmax`), so their trails can last and the
  colours show how old each part is; one melts into the next line by line, up to 9 s. `vizFlowKind` in `vizset.js` sorts the
  usual shapes into abstract, *Patterns And Solids* and *Real-World Objects*; Settings › Flow has how often each of the last
  two comes up (`flow.figures`, `flow.things`: As Often As The Rest, Less Often, Rarely, Never; objects Rarely to begin with,
  patterns as often, so nothing's gone). They go for the particles too, but not a theme's own shapes, nor any picked or ticked. *Theme Shapes In
  Flow* (`flow.themeObjects`) is the theme's: as *Theme Shapes* says, one now and then, or only its colours
  (`tests/check_flow_abstract.py`).
  Its motion is per second, so the same on any screen's frame rate. Its colours take turns
  (20–35 s each): one colour map's own colours, then rainbow (palettes cycling, the colour
  wheel turning faster with the music and spun on a beat, spread across the picture). Waves'
  colours are rainbows over a dark background. And *Waves*, a
  glowing wireframe mesh of the last moments of the music flowing back from you, morphing
  between a landscape, a tunnel, a globe, a ribbon, a vortex, a donut, a coil, a waterfall, a
  Möbius strip, a saddle, an ocean and four from space (any one can be held in its settings) as the
  camera turns round
  it, with trails and drifting colours (`static/vizmesh.js`, WebGL; the band drawings it shares
  with Flow are in `static/vizshapes.js`). The space ones are solid and in the round: *Saturn*,
  leaning, its belts and zones rippling and the hexagon storm over its north pole, inside the C,
  B and A rings with the Cassini division dark between them and the ball's shadow falling across
  them; *Jupiter*, turning, its belts and zones churning and the Great Red Spot coming round with
  it; a *black hole*, seen from near the level of its disc under its own slow camera, the dark
  event horizon inside a bright photon ring with the accretion disc whirling round it, brighter on
  the side coming towards us and bent up over the top of the hole behind it; and a *galaxy*, a bar
  across its glowing bulge, two arms winding out with dust lanes and knots of new stars along them.
  The rings and the disc widen and brighten with the bass. In a theme it takes the
  theme's colours under a sky of its own; at Christmas fairy lights chase along the mesh, and
  it has Christmas shapes: a tree, a star, a snowflake, a bauble, a candy cane, a bell, a present,
  a heart grown three sizes, and solid ones of a stocking, holly, mistletoe, a gingerbread man, a sleigh, a reindeer and a
  Santa hat, with a wreath in the round (`XMAS_MORE`, in `vizshapes.js`) (only those, mixed with the usual ones, or the usual ones only:
  *Theme Shapes*). A band's theme has its own: its pictures raised on a panel with the music
  flowing across it (KISS's five faces' paint and its logo; a broken hexagon, a winged mech and spray paint;
  a smoking gun, a heart in the sights and a heart shot through), and a hexagon tunnel (Linkin Park).
  Since 10-11 December 2026 Waves takes in WhiteCap's ideas, all StormAmp's own: a moving *Scene Behind* the mesh
  that changes now and then (a floor grid, spectrum bars, curtains, stained glass, plasma, warp speed, an aurora,
  bubbles, embers, gears, a city at night, clouds, seaweed and more: about forty), more shapes (a race track and a
  canyon the camera rides down, a wormhole, a dome, a double helix, a lotus, a radar, a seashell, an hourglass and
  more), *Flying Cameras* (now and then the camera swoops in and rolls), *Lines* (fewer lines, across or along
  only, dots, or dots and lines; thicker where the music's loud), more colour schemes (Ember Trail, White Peaks,
  Bands, Old Monitor, Pastels, Two Colours, and Ink On Paper with *Light Backgrounds* on), *Styles* (Fire, Club,
  Lava Lamp, Race Track, Under The Sea: the colours, scenes and shapes leaning one way for a minute or two), the
  song's title and cover once each play with one of six effects, and *Music Speed*. Waves' *Colours* is called
  *Colour Scheme* since 10 December. In the visualiser menu each visualiser's own drop-downs (Style, Scene, Lines,
  Mood, Background...) are listed in its page after its shapes or scenes, the same lists as Settings'; a Saved List
  keeps a Flow or Waves *look* (its motion or scene, colours, lines and Mood: **Save This Look As…**). Thunderstorm's
  pictures don't show in Flow or Waves (since 10 December).
  Last, *Pipes* (`static/vizpipes.js`, WebGL; our own take on the old 3D pipes screensavers): shiny pipes
  growing through a 3D grid, turning corners at ball joints, seen from one still angle; once a screen
  is full one pipe heads up, down, left or right into the next screen and the camera glides after it (never
  turning or lurching; with Reduce Motion it jumps instead), then that screen fills; the screen before stays, and
  the one before that fades to black and is then unloaded all at once, so it never stops or starts again on its
  own (*Colours*: any palette, or
  *Any (Changing)*: new colours for each screen). Louder music grows them faster, a bass beat makes some of them turn, and a strong one can
  branch a new pipe off. *Pipes At Once* and *Speed* in its settings; the next-shape button
  starts afresh. With Reduce Motion on it grows slower. *Maze* (`static/vizmaze.js`, 2026-12-05; our own take on the
  old first-person 3D maze screensavers, on the 2D canvas, so it runs wherever Bars does, the TVs included): a
  camera walks by itself through a maze made at random, straight along the corridors, a smooth quarter turn at
  corners and junctions and round at dead ends, exploring until it finds the way out (a glowing sunburst); then a
  dip to dark and a new maze (also after five minutes, on the next-shape button, and on a new *Maze Size*). It's a
  small chunky picture (at most 320 across; 208 on a TV) drawn up sharp. All of it is drawn in code, nobody's
  pictures: five looks (*Walls*: *Brick*, *Hedge*, *Stone*, *Tile*, *Wood*, each with its own floor and ceiling;
  *Take Turns* is a new one with each maze, never the same twice running; also under Maze in the visualiser
  menu) and the floating gems, stars, orbs, rings and notes (*Floating Objects*). *Colours*: *Both (Take Turns)*, the usual (while a theme's on, a maze in its colours, then one in the look's own), *By The Theme* (the
  theme's while one's on, else each look's own), *Own Colours*, or a palette. The music, gently: the light swells
  on the beats (*Light On The Beat*; eased in and out, at most 18% brighter, swells at least half a second
  apart, none with Reduce Motion), the walk is a little quicker when it's louder (the loudness smoothed, so the
  pace never stutters), and each floating thing swells with its own part of the spectrum. Walking into the pair
  of arrows turns the maze upside down until the next pair (*Upside-Down Flips*; never with Reduce Motion).
  *Overhead Map* (off to start with) shows the walls, where it's been, the way out and the walker in a corner.
  The one thing a theme adds (2026-12-05): with the Doom theme on (leading or mixed in with others, 2026-12-12:
  `VizTheme.ids()`) and its Shapes switch on, three or four
  demons from Vaporwave's sheet (`static/doom-demons.png`: Cyberdemon, Mancubus, Cacodemon) stand in each maze,
  and the status bar and pistol (`static/doom-hud.png`, cut from the owner's own screenshot) are drawn over the
  bottom, the map lifted clear of the bar; the face is mirrored every other three seconds so it looks both ways.
  While the bar shows there are no arrows and no flips, and an upside-down maze turns back (2026-12-10: the
  bar stays upright, so a flipped maze behind it looked like a fault).
  Both pictures are id Software's art: to be swapped before the code goes public.
  Theme pickups (2026-12-12, the owner's pictures): with Doom or Zelda in the mix (Shapes on), the floating things
  become that theme's pickups. Doom's (`static/doom-pickups.png`, the owner's sheet as it came, its cyan and teal
  see-through) lie on the floor, the animated ones (spheres, bonuses, armour, keys) going round their frames, still
  with Reduce Motion; Zelda's (`static/zelda-pickups.png`, cut from the owner's picture on its own pixel grid) float
  and bob. Both in the mix: every other thing each's. Doom's pickups are id Software's art too.
  `tests/check_vizmaze.py` checks it. *Aquarium* (`static/vizaqua.js`, 2026-12-26; after the old reef-tank
  screensavers): a reef tank seen straight on through the glass. The tank is one still photo-real picture
  (`static/aqua-reef.webp`: rock and coral heaped left and right, open water in the middle, gravel along the front) and the
  fish's looks come from a sheet of ten reef fish, a lionfish and a butterflyfish among them (`static/aqua-fish.webp`); both were made for StormAmp with an image
  generator, nobody's screenshots or models. Each fish is a solid 3D body made from its picture: as thick at each point as
  that is far in from the outline, so full in the middle and thin at the fins, the picture on both sides. They swim where
  they like, near the glass or far back, turning gently (head on only in a turn), swaying side to side, most at the tail;
  all but the nearest pass behind the reef (`static/aqua-reef-mask.png`: where the reef is), the far ones hazier, and only
  one at a time heads out of sight. A clownfish pair
  stays at the anemone, and a dense column of bubbles rises from the rock. Drawn with WebGL; without it the same bodies in
  the same poses are worked out in the page (`softDraw`), within a few milliseconds a frame: on a slow device the fish
  take turns at being drawn afresh, moving all the while. The music, gently: the fish swim a little quicker when it's
  louder (smoothed over a second or two), one or two dart ahead on a beat, the bubbles come faster; with *Light Rays* on,
  soft beams and ripples on the gravel brighten with the levels and swell a little on beats, never a flash, none with
  Reduce Motion. Settings under Aquarium: *Fish* (Few, the usual: three; Some; Lots), *Speed*, *Follow The Music*,
  *Bubbles*, *Light Rays* and *Themes* (a holiday's or song's theme over the tank), those two off to start with; the
  next-shape button brings a new set of fish through a dip to dark. Lite (vizqual.js's lower levels) has plainer bodies
  and fewer bubbles. On an upright screen the tank keeps its foot and left heap, the water carried on above.
  *Scene* picks *Coral Reef* (that), *Deep Blue Reef*, *Turquoise Reef*, *Sunken City* or *Take Turns* (the next one every
  three minutes, and on the next-shape button), also in the visualiser menu. The two other reefs are the same tank with
  their own picture, water colour and first three fish (`static/aqua-blue.webp` and `static/aqua-turq.webp`, each with a
  `-mask.png`; the blue one's arch is see-through, fish behind it showing in it), made for StormAmp too. Sunken City: an art deco city on the sea floor through a dark window
  frame, in two pictures (`static/aqua-city-far.webp`, and the near buildings on their own, `static/aqua-city-near.webp`), with
  the life passing between them: schools of dozens of little fish turning as one (drawing together a little on beats), an
  octopus, and a whale, a shark, a grouper, a barracuda and a turtle crossing far off, 3D bodies made as the fish are
  (`static/aqua-life.webp`). Its buildings, signs and animals are StormAmp's own.
  `tests/check_vizaqua.py` checks it.
  *Neon Slice* (`static/vizslice.js`, 2026-12-26; StormAmp's own take on the VR rhythm-slicing games, no game's names,
  markings or art): a dark neon stage running away from the viewer, glowing cubes (each with a plain diamond) flying in
  on the beat, a warm blade on the left and a cool one on the right each cutting the cubes of its colour as they arrive;
  the halves (the cube really cut in two, the cut face glowing) tumble away with sparks. In time: the beats are followed as
  a steady tick (the time between them learned, a missed beat carried), and a cube set off on one tick arrives on a
  later one, so the cuts land on the beat while the tempo holds (a gap of two or three beats counts as that many). Normal:
  a cube on every beat, now and then a pair; *Calm* every other beat; *Busy* more pairs and one on the half beat when
  it's loud. The arms move like a player's: the hand reaches toward each cube while the wrist winds up and swings
  through and past it, then goes back loosely to a ready pose that varies; between cuts they wobble a little and shift
  now and then (none of that with Reduce Motion). The cubes come down one track, its edges in the blades' colours; the
  lasers point up, never across it. *Stage*: *Light Tunnel* (frames coming by), *Pillar
  Hall*, *Open Arena* (a ring far off lit by the levels, sweeping lasers) or *Take Turns* (the usual: a new one every four
  minutes and on the next-shape button), also in the visualiser menu. *Colours* (By The Theme, else Ember And Ice; or
  Rose And Mint, Gold And Violet, Lime And Magenta), *Cubes* (Calm, Normal, Busy), *Speed* (they still arrive on the
  beat) and *Follow The Music*. The lights swell at most 22% on a beat, eased in over a quarter second, at least 400 ms
  apart; with Reduce Motion none, no sparks, slower cubes. Plain 2D canvas, no shadows or filters, glows from small
  pictures made once; lite draws about 40% less (fewer frames, lasers and sparks, no blade trails). On an upright screen
  the stage is taller. It's in `viz.html` too, so StormLight's big screen can show it. `tests/check_vizslice.py` checks it.
  *Bouncing Logo* (`static/vizbounce.js`, 2026-12-26; after the old DVD players'
  screensaver): a logo drifting at 45 degrees on black, bouncing off the edges, a new soft colour each time it touches a
  wall (its hue at least 60 degrees from the last). Its size and speed follow the reference video (about 17.5% of a 16:9
  screen's width, about a sixth of the width a second). *Logo*: *DVD Video* (the usual), *DVD Audio*, *Blu-ray Disc*,
  *Compact Disc* (white-on-clear pictures, `static/bounce-dvd.png`, `bounce-dvdaudio.png`, `bounce-bluray.png`, `bounce-cd.png`, tinted as it goes),
  *Windows 95 With Name* (`bounce-windows95.png`), *Windows 98* (`bounce-windows.png`: the flag, its panes blank),
  *Windows 98 With Name* (`bounce-windows98.png`), *Windows XP* and *Windows XP With Name* (`bounce-windowsxp-flag.png`,
  `bounce-windowsxp.png`), *Enron* (`bounce-enron.png`), *Apple* (`bounce-apple.png`; those logos are all their owners' trademarks), *StormAmp* (drawn from `tools/logo-mark.svg`, the bolt a lighter shade) or *Take Turns*
  (the next one at the first wall after a minute); the next-shape button goes on to the next logo. Into a corner exactly:
  its colour glides round the colours for a few seconds while soft rings and sparks spread from the corner
  (*Corner Celebration*; never a flash). The music only quickens it a little, at most 30%, eased over a couple of seconds;
  nothing on the beats. With Reduce Motion on, half the speed and just the colour glide. *Size*, *Speed* and *Follow The
  Music* too. One small picture a frame, so it runs as it is on phones and TVs. `tests/check_vizbounce.py` checks it.
  *Star Gazer* (`static/vizgazer.js`, WebGL, 2026-12-19): the night sky as a
  timelapse filmed overnight, at the pace of one: the whole sky turns slowly round its pole over a landscape that
  stays still, with the Milky Way, the Magellanic Clouds and small shooting stars (short and thin, with a fading tail,
  never two within 4 seconds). The brightest 150 or so stars are the real ones, placed from memory (so about right,
  not a star chart); the other 14,000 (6,400 on a weak device) are made up, thicker towards the Milky Way, and all
  drawn in one go. *Sky*: *Southern Sky* (the Southern Cross, as from Brisbane) or *Northern Sky* (the Plough).
  *Looking*: *East, Stars Rising* (the usual), *West, Stars Setting* or *Toward The Pole* (they wheel round one point).
  *Landscape*: *Hills And Gum Tree*, *Mountains* or *None*. *Night*: *Deep Night*, or *Dusk To Dawn* (the last light
  fades, the first grows, about 7 minutes round). *Camera*: *Still* (the usual: only the
  sky moves) or *Slow Pan* (the view drifts from side to side too). *Speed*, *Shooting Stars* (all the way down: none), *Twinkle*,
  *Milky Way* and *Follow The Music* (the stars brighten a little, slowly: never a flash). With Reduce Motion on it
  turns at a third of the speed with no pan and no twinkle. A theme's effects (Christmas's snow, flyers and
  the rest) aren't drawn over it. There's nothing to step to, so it has no next-shape
  button. `tests/check_vizgazer.py` checks it. Flow, Waves, Pipes and Star Gazer
  need WebGL; where there's none, Bars shows instead. Themes don't add their shapes to Pipes or the scenes,
  only their colours (where a scene uses a palette) and effects. Vaporwave is the one exception: with a theme's
  Shapes on, its scenes take that theme's own pieces (Doom's hellscape and demons, Mario, the Power Rangers'
  zords and Morphin Grid, Dragon Ball Z, Zelda's Triforce, castle and Clock Town, Halo's ring, Command &
  Conquer's bases and ships, the Christian theme's cross and dove). What's New lists each as it was added.
  **Themes** (`static/viztheme.js`): Christmas (1–25 December), New Year (26 December to 8
  January), Australia Day, Easter, July 4th, Halloween and the Day of the Dead (a week either
  side of each), and some just for fun: Dragon Ball Z (its colours and energy, and StormAmp's own simple drawings:
  a four-star dragon ball, a spirit bomb, a round space pod, a time machine and the Majin M; on Waves the
  spirit bomb and pod are whole 3D shapes), Halo (a ring world: on Waves one large, thin ring in 3D with its own camera, slow and calm
  over 90 s: close in on the band curving away into the sky, easing back to the whole ring hanging at an angle and in again,
  never still (the camera swaying gently and the ring turning slowly round); behind it a soft sun glow, the edge of a planet below and faint stars, no pulse rings; on Flow the ring turning, and arching up from the horizon;
  no characters or logos), Power Rangers
  (its colours and energy: no characters or logos), and Zelda (forest green, blue and gold; Flow's shapes are
  simple drawings of its things, StormAmp's own: three golden triangles, a sword, a shield,
  six medallions and two crossed keys). Christmas's Flow shapes also include a present, a stack
  of presents, and some Grinch-ish ones: a heart growing three sizes and bursting its frame, a
  Santa hat, and a crooked storybook-town tree.
  On Waves most themes also have solid 3D things, StormAmp's own models, turning with the camera and
  swelling with the music: a dragon ball and a sky serpent (Dragon Ball Z), three golden triangles, a
  sword, a knight's shield, three long six-sided gems (Zelda), the plumbob (The Sims), a jack-o'-lantern, an egg, a present, a
  heart with two round lobes and a sharp point, beating as a whole (Bullet For My Valentine), and solid versions of the KISS logo, Linkin Park's broken hexagons,
  Disturbed's Believe symbol, Silversun Pickups' plane and their winged giraffe (traced from the Giraffe tour
  tee's art: its outlines, the wings' feather bars too, made solid as the White Pony is). (No characters.)
  In Flow a theme's own pictures (any theme's: a tree, a pumpkin, a face, the gun...) are shown on
  their own, one at a time: no second shape with one, and the last gone before the next comes
  in (the theme's smaller effects carry on over it; the usual shapes can still share the screen).
  Nor are they ever mirrored or folded by the kaleidoscope: while one is coming in, showing or its
  trails are still fading, those two motions are held off (and not picked), so it's always seen
  once, the right way round; the usual shapes keep them. They move more, by kind (*Theme Shape
  Motion*: *Off*, *Gentle*, *Lively*, the default, or *Wild*): faces and masks wander round the screen,
  rocking and nodding on the bass; logos drift a little and rock gently, staying big and readable;
  objects (instruments, swords, hammers, coins, stars, bats, pumpkins, ships...) pulse with the beat
  and throw out a burst of light from behind them, rays round their outline and a ring of it going
  out on each beat, the object itself left whole. All of it moves, turns or grows a shape evenly as
  a whole, never bending it, so traced outlines and the KISS faces keep their exact shape, and they
  stay upright and on the screen. Scenes (trees, the castle, the brick wall, towers, tunnels) stay as
  they were.
  **Band themes**: KISS (also its members' own songs), Linkin Park, Bullet For My Valentine, Deftones and Disturbed,
  each *When they're playing* (the default: on while a song of theirs plays, by the song's artist
  or album artist, collaborations too, like "Linkin Park & Jay-Z"; it beats any other theme
  on, and *When Both Apply* chooses whether a holiday in season is mixed in, takes turns,
  or gives way: *Mix Them*, *Take Turns*, *Song's Theme Wins* or *Holiday Wins*), *Always* or *Off*. Their colours, Flow shapes and effects are StormAmp's own simple
  drawings, no logos: KISS's five faces' paint, outlined (the Starchild's star, the Demon's
  wings, the Spaceman's mask and filled lips, the Catman's patches, nose and whiskers, and
  Eric Carr's Fox mask), each moved only as a whole, never bent, and the KISS logo, black, silver and fire, silver stars and stage flames
  shooting up on a strong beat; Linkin Park's broken hexagon, a candle (only now and then), *Reanimation*'s winged
  mech (blade wings spreading with the music, crested helmet, arm cannon, spear and pennant) and
  honeycomb (cells as big as their part of the music), and *Meteora*'s graffiti (a spray can
  spraying the band's stencil logo on, piece by piece, then the paint dripping), the albums' colours in turn (Hybrid Theory, Reanimation, Meteora, From Zero:
  a minute each, blended from one to the next), ash falling and glitching bars on a strong beat; Bullet For My Valentine's pistol as inlaid on a guitar's fretboard (firing now and then and kicking up, its
  smoke winding up from it, swaying, drawn on as it rises, its curls unfurling with the music, then going again from the bottom up, the curls curling back in), a heart in
  the sights and a heart shot through (cracks running out, then sealing again; no bullets on screen; in Waves both hearts
  rounded and solid, the sight and the cracks on them), blood and gunmetal, smoke and a red pulse on a strong beat.
  Three Days Grace: the band's logos held still (the 2003 badge, the blackletter wordmark, the 2018 and 2024 wordmarks),
  *One-X*'s paper chain, and StormAmp's own drawings after the albums: *Outsider*'s four arrows pointing out like a d-pad
  (the black three pushing out on the beat, the worn white one, the outsider, moving on its own) and *Transit of Venus*'
  sun with Venus crossing it slowly, about 40 seconds a crossing, only ever seen against the sun. In Waves each of these is solid, its outlines standing out in depth, never a flat drawing.
  Deftones: *White Pony*'s pony (still, as on the cover, its tail swishing with the music),
  *Private Music*'s snake coiled over the whole screen as on the cover (slithering, tongue flicking
  with the bass), *Diamond Eyes*' owl (wings raised,
  beating slowly, bending at the wrist, its eyes glinting on a big beat) and the self-titled album's skull (its jaw dropping
  with the bass); their albums' colours in turn
  (Adrenaline to Private Music, a minute each), soft bokeh lights glowing on a strong beat.
  Disturbed: the *Believe* symbol as on the cover (the ring, the pentagram in doubled bands, the crescent
  horns, the cross in the middle), pulsing with the bass, and The Guy (as on *Ten Thousand Fists*, just what glows in his hood: slit
  eyes, a wide grin of clenched teeth parting with it); red and silver, then
  *Indestructible*'s and *Asylum*'s colours; embers rising and a fire glow on a strong beat.
  Silversun Pickups: their 2026 tour tees (StormAmp's own drawings after them, no logo or lettering): the
  *Tenterhooks* tee's plane seen from above (banking, its propeller turning with the music) and an op-art tunnel
  of warped checks rushing out, and the Giraffe tee's giraffe with wings (traced from the tee's art,
  held whole); the Tenterhooks tee's hot pink, electric blue and acid green, then the Giraffe tee's gold on
  charcoal, a minute each; gold glitter drifting down, a plane crossing now and then trailing contrails, and
  op-art rings rushing out on a strong beat.
  Each has a switch, *In season* (the holidays' default: on
  in their dates, by the device's clock; Christmas and Halloween also while a song of theirs plays),
  with each holiday's season set as days before and after its day (*Christmas: days* and so on, 0 to 120;
  the defaults keep the old dates: Christmas 24 before 25 December and 0 after, so 1 to 25 December; New Year 6
  and 7 round 1 January; Day of the Dead 7 and 8 round 1 November; the rest a week either side; the dates shown
  update as they change),
  *Always* or *Off*. The fun ones (Dragon Ball Z, Power Rangers, Zelda, The Sims, Halo and the ones below) are on *When its music
  plays* by default, as the bands' are: found in the song's title, album or artist (the
  soundtracks, theme songs, covers: "Gerudo Valley (Zelda)", *The Best of Power Rangers*, Bruce
  Faulconer's DBZ music, and Friedrich Habetler's covers but for his Avengers and My Hero
  Academia ones), or *Always* or *Off*. A band's song beats a soundtrack's or a carol's.
  The Sims: plumbob green, a plumbob (StormAmp's own drawing of the green diamond) turning and bobbing in Flow,
  Build mode's grid with its walls rising with the music, the plumbob and five little ones raised on Waves;
  over them all the plumbob floating at the top, its facets catching the light, green sparkles rising, and
  little diamonds flying out on a strong beat (on with *The Sims* soundtracks, Simlish, Jerry Martin).
  Grand Theft Auto (`gta`, 2026-12-01): Vice City neon (purple, pink, teal and gold); pink and teal neon glowing up
  from the bottom with glints twinkling over it, and the wanted level's five stars at the top right, one more lit
  (flashing) on each strong beat and one lost every 4 seconds without one; Thunderstorm's *Ocean View Hotel*. The
  usual Flow and Waves shapes for now (no logo of its own yet). On with the games' soundtracks and radio stations, by
  album or title (Grand Theft Auto, GTA, Vice City, San Andreas, Liberty City, Los Santos, Flash FM, Wave 103, V-Rock...).
  Harry Potter (`hp`, 2026-12-03): Great Hall gold (deep red, gold and candle cream); the Great Hall's candles floating
  and bobbing, their flames flickering, and gold sparks flying out on each strong beat; Thunderstorm's *Hogwarts*
  (in its own page under Movies). The usual Flow and Waves shapes for now. On with the films' and games'
  music, by title or album (Harry Potter, Hogwarts, Hedwig's Theme, Quidditch, Fantastic Beasts, the films' names...).
  Code Geass (`codegeass`, 2026-12-04, under Anime): Zero's violet (night, violet, the Geass's red, gold); red and violet
  motes drifting up, and the Geass sigil, the red bird, flaring in the sky on a strong beat; Thunderstorm's *Damocles
  Fortress*, *Guren vs Lancelot*, *Gawain* and *Zero on the Gawain*. The usual Flow and Waves shapes. On with music
  named for the show (Code Geass, Lelouch, Zero Requiem, Britannian, Knightmare Frame) or by Kotaro Nakagawa or
  Hitomi Kuroishi.
  Gundam (`gundam`, 2026-12-04, under Anime): RX-78 colours (the Gundam's blue, red, yellow and white); pale motes
  twinkling, and a beam rifle's pink shot streaking across on a strong beat; Thunderstorm's *Char and the Red Zaku*,
  *Amuro and the Gundam* and *08th MS Team*. The usual Flow and Waves shapes. On with music named for the shows (Gundam,
  Mobile Suit, Zeon, Amuro, Char Aznable, Char's Counterattack, Zaku, The 08th MS Team). Dragon Ball Z is under Anime
  too (2026-12-04).
  Yu-Gi-Oh! (`yugioh`, 2026-12-05, under Anime): Millennium gold (night, the Shadow Realm's violet, the Puzzle's gold);
  gold and violet motes drifting up, and a Duel Monsters card rising into the sky and turning over on a strong beat;
  Thunderstorm's *Yugi and Slifer*, *Kaiba and Obelisk*, *Marik and Ra*, *Joey and Red-Eyes*, *Kaiba and the
  Blue-Eyes*, *Yugi and the Dark Magician* and *Yugi and the Magician Trio*. The usual Flow and Waves shapes. On with music named for the show
  (Yu-Gi-Oh!, Duel Monsters, Seto Kaiba, Millennium Puzzle, Blue-Eyes White Dragon, Dark Magician, Exodia, It's Time
  to Duel).
  Freddy vs Jason (`fvj`, 2026-12-03, under Movies): Elm Street red (night, the sweater's red and green, the fire);
  the boiler room's embers rising and flickering, and Freddy's claw slashing four red, steel-edged cuts on a strong
  beat; Thunderstorm's *Freddy vs Jason 1* to *4* (which show with Halloween too). The usual Flow and Waves shapes.
  On with music named for the films (Freddy vs Jason, A Nightmare on Elm Street, Friday the 13th, Freddy Krueger,
  Jason Voorhees, Camp Crystal Lake).
  Fourth Wing (`fourthwing`, 2026-12-03, under its own group, Books): riders' black (black, violet and gold); dragons
  gliding across the sky, wings beating, and Violet's violet-white lightning forking down on a hard beat;
  Thunderstorm's *Fourth Wing Dragons*. The usual Flow and Waves shapes. On with music named for the books, by title,
  album or artist (Fourth Wing, Iron Flame, Onyx Storm, Basgiath, Rebecca Yarros, Tairn, Andarna), and with the books
  themselves in Books, by those or their series (The Empyrean).
  **More themes** (`viztheme.js` has them all; each with its colours, StormAmp's own shapes and
  effects, no characters or logos): holidays *Valentine's Day* (14 February, from 2 days before),
  *St Patrick's Day* (17 March, from the day before) and *ANZAC Day* (25 April: calm whatever the music,
  and never sharing the screen with another theme; also while *I Was Only 19* or *A Walk in the Light
  Green* plays); for their music, *Mario*, *Everlong (SM64)* (Everlong with the Super Mario 64
  soundfont: Mario's and the Foo Fighters' together), *Top Gun* (Danger Zone, and the Top Gun albums),
  *Pokémon*, *Sonic*, *Doom*, *Star Wars*, *Command & Conquer* (its albums, Frank Klepacki's, Hell
  March; its Tiberium and laser are left off *Thunderstorm*, and off Vaporwave while it shows the theme's own scenes), *Marvel* (Fight as One, the MCU's soundtracks, Awesome Mixes, not a song that only
  shares a word with a film; Iron Man's, Captain America's, Thor's and the Gauntlet's colours) and *Shooting Stars* (Bag Raiders', its remixes too);
  bands *Three Days Grace*, *Metallica*, *Pink Floyd* (its members' own songs too), *AC/DC* and *Foo
  Fighters*. A song's theme during a holiday's season shows both: the song's leading, the holiday's
  effects over it, their colours a minute each. While
  one's on, all the visualisers take its colours, and its effects float over them on a layer
  of their own: snow (blown about on a beat), bats and embers, Easter eggs, the Southern
  Cross, twinkling stars, confetti, papel picado bunting and marigold petals, rising energy
  with a ring of power on a strong beat, coloured lightning, golden triangles and fairies'
  glows (the six medallions' colours bursting out on a strong beat, now and then three
  triangles coming together); fireworks on strong beats at New
  Year, Australia Day and July 4th. Several on at once take turns, 3 minutes each (Halloween
  and the Day of the Dead overlap). The TVs draw fewer of the effects, at fewer pixels. In a
  browser it listens through Web Audio, from the first time it's shown until the page is
  reloaded; not like that in phones' browsers, where that can stop music on the lock screen.
  There, *Settings › Look › Visualiser on this phone (experimental)* (on unless turned off) lets it show for songs
  playing from a copy on the phone (downloaded, or kept ahead): the copy is decoded (32 kHz
  mono, once a song) and measured where the player has got to, as Web Audio's analyser would,
  so the music never goes through Web Audio. A library song that's streaming (the first of a
  queue, before any are kept ahead) is fetched once more for it as a 128 kbps MP3, only while
  it shows (and only while it shows: never with Now Playing closed or the phone locked). The
  player tells Safari it plays music (`navigator.audioSession.type = "playback"`), as otherwise the
  decoding can make iOS stop the music on the lock screen. Tidal songs, books, and songs not
  on the phone while offline show the art.
  In the Android app the app's player measures it (`Spectrum.kt`). Music on another player
  shows the art.
  **Full screen** (the button beside the visualiser's, at the top): the visualiser over
  everything (the whole monitor in a browser and in the Windows app, which has F11 and a Full Screen button
  for all of StormAmp too: windows/README.md), with the song small in the bottom-left corner (its cover, title, artist and
  album). *Settings › Visualisers › General › Song Info In Full Screen*: *Always Show* (the
  default: it stays, whatever happens), *Show At Start Of New Song* (for *How Long It Shows*, 1 to
  30 s, 5 by default, as each song starts and as full screen opens) or *Always Hide*. A tap always
  shows it for *How Long It Shows*. The buttons still go when the pointer's still; that timer
  doesn't touch the song. **A tap while they show puts everything away** (2026-12-19: the buttons, the playback
  controls, the song whatever its setting, the names), till the next tap brings it all back (`toggleAll` in `viz.js`;
  `tests/check_viztap.py`). Tapped away, a new song doesn't bring it back (but in *Show At Start Of New Song*), the mouse
  moving shows only the buttons, and a swipe shows nothing. *Adjust Picture* or the Control Panel open: a tap on the
  picture shuts that first. With the buttons (a tap or the mouse moving shows them): the song's seek bar with its times, and
  Previous, Play / Pause and Next (2026-12-01, `fullctl.js`: the player bar's own kinds, `.js-seek` and `.js-play`,
  wired by `ppeControlsAdded` in `player.js`, so they work as the bar's do, "Back to…" too). Dragging the seek bar
  isn't a swipe, and pressing them isn't a tap. A long press opens the settings and isn't a tap, nor is a swipe
  (`vizInfoUntil` in `vizset.js`, shared with the TV; `tests/check_vizinfo.py`). A swipe left goes to the next song and a
  swipe right to the one before; the arrows at the bottom right (or ← →) go through the
  visualisers, round and round; a swipe down, Esc, the button in the corner or Android's back
  button leave it, back to the screen it was opened over. The swipe down follows the finger once
  it's gone more than 10 px, mostly downward; let go past 80 px (or on a quick flick down past 30 px)
  and it slides away and closes, else it springs back (flicked back up, it stays). A swipe up or
  slanted does nothing, and any finger or mouse that moved isn't a tap (`vizSwipe`, `vizDragStarts`,
  `vizDragShuts` in `viz.js`; `tests/check_vizswipe.py`). What slides is the layer inside it
  (`.vf-in`): in the screen's own full screen (the Android app, most browsers) the browser won't
  move the full-screen element itself, and there the space it uncovers is black, not Now Playing. Where it can, the screen's own full screen (in the Android app through
  the WebView's, as videos: either way up, as the phone's held, and right into the camera's
  corner), else over the whole window.
  **Theme settings** (*Settings › Look › Visualisers › Theme Settings*): **Showing Now** names the theme on and says why
  (the song's artist or book's author, a match on the song or book, in season, or set to Always) and how themes are sharing the screen, and it stays
  up to date while open. *Match Themes To Songs* and *Holiday Themes* turn each kind on or off. *When Both Apply* covers a
  holiday alongside the song's theme or a theme set to Always: *Mix Them* (both themes' shapes and effects, colours
  swapping each minute), *Take Turns* (3 minutes each, starting on the song's), *Song's Theme Wins* or *Holiday Wins*. ANZAC
  Day always shows alone. *Theme Colours*, *Theme Shapes* and *Theme Effects* choose what a theme changes; *Theme Shapes* is one setting for Flow and Waves both (the theme's shapes only, mixed with the usual ones, or the usual ones only), in Themes and above the themes on the visualiser menu's *Theme* page (`themeShapes`; each had its own before 11 December, carried over). What you pick
  for a visualiser always shows, whatever theme is on (2026-12-01): a Flow or Waves shape, a Vaporwave scene or look, a
  Thunderstorm picture, and a colour. Each visualiser's *Colour* (Flow's and Waves' *Palette*; in the visualiser menu too, for the one showing) has *By The Theme* as the
  usual, the theme's colours while one's on and the visualiser's own otherwise (`theme:<palette>`, `VIZ_COLOUR_USUAL`,
  `VizPal.at`); one picked keeps its own. Settings left on the old usual colour moved to *By The Theme* once (`colV`). *Show Theme Name* shows its name for a moment on the visualiser when it
  changes. These are each person's and reach every device, the TVs included.
  **Visualiser settings** (*Settings › Look › Visualisers*, or right-click / long-press a
  visualiser, on the iPhone too; `static/vizset.js`, each person's, on the server and kept on each device): how often Flow and Waves change (or
  never), *Default Visualiser* (the one to start on after a full restart of the app, or *Last Used*), beat
  sensitivity and *Next Look*; *Visualisers To Show*, a switch for each visualiser (made from `VIZ_STYLES`, so a new
  one gets its own, on): one turned off isn't in the visualiser menu or *Default Visualiser*, and taps, *Next* and
  *Previous Visualiser* and a TV's OK pass it over; if it was showing, the next one on takes its place. At least one
  always stays on (the last switch says why and won't turn off). Above them, *Christian Visualisers And Themes*
  (2026-12-01; off unless turned on, each person's, `VizCfg.c.christian`, `vizHolyOn`/`vizHolyHid`): off, everything
  Christian (not Christmas) is nowhere to be seen, as if it weren't there: Psalms (not in the menu, the switches, *Edit
  Settings For* or *Default Visualiser*, and passed over on a TV), the Christian theme (never on by song, ticked or in
  *Settings › Themes*), its Holy Light colours (one already picked shows as the accent colour), Vaporwave's Christian
  look (one held: by the theme) and Flow's Christian shapes (one held: changing). *Edit Settings For* then shows one visualiser's settings at a time: Bars' colour (one of some 90
  palettes: accent, rainbow, sunset, ocean, fire, lava, ice, neon, synthwave, forest, toxic,
  candy, gold, red and blue; each theme's own, and some albums' (Linkin Park's, Deftones', Disturbed's...);
  a green-amber-red level meter, white and eight single colours: `VIZ_PALETTES` in `vizset.js`),
  whether the colours run across the bars or up them, effect and its speed, blocks, glow,
  peaks and reflection; Spikes', Mist's and Fire's colours (the same palettes),
  Spikes' trails; Flow's colours (alternating, palette or rainbow), palette, motion and shape
  (any, or held to one), speed, trails, brightness, saturation, colour speed (at 0 a palette
  shows its own colours), and song titles, album cover, sparks and a second shape on or off, the title's
  effects (Melt, Ash, Digital Glitch, Burn, TV Static) each on or off,
  and *Theme shapes* (only, mixed or none);
  Waves' colours (seven spreads, among them one colour), palette (the rainbow's hues from a
  base colour, or one of the palettes above, its colours flowing over the mesh), base colour, shape, camera speed,
  trails, background, brightness, saturation, colour speed and Christmas shapes; the themes'
  switches, and which is on now. (Christmas used to be Flow's and Waves' own switches: one
  that was on becomes Christmas *Always*.) (Scope, the waveform, was removed in Nov 2026; one
  that was picked shows Bars.) Changes show at once;
  *Back to the defaults* resets them.
- **Gapless and crossfade**: the next track is loaded while the current one plays, so it
  starts the moment the current one ends. *Settings* (⚙ at the top, or on Now Playing)
  sets a crossfade of up to 12 s. By default there's never a crossfade between consecutive
  tracks of the same album, so live and continuous albums play straight through.
- **Loudness levelling** from Plex's own analysis (every track Plex has analysed), off until
  you choose it in *Settings*. Automatic uses album levels when you play through an album (its quiet tracks stay quiet) and track
  levels otherwise; or always Track, always Album, or Off. Levelling only turns tracks down
  (by about 7 dB on average), so you may want the volume higher. Tracks Plex hasn't
  analysed are turned down by 7 dB too.
- **Plex dashboard and Tautulli**: like Plexamp, each device reports what it's playing to
  Plex (every 10 s and on every change), so it's listed under Now Playing as e.g. "Brave on
  Android" (product "StormAmp"), and Tautulli records it.
- **Play counts**: a track counts as played once it's past halfway, as in Plexamp. Plex
  counts it from the Now Playing report, which updates its play count and Recently Played
  (Plex also sets "last played" from about 45%). Each play is its own session, so
  repeating a track counts again. Offline, or if the report fails, the app counts it itself
  and sends offline plays when the server is reachable again. *Report to Plex* in Player
  settings turns off both Now Playing and play counts.
- Files are sent straight from disk (FLAC, MP3, AAC, FLAC-in-M4A, Ogg, WAV). The few formats
  browsers can't play (ALAC, E-AC-3, ADPCM WAV, MP2; about 250 tracks) are converted to MP3
  by Plex on the fly. Seeking works for those too (the conversion restarts at the new
  position, so it takes a moment longer), but they don't crossfade or start gaplessly.
- **Streaming quality** (*Settings*): original files (the default), or Plex's MP3 conversion
  to use less data, by default only on mobile data (a browser can only tell on Android; the
  app always can), at 320, 256, 192, 128 or 96 kbps, as Plexamp offers. Plex only takes the
  bitrate when it's first asked for its decision on the same session (as Plexamp does:
  `plex.transcode_mp3`); its MP3s are variable bitrate, so the size varies with the music
  (a loud FLAC came to about 275, 250, 165, 135 and 115 kbps). A FLAC is about 1,000 kbps.
  Each bitrate's conversions are kept apart. In a browser the MP3 plays as it's converted
  (seeking restarts it, as above); the Android app plays the whole conversion, which the
  server keeps in `cache\converted` (up to 2 GB) with a seek table so the app can seek in it.
  A track's first conversion takes a few seconds (the next tracks are converted ahead while
  they're kept ahead); tracks over 15 minutes stream as they're converted instead, so in the
  app they can't be seeked the first time. Downloaded tracks always play from the device.
- **Fragmented MP4s** (Tidal's downloads: `.m4a` files with FLAC or AAC in dozens of pieces
  and no index; about 2,800 in `L:\Music` in November 2026). No player can seek in these:
  asked to, it starts the song again. The server copies each one, the first time it's
  played, into a plain MP4 (`remuxed.py`, ffmpeg `-c copy`: the same audio, bit for bit, in
  about 0.3 s) and sends that instead, with Range, so seeking works. Copies are kept in
  `cache\remuxed` (up to 6 GB, oldest out first); the library's files aren't changed. Songs
  downloaded to a phone before this keep their old copy: remove and download them again to seek.
- **FLAC on an iPhone or iPad.** Apple's browsers can't seek in FLAC at all: asked to, they say
  they're there (the slider moves) but play on from where they were, and a song then "ends"
  early. So the web app on them asks for the original as `?alac=1`, and the server sends a FLAC
  (plain or in an MP4) as Apple Lossless instead (`remuxed.py`, ffmpeg `-c:a alac`, about a
  second a song the first time, kept in `cache\remuxed` with the rest). Lossless both ways: the
  decoded audio is identical, 16- and 24-bit. That's for streaming, tracks kept ahead and new
  downloads. Copies kept ahead as FLAC from before are let go and fetched again; a song
  downloaded as FLAC before is passed over for the stream while online (offline it plays as
  it is, without seeking): download it again to have it seekable offline too.
  On an iPhone or iPad a copy's sound is written in 8 MB pieces as it downloads (`offline.js`
  `<raw-pieces>`, "raw" keys `tracks:rk#0000`...; older copies kept whole still play): a 228 MB
  song written whole was held twice in the page and crashed Safari's storage, and the page
  reloaded (3 Dec 2026). A song over 400 MB isn't kept ahead there (`<ahead-cap>`; it streams),
  and one whose saving broke the storage isn't tried again until the page is reloaded.
- **Opening a playlist quickly.** A playlist opened before on a device shows at once from the
  copy that device kept of it (all its tracks, its poster and blurb; `offline.js` "kept"), and
  is drawn again when the server's answer comes only if something changed (`pvUpToDate`). After
  adding songs to the open playlist it's fetched fresh instead. The server gzips JSON and text
  answers of 2 KB or more for clients that accept it: a 2,339-song playlist is 1 MB plain and
  0.14 MB gzipped. (The Android app's own requests take gzip without being asked.)

### Your own Thunderstorm pictures

Thunderstorm can storm over your own pictures as well as its built-in ones. Open Thunderstorm's settings and choose
**Your Pictures**. They show in the picture list and the visualiser menu under three groups:

- **Custom** (the server's owner only adds them; everyone sees them): **Add Pictures…** uploads JPEG, PNG, WebP or
  GIF pictures up to 25 MB (40 at most). The server checks each is really a picture (no SVG or anything else), turns
  it upright and makes two WebP copies, one up to 1920x1440 and a small one up to 960x720 for phones, TVs and Lite
  mode. Anything else in the file (camera details, where a photo was taken) is left out. They're served only to
  people signed in, and each device keeps a copy (a new version of a picture has a new address). Rename, move up or
  down, **Replace…** (strike points kept if the new picture is the same shape) or **Delete**.
  Kept in the data folder's `storm-custom` (`stormpics.py`).
- **On This Device** (anyone): kept on that phone, PC or browser only, never uploaded. Made smaller on the device
  (WebP, or JPEG on an iPhone). Up to 20 pictures and 40 MB (10 and 15 MB on an iPhone).
- **From My PC** (the Windows app): **Link A Folder** picks a folder of pictures on the PC. Your other devices
  signed in as you get them straight from the PC over the home network (WebRTC, no outside servers): the StormAmp
  server only passes the messages that start the link, never a picture. A device checks when it opens, every 10
  minutes and when it comes back on screen; **Sync Pictures From My PC** turns it off for that device, **Sync Now**
  checks at once. Pictures stay on the devices when the PC is off. Strike points are kept beside each picture as
  `<picture>.storm.json`; points changed on a phone go back to the PC (held until it's on), and if both changed, the
  PC's are kept and the phone says so. Older TVs may not manage the link.

**Strike points** say where the lightning lands: each a line from the cloud to a peak, tower or roof (in hundredths
of the picture, like the built-in pictures' `sites`). **Edit Strike Points** shows them over the picture: drag
either end, tap an empty place to add one, select one and press Delete (or **Delete Point**), **Clear All**. A new
Custom picture gets a guess from the skyline (where the sky meets what's below it); it's usually right on a clear skyline
and poor where people stand in front or there's no sky, so **Guess Again** or move them. **Plain Bolts** instead
strikes anywhere, top to bottom: On This Device and From My PC pictures start with it.

### AI Helper

Settings › Services › **AI Helper**, or **Services › AI Helper** (the same form; the owner only), links an AI service to the server: OpenAI (ChatGPT), Claude,
Gemini, or Ollama on a PC of your own. Paste its API key (Ollama needs only its address); it's kept encrypted on
the server and never sent back to a browser. **Test Connection** checks it, **Forget** removes it. With
**Suggest Thunderstorm Strike Points** ticked, **Ask AI** in a Custom picture's strike point editor sends the AI a small copy of the
picture and puts the strike points it gives on the skyline for you to check. Only Custom pictures are ever sent
(`aihelp.py`).

**Model** lists what the service offers your key, the newest first (or what's installed on your Ollama); **Type a
Name…** takes any other. OpenAI and Google don't say which of theirs can look at pictures, so **Test Connection** sends
a small red square and checks the answer. Once a day StormAmp looks for your model on that list. If it has gone, or
OpenAI or Claude give a date it will be retired (Google and Ollama don't give one), **When the Model Is Retired** decides:
**Tell Me** (a message, and a line in Activity until you clear it or change the model) or **Switch For Me** (it moves to
the newest of the same kind, a week before the date or once it has gone, if that one can read the test picture, and tells
you). A service that quietly sends an old name to a newer model can't be noticed. The phone, Windows and Linux apps'
notifications of it come with their next versions.

### Tracks kept ahead

Like Plexamp, the player keeps the next tracks of the play queue on the device (5 on phones
and tablets, off on computers; *Settings* sets 0–10, and their quality: the same as
streaming unless you pick Original or an MP3 bitrate; downloads have their own quality). They're
fetched one at a time while online, so the music keeps going through a dead zone. Each is
kept for the next 3 songs after it has played, so going back to it plays the copy instead of
streaming it, then deleted. If the connection drops, fetching tries again 30 s later or
as soon as the phone reconnects. Tracks you've downloaded aren't stored twice. A copy that comes
short of the size the server gave (a connection that ended part way, as an iPhone's can
while it's locked, with no error) isn't kept: it's fetched again, as after a failure. Only the
first track after pressing play streams, as it's needed straight away. This uses mobile
data when you're not on Wi-Fi: about 30 MB per FLAC track, 5 MB as MP3.

### Screen kept on

While a music video is playing, or the visualiser is showing with the music playing, the
screen doesn't go to sleep (in a browser the Screen Wake Lock, asked again whenever the page
is back; in the Android app the window's keep-screen-on). Otherwise it sleeps as usual and the
music plays on.

### Identify Song (naming a song you hear)

**Identify Song** in **Activity** › **Quick Settings** (called What's This Song? until 10 December) listens for about 12 seconds and names the song playing nearby, as
the Shazam app does (`recognise.py`, `static/recognise.js`). The first time, it explains what it does and
waits for **Turn On**: it's each person's own choice, and **Turn Off** is at the bottom of the same window.

- **How it's named:** the page records 12 seconds and sends them to your StormAmp server. The server makes
  Shazam's fingerprint of the sound with [shazamio](https://github.com/shazamio/ShazamIO) (MIT) and asks Shazam's
  servers. Only that fingerprint leaves the server. The recording is held in memory while it's named and is never
  saved or logged. An answer Shazam is less sure of is asked about again with the clip's first and last 6
  seconds, and kept only if both name the same song: a wrong song named is worse than "try again".
  It's not an official Shazam service: if Shazam changes how it's asked, naming stops working
  until shazamio is updated, and the window says Shazam couldn't be asked.
- **In a car or with a headset:** on Android it uses the phone's own microphone even when a car or Bluetooth
  headset is connected, as Shazam's app does: a car's hands-free microphone is made for calls, takes the music
  out as echo, and often stops it. Where it can't, a song it couldn't name says which microphone it used.
- **What you can do with it:** **Play** and **Add to Playlist…** when your library has the song (the same title by the
  same artist, the same album first, a studio version before a live one). **Search Everywhere** opens the library's
  search for it, with On Tidal (Get From Tidal) and On YouTube Music, for songs you haven't got.
- **Recognised:** what you've named, newest first, kept on the server per person (`recognised.json` in the data
  folder, 200 at most). Each one has ✕ to remove it, and there's **Clear All**. Only the song's details are kept.
- **Where it works:** any browser that can record on a secure page (the public `https://` address, or the server's own
  PC), the iPhone web app included, the Windows app, and the Android app from its 9 Dec 2026 version. The Android app
  asks Android for the microphone the first time you tap Listen, and lends it only to StormAmp's own page and only
  for that (`MainActivity` `onPermissionRequest`); an older app version doesn't show the button. It isn't on the TVs.
- **Needs:** the shazamio packages in the server's Python (in `requirements.txt` from 9 Dec 2026, so a new server
  installer brings them) and FFmpeg. Without them the window says it isn't installed. API keys can't reach it.

### Made for You, radio and Keep Playing

From each person's own plays in Plex and Plex's "similar" lists (`foryou.py`; no sound analysis):

- **Library › Made for You:** Daily Mixes, On Repeat, Discover, Rediscover, and your year in music.
  They're StormAmp pages, never written to Plex, unless you add a mix to a playlist yourself.
  A year's **Share as a Picture** draws it as a picture (Story 1080×1920 or Square 1080×1080) on the
  device itself: Share… opens the phone's or browser's share sheet, Save Picture saves it (the Android
  app: to Pictures/StormAmp, Android 10 and later). The Android app needs the version with `SharePicture.kt`.
- A year's **Share as a Video** has the server make it (`yearvideo.py`, with the server's own ffmpeg): about
  90 s (10 s a slide), 1080×1920, H.264 and AAC, animated slides of the same numbers with a piece of the top song (from its
  file on the server; silent if it isn't there) and its waveform. One is made at a time, and each is kept in
  `cache/yearvideo` until that year's numbers change. Only the person signed in can make or fetch their own
  (`/api/foryou/video`, never an API key). Share… uses the share sheet where the browser can share files, Save Video downloads it.
  The Android app fetches and shares or saves it itself (`ShareVideo.kt`, to Movies/StormAmp).
  It's made in the background: close the box and the page says when it's ready (it remembers the years it
  asked for, through a reload), and phones and the Windows app are told as one of the person's jobs (kind
  `yearvideo`, the **Year videos** switch).
  The one made is kept and shown until they press **Make a New One**; it says when it was made, and when
  their numbers (or how videos are drawn: `YV_VERSION`) have changed since. A new one that fails leaves the old one.
  The opening slide is 7 s. There's no Top Genres slide (there was for an afternoon, 7 Dec: the owner took it
  out again; `YV_VERSION` 5).
  **Everyone's, on 1 December** (`yv_auto_*`): from midnight on 1 December (or when the server's next up, to the 3rd),
  a video is made, one at a time, for every Plex account with at least `YV_AUTO_MIN` (20) plays that year (the
  owner's accounts as one), signed in to StormAmp or not; one already up to date isn't made again. They're not
  listed while made; at 9 am on the 1st (or once made, if later) each is told as a `yearvideo` job, `yv:<year>:auto`,
  shown for 12 hours so a phone that's off then is still told. `cache/yearvideo/auto.json` keeps who's done, so a
  restart carries on and it's never twice a year. Since 11 Dec 2026 it waits for the library after a restart, tries
  anyone whose video failed again on later looks up to the 3rd (3 tries, an hour apart), and **Make Everyone's Now**
  is kept apart from it (pressing it doesn't stand for the 1 December run). Each video file has a name of its own
  (`<base>.<hex>.mp4`, its `.sig` naming the current one), so a new one never waits on an old one being watched. Settings › People › **Year Videos For Everyone** (the owner):
  **Make Them On 1 December** (setting `yearVideosAuto`, on unless switched off), how it went (by numbers only), and
  **Make Everyone's Now** (this year's, each told as it's ready). `GET`/`POST /api/foryou/auto`, the owner's.
  Test: `tests/check_yearvideo_auto.py`.
- **Your Year Is Ready** (`static/foryou.js`, a few seconds after the page opens): a box with the year's plays, minutes and
  top artist, and **Take a Look** to open it in Made for You. Shown once a year per person, in December only, by the
  server's date (`fy_year_notice`, `POST /api/foryou/yeartold`): the first device to ask is told, and that counts as told
  for that person (kept as `yearTold` in `prefs.json`), whether or not they answer it, so a new device, a fresh sign-in
  or a cleared browser doesn't bring it back. Someone with no plays that year isn't told (or counted), so it can come
  later in the month. From 1 January it isn't shown; Made for You keeps every year all year. Until 29 Dec 2026 it was
  remembered on each device instead. Test: `tests/check_year_notice.py`.
- **Start Radio** (a song's ⋮, an artist's page): that song or artist, then more like it.
- **Keep Playing** (Settings, on to begin with): with Repeat off, once the list you started is nearly all
  played, more like the last songs fill Up Next up to Queue Size, so the music doesn't stop. The Android app
  does it too. Turning Repeat all on takes away the ones not reached yet.

### Up Next keeps itself filled

A queue started from a list (a playlist, an album, a mix) has up to **Queue Size** songs still to come in Up
Next (Settings, 50 to 5,000, 500 to begin with), and as well as those up to **Earlier Songs Kept** already
played before the song playing (0 to 500, 50 to begin with). After every song, a skip too, it fills itself again from the list
(`static/queuefill.js` for the web, the iPhone, the Windows app and the TV; `QueueFill.kt` in the Android
app, so Android Auto and the lock screen do it with the screens closed):

- **Repeat off:** the list once. A 25-song playlist is 25 songs; a 3,000-song one comes in as it plays.
- **Repeat all:** the list goes round again as it plays, so Up Next never runs out, but it shows the list
  once round at most: a 25-song playlist shows 25 to come (not 500), and one song on repeat shows just that
  one; a list longer than Queue Size fills to Queue Size. Shuffled, each time round is a new order (by the
  playlist's Shuffle Settings), never starting with the song that just ended. Turning Repeat off takes away
  the times round not reached yet.
  On screen each of its songs is drawn once (`QueueFill.once`), the one just played above the one playing, though the player keeps some twice.
  Each has its place in the list as its number (`QueueFill.nums`), the same in every Repeat mode; with Shuffle on, its place in the shuffled
  order. Songs added by hand and Keep Playing's have none.
- **Repeat one:** the other songs stay listed, greyed out, and Next and Previous (the lock screen's, the car's, the watch's
  and a TV remote's too) start the song playing again. The queue carries on as it was when Repeat is changed.
- **Keep Playing** fills what's left with songs like the last ones (above).
- Songs added by hand (Add to Queue, Play Next) play once; Remove takes out that copy only.
- The Up Next list shows the next 300 songs, and the next 300 each time it's scrolled to its end.

It only fills the list: nothing is downloaded for it (that's **Tracks Ahead**, unchanged). A queue
carried to another device (Continue, Bring Here, Archived Queues) still takes the songs around where you
are, and fills from those. Tested by `tests/check_queuefill.py` (node, and the Android copy's JVM test).

### Playback Logging

**Settings › Logging** has a switch for tracking down playback problems, off unless turned on, for each device: the
Android app (`PlayLog.kt`), and iPhones, touchscreen browsers and the Windows app (`player.js`). While it's on, what the player does goes to the server's log as `diag <address>: ...`. Library songs are named. Songs stored on
the device never are, and no line carries a stream address, file path or detailed error text. Turning it off drops
anything still waiting to be sent. Mark Glitch and the car's Wi-Fi readings are Android Auto only.

### Equaliser

**Settings › Equaliser…**: six bands (60 Hz, 150 Hz, 400 Hz, 1 kHz, 2.4 kHz, 15 kHz), ±12 dB, presets or your
own, kept on each device (`eq.js`). Turned down by the biggest boost, so a boost can't clip. In a
computer's browser and the Android app (`Equaliser.kt`); not in a phone's browser, where playing through
Web Audio stops the music in the background.

### Back to… after a jump

After a jump of 10 s or more in the same song or book (dragging or tapping the seek bar, a chapter skip,
a read-along line), **↶ Back to 1:23** shows above the seek bar for 10 s; it goes back, then offers
**↷ Forward to…**. In the browser, the Android app and Play on…; not on the TVs.

### Downloads (offline)

**Where downloading is offered (2026-11-20):** in the Android app, the Windows app, and on an iPhone or
iPad with StormAmp added to the Home Screen (there's no iPhone app, so that is the app there). Any other
web browser, on a computer or a phone, and an iPhone's plain Safari tab, can't download: playlists,
albums, single songs, audiobooks and their ebooks have no Download button or menu entry there, Settings
has no Download quality, nothing is brought up to date, and a download that was part way isn't carried on
with (`offline.js` `can`; `Offline.download` refuses too). What such a browser downloaded before stays:
it's listed, plays, shows **Downloaded ✓** (click to remove) and **Remove Download**, and
**Settings › Remove All Downloads** is there for as long as it has any, saying how much; once gone it
can't be downloaded there again. On an iPhone or iPad in a Safari tab, Settings says to add StormAmp to
the Home Screen. Not changed: the next few songs kept ahead of the queue (a short-lived copy for dead
zones, not a download), and a book page's **Download EPUB / PDF**, which saves the file to the
computer's own downloads folder. With no connection, a browser with nothing downloaded shows the
"can't be reached" bar saying nothing's downloaded, and its playlists listed but empty.

**↓ Download** on a playlist or album saves its tracks, artwork, lyrics and loudness data in
this browser, on this device. Downloaded tracks play from the device even when online (no
network use). While downloading, the button fills up as a progress bar, with a bar along its
foot, and Activity shows the same. To stop one, click the button, or **Stop** beside it in
Activity (what's saved so far stays; it says Stopping… until it has). One still waiting its turn
(Waiting to download) is dropped there and then, with nothing of it saved; on a phone the button takes a row of its own while it's
downloading, so its count shows whole. In a browser it moves within each
track as it comes in; in the Android app it moves a track at a time. The Android app takes
the whole download at once and carries on with the screen off or the app in the background
(a **Downloading songs** notification shows how far it's got, the same count as the app,
with **Stop** to stop them all); a track whose connection
drops waits for a connection and carries on from where it stopped, up to 6 tries, before it
counts as couldn't be downloaded. Later it shows **Update download**
when the playlist has changed, or **Downloaded ✓** (click to remove). Downloaded playlists
also update by themselves each time the library's read again from Plex (the server does that
when the music there changes), once a device sees it, or when it's next opened (`dlAutoUpdate`,
`ppe.dlAutoAt`): each is checked against Plex, new songs are fetched, and songs no longer in it
are deleted unless another download or Downloaded Songs has them. One gone from Plex keeps its
download. A playlist edited without music changing waits for the next read (or Update download). Tracks shared with
another download are stored once. *Settings* chooses original files or MP3 at one of the
bitrates above (Plex's conversion; converting takes a few seconds per track). In the
Android app the audio files are kept by the app, so they also play in Android Auto (its
**Downloaded** folder) with no connection; see android/README.md.

The ⋮ menus download too: a song's (in lists, and on the player bar and Now Playing) has
**Download Song**, and an album's (on its page, and on its row in the library's lists) has
**Download Album** (or **Stop Download**, **Update Download**, **Remove Download**). Single
songs are kept together as one download, **Downloaded Songs**, listed under *Downloads* with
the downloaded albums; one asked for while it's downloading is fetched straight after, and a
song in it has **Remove Download**. (A song already on the device in another download doesn't
offer it.) While downloading, the screens catch up at most twice a second, and the Android app
is asked about every song still to come in one call (it was one call each, which held a long
playlist's page up for over a second at a time).

Downloads carry on through a server restart or a lost connection. When the server can't be
reached at all, a download waits for it (up to 30 minutes) instead of giving up on songs: the
button and Activity say **Waiting for the server…**, and it carries on when the server's back.
Only failures while the server answers count against a song's 6 tries. A download the page was
in the middle of, or had waiting, is kept in the browser's `queue` store until it finishes or
is stopped. If the page is reloaded (or reconnects) meanwhile, it carries on with them
("Carrying on with N downloads") and fetches only what's missing. In the Android app, songs
already handed over keep going in the app, and a song already on the phone isn't fetched again.

With no connection, the app opens on its own and lists every playlist as it was last
seen with a connection; each opens to its downloaded tracks (a playlist never opened on
this device can't, since its track list wasn't kept), and downloaded albums follow. Covers in
the lists come from the copies downloads keep of each album's art. That needs the
app opened over HTTPS (or on this PC at http://127.0.0.1:8765), because browsers only let
pages work offline from secure addresses. Over plain `http://192.168.1.10:8765` on a phone,
downloads still play without using the network, but the page itself needs the server to open.

**Changes made with no connection** wait on the device and go to the server when it's back
(the `Later` queue in `app.js`): settings like the accent colour, tab order, visualiser, pins and
favourite, and songs added to or removed from playlists (shown in the playlist straight away). Settings
that need the server are greyed while offline.

**Opening with no server.** The app opens from its own kept copy, so nothing fails and no browser
error shows: instead a bar under the header says **StormAmp can't be reached**, with **Try Again**
beside it (and **Change Server…** in the Windows app, in case it's the address that's wrong, not the
server that's off). It says whether there's anything to play: downloads and Music on This PC or Phone
are there as usual, and if nothing's downloaded it says so rather than showing an empty library. The
server is asked again every 15 seconds, and the app comes back on its own once it answers. Before
18 November 2026 this only happened if something had been downloaded; with no downloads the app
opened looking ordinary but empty, saying nothing (`app.js` `start`, `offBar`; `tests\check_offline.py`).

### Archived queues (getting a lost queue back)

A queue is easily lost: **Clear Up Next**, **Stop**, playing something else over it, or another
device sending it one with Play on…. Until now each player kept only its *current* queue, so there
was nothing to go back to. Now a copy is archived just before any of those (`queues.py`).

- **Restore Queue**, right there: clearing or stopping says so (“Cleared what was up next · Queue archived
  (24 songs)”) with **Restore Queue**, which puts the queue back where it was, from the same song, and
  **Delete Archived**, which (once you confirm) removes that archived queue from this device and the
  server, so it isn't in Archived Queues anywhere.
- **Archived Queues**, in the play queue's header, any time after: the last ten, each with what was
  playing, how many songs, where it came from, why it was kept and when. Choose one to put it back;
  the ✕ beside it forgets it. **Archive Queue** at its top archives the queue as it is now (this
  device's own: not while you're controlling another player).
- **Settings › Playback › Auto Archive Queues** (on unless turned off, on each device): off, queues
  aren't archived on their own any more; only **Archive Queue** keeps one. The TV app always archives.
- **Kept twice, on purpose:** on the device (so Restore Queue works at once and with no connection) and on
  the server, per person, so a queue lost on the phone can be brought back from the PC and clearing
  a browser's data doesn't lose them. The list shows them together; a queue kept both ways is one
  line, not two.
- **Songs on the phone itself** (On This Phone) are never sent to the server, so the server's copy
  leaves them out and says how many; the device's own copy still has all of them, and Restore takes
  whichever copy has more of the queue.
- **A long queue** is kept as the part around the song that was playing (500 songs, 50 of them from
  before it), so one person's queues can't fill the data folder.
- **Every player keeps one:** the web player, the phone app's own player (including when the screens
  aren't involved - Android Auto, the widget, a queue sent from another player) and the TV. The TV
  keeps none of its own list: its copies go to the server, and show in Archived Queues on your other
  screens. **A party's queue** is kept too, when the party ends, whether or not the host saved it as
  a playlist.
- They're in `queues.json` in the data folder, and go when that person signs out everywhere or loses
  access to the server. Nothing about you is kept with a queue: no play counts, no ratings, never
  where a file is.

### Carry on from another device

Signed in as the same person on two devices (the iPhone at work, the Fold in the car), the second
can pick up where the first left off: the same queue, from the same song, at the same spot.

- **A bar to tap:** open StormAmp (or come back to it) with nothing playing, and if another of your
  devices was listening more recently than this one, in the last three days, a bar shows above the
  player: *Carry on from iPhone*, the song, how far in and how many songs are in the queue.
  **Continue** loads it here and plays; ✕ hides the bar for that place (it comes back only once
  that device has played on further).
- **The other device pauses:** if it's still playing when you continue, it's told to pause, so the
  two don't play at once. You carry on from where it is at that moment, not where it was a minute ago.
- **Each device's last place** is kept (up to eight per person, for two weeks), so a phone that was
  put away or ran out of battery still counts. The server keeps them in `lastplace.json` in the data
  folder (`lastplace.py`), written at most every 15 seconds, and they survive a restart.
- **Kept like Archived Queues:** only what's needed to play a song and show it, never where its file
  is, no play counts or ratings; songs on the phone itself (On This Phone) are never sent, so a
  carried-on queue leaves them out. A Chromecast isn't a place of its own: the app casting to it is.
  Places go when that person signs out everywhere or loses access to the server.
- **Not for API keys:** a key (Home Assistant and the like) can't list places or carry one on, and
  its reports aren't kept as one.

## Editor

![A playlist open in the editor: its poster, Play, Shuffle, Add Songs and Select, and the songs to reorder](docs/screenshots/playlist.png)

- **Edit**: drag to reorder, multi-select (Shift/Ctrl), move to top/bottom, Delete key,
  add tracks (from a library search or by browsing), rename, sort (artist/album/title/year/duration/
  date added/reverse/shuffle), undo/redo.
- **Browse library**, on the home page (the **Library** tab at the top) or
  inside a playlist (Add tracks… > Browse library): artists A–Z, then an artist's releases
  in the same sections as Plex (Albums, Singles & EPs, Live Albums, Compilations, Soundtracks,
  Remixes, Demos, …, Appears On), newest first, then the album's tracks. Add one track, a whole
  release (+ Add), or "Add all" on the album page. Tracks already in the playlist are skipped,
  and new ones go after the selected row (or at the end). The sections come from Plex's
  Format/Subformat tags. The search box is in the **header, on every page** (as in Plex):
  typing there shows the library's results from wherever you are (in the Editor, with a
  playlist open, it opens Add tracks' library instead); where the header's tight it's a
  magnifier that opens the box across the header (phones). In the player, a search also lists **your playlists** whose name has
  it (those starting with it first; tap one to open it), and a tap anywhere on a song in the
  results plays it (a double-click on a computer), as on an album's page. On a touch screen,
  **pull down** at the top of the library to re-read it from Plex (as Refresh Library does; anyone signed in may);
  the page comes back with what's new once that's done. The search box at the top finds **artists, albums and songs** (and, under them, books: see Books) by
  their words in any order: an album's in its name or artist, a song's in its title,
  artist or album, so "linkin park numb" finds the song; a small typo is fine ("linkim parl
  numb"), looked for only when nothing matches as typed. Punctuation doesn't count ("dont"
  finds "Don't"), and symbols and letters standing in for letters read as them: "pink" finds
  P!nk, "lolo" LØLØ, "kesha" Ke$ha (`textsearch.py`; the Editor's song
  search and the car's search work the same way). Every other filter and find box spells the same way too (Filter
  Up Next, Find in a playlist and the Editor, Filter playlists, Add to Playlists' find, Settings' search, My Books,
  Find a genre, Duplicate Songs, a service's Find a song and playlist filters, and On This Phone / On This PC):
  "acdc" or "ac dc" finds AC/DC, "dont" Don’t, "guns and roses" Guns & Roses (`textfold.js`, with `TextFold.kt` and
  `TextFold.cs` for the apps; typos aren't allowed there). The song by the artist typed, and the
  exact name, come first. When nothing has **every** word, what has all but one is
  shown instead, with a line saying which word was left out: a song's featured artist is
  often in none of the names Plex holds ("hey there delilah lolo" - Plex says only Plain
  White T's), and that shouldn't hide the song itself. Songs in the results can be
  played or added directly; the path at the top leads back to the results. A release goes in its subformat's section (Live, Remix, …) first,
  otherwise Singles & EPs, otherwise Albums. On the home page the buttons are **Add to…**:
  pick a playlist (or New playlist…), and it opens with the tracks added and the browser
  still where you were, so you can keep adding.
- **Find duplicates**, in separate sections:
  - *Duplicates*: the same recording more than once (also catches explicit and deluxe
    copies). Remixes, demos, acoustic, remastered and other versions are never counted, nor
    are part 1 and part 2 of a song, or the same title on two volumes of the artist's own
    series ("Covers, Vol. 2" and "Covers, Vol. 7" are separate recordings).
  - *Live and studio versions*: the same song as both a live and a studio recording. Both are
    kept unless you pick "Remove the live version" (per song, or for all at once). A track
    counts as live from its title or file name ("(Live)", "Unplugged"), or from a live
    album name ("(Stripped Live)", "Live at …", "MTV Unplugged", "… Live").
  - *Alternative versions*: the original song alongside a remix, acoustic, stripped, demo,
    extended, remastered or other version. Both are kept unless you pick "Remove the alternative version"
    (per song, or for all at once); the original is always kept. Only shown when the
    original is in the playlist too.
  - *Hidden repeat entries* (see below).
- **Merge** other playlists into the open one (tracks already present are skipped).
- **Split** into new playlists by artist, album, decade or chunk size.
- **Copy to New Playlist…** (with tracks selected): they go into a new playlist in Plex (optionally
  also removed from this one, as an unsaved change).
- **Import…** (beside + New, above the playlists in Edit Mode) a CSV/M3U from the Playlist Backups folders or Editor snapshots (any snapshot, see Folders) or an uploaded file:
  your backup CSVs, M3U/M3U8, Soundiiz CSV, or generic CSVs. Then review the matches
  and send them to a new playlist, replace an existing one, or append to one.
- **Export** (with the buttons at the top) as CSV (backup format, re-importable) or M3U8.
- **Delete** a playlist with **Delete Playlist…** at the top (type its name to confirm). If it syncs with Tidal, YouTube Music or Spotify, the dialog also has **Also delete it on:** with a tick box for each (none ticked to start with). A ticked one has its playlist on that service deleted and its sync stopped first (on Spotify, taken out of your library, which is how Spotify deletes), then the Plex playlist is deleted. If a service can't, the Plex playlist is left and you're told which were done. An unticked one is left as it is there and stops syncing. There's no backup of the service's copy. YouTube Music that syncs through the app on your own computer can't delete playlists (that app never does): delete it on YouTube Music yourself.

In the Editor, nothing goes to Plex until you press **Apply to Plex**, which shows a preview of the changes first.

**Cancel** (beside Apply to Plex) throws away what isn't saved yet. On a new playlist it's always there: it asks first if you've named it, added songs or set a sync, then closes it without making anything in Plex. On a saved playlist it takes back every change not applied (renames, reorders, adds, removes and sync changes) and reads the playlist again as Plex has it. Leaving Edit Mode, opening another page or closing the page with unsaved changes asks too (**Keep Editing** or **Discard**).

**Sync** is a small folded section under the playlist's name in Edit Mode (it remembers whether you left it open). It lists this playlist's links to Tidal, YouTube Music and Spotify, only the services you're allowed to use, each with its direction (**To Tidal**, **To Plex** or **Both Ways**), how its last sync went and when. Each link has a switch to turn it on or off, a direction to change, **Sync Now** and **Open** (that playlist's page on the service). **Add Link To…** starts one with another service, and **Open Full Sync Settings** goes to the service's own page. Changes here are held like the song changes: nothing changes until **Apply to Plex** (when just the syncs changed it asks **Apply Sync Changes?**, and then the playlist's songs aren't written at all), and Cancel throws them away. With changes to two services at once, the stops are made before the starts; and while one service still has a last sync to do before it stops (Sync Both Ways Once First, or Merge First), another service's To Plex or Both Ways is greyed until that's done, so the pair can't end half made. The questions the service's page asks (stopping Both Ways, turning one round with what would come off) are asked when you choose, and the same rules apply: To Plex and Both Ways not for a smart playlist or one another service already writes into, and a playlist shared with you offers only To Tidal (or YouTube Music or Spotify), with a line saying why. Sync Now syncs what's saved, so it waits while you have unsaved changes. On a new playlist the links start once Create has made it in Plex.

## Safety

- Before any change or delete, the playlist's current contents are saved to
  `backups\<date>_<time>_<name>.csv` (or the snapshots folder chosen in Folders), logged in
  `log.txt` there. These show up
  under **Import > Editor snapshots**, so a restore is just Import > Replace contents.
- Changes are applied as a minimal diff (remove, add, then the fewest moves), and the
  playlist is read back from Plex afterwards. You get ✓ only if the result matches exactly.
- If the playlist changed in Plex after you opened it, Apply refuses rather than overwriting.
- Smart playlists are read-only.
- With Plex on this PC, its token is read from the registry, used only for
  `127.0.0.1:32400`, and never stored. A server elsewhere: see Plex server. Playing in Plexamp uses Plexamp's own remote-control port (32500) and sends no token.
- Friends' changes go through their own Plex access, so they can only change their own
  playlists, and those shared with them to edit (through the owner's, that playlist only: see
  Sharing playlists); their snapshots are kept separately (see Sign in with Plex), and an edit
  to a shared playlist is backed up in its owner's.
- What the player writes to Plex: Now Playing reports and play counts (if enabled), star ratings you set, and
  Player-mode *Add to playlist* (backed up and checked like Apply).

## Import matching

Each entry is matched by the strongest rule that applies. The review screen shows which one:

| Status | Method | Rule |
|---|---|---|
| exact | id+path / id+title | metadata_id exists **and** its path or title/duration agrees |
| exact | path, path-drive, path-tail | same file path; same apart from the drive letter (`M:` → `L:`); same Artist\Album\File |
| exact | path-drive-backup, path-tail-backup | the same, allowing for how the nightly backups write paths: commas dropped (the CSV), and characters Windows' ANSI code page lacks (Japanese, emoji…) turned into `?` |
| high / review | path-twice | the path is more than one track in the library: the same recording twice (a file in two library folders) is high, using the best format; different tracks are for review |
| high | path-norm | same Artist\Album\File after normalising (format change, punctuation, track-number style) |
| high / review | fuzzy | title/artist/album/duration score; "high" only if strong **and** unambiguous |
| none | | nothing plausible: search manually or skip |

M3Us from other players work too: `file:///M:/Music/A%20B.flac` addresses, forward slashes and
relative paths (`../Music/Artist/Album/File`). When the path is wrong altogether (the file was
renamed, moved or re-downloaded), the song is found by its title, artist and length (from the
file, or from the path's file and folder names). A folder taken for the album counts only if it
looks like the candidates' album, so a file sitting in `Downloads` isn't marked down for it.

**Send matched tracks to** a new playlist, replacing a playlist's contents, or adding the missing
songs to the end of one (songs already in it are left alone). A new playlist whose name is
already taken (ignoring case) asks first: add the missing songs to that playlist (saying how many
there are), or import it as a new one, "Age of Empires (1)" (the first free number; the name can
be changed). Either way it opens in the editor as unsaved changes, for Apply.

A metadata_id is never trusted on its own, because the October 2025 backups have IDs
that Plex has since replaced. Review rows must be confirmed (or "Accept all suggestions")
before continuing. A track matched twice is dropped, since Plex can't hold the same track twice.

## Duplicate songs

**Settings › Library › Duplicate songs › Scan…** (the owner only) lists songs that are in the
Plex library more than once. It only looks: nothing in the library changes, and any tidying is
done in Plex, or by deleting the copy you don't want (see Deleting songs). It's worked out on the server (`dupes.py`) from the library as last read, in a few
seconds, and kept until the library's read again.

Two tracks are the same song when they have the same main artist, the same title (ignoring
"feat. …", bracketed extras and punctuation), the same kind of version (a Live, Remix, Acoustic,
Demo, Alternate Take… isn't the plain song's duplicate) and lengths within 3 seconds. They're
broken down into tabs, each with its count. A song is under **every** tab that fits it: a FLAC and
an M4A of it side by side in one album's folder is under Same Album, Same Folder and Formats.

- **Same Album**: on one album more than once (two formats of it, a copy, or two folders Plex has
  merged into one album). Almost always real; those rows are marked "twice on this album".
- **Same Folder**: two of its files in one folder: a copy ("Song (1).flac") or two formats side by
  side. Those rows are marked "same folder".
- **Formats**: its copies are in different formats (FLAC, M4A, MP3…), wherever they are; the
  formats are highlighted.
- **Other Albums**: on different albums or singles. Often a single beside its album, or a
  greatest-hits copy: some are meant.
- **Same File**: the same file in Plex twice (only shown if there are any); a rescan usually fixes it.

Each song's heading lists the other tabs it's also under. On a phone the tabs scroll sideways.
Each copy shows its album, year, track number, length, format, plays and file. ▶ plays that
song's copies one after another, to compare; the album opens it in the library. The search box
narrows it to an artist, title or album.

When you're browsing **on the StormAmp PC itself** (127.0.0.1, or the PC's own network address),
each file path is a link: clicking it opens File Explorer there with that file selected. From
any other device the paths are plain text. It only opens files Plex has in the music library
(`POST /api/library/reveal`, owner only), and says so if the file's drive isn't connected.

## Deleting songs

**Delete From Library…** (2026-12-19, the server's owner only) is in a song's ⋮ and, with several ticked, in the
bar at the bottom. For a whole album it's **Delete Album…** on its page and **Delete Album From Library…** in its ⋮
in the library's lists: every song of it in the library then, the same question and the same trash. The server checks it's the owner every time: not other people, not share, guest or party
links, and not API keys, the owner's own included.

**It asks first**, with what would really go as the server worked it out: each song, its files and their size, which of
your playlists it's in, how many of other people's, and which synced playlists it would come off. A song that can't
be deleted (its file isn't where Plex says, its drive is away) is listed with the reason, and stays. Only what was
shown is deleted: if a file or playlist has changed since, nothing is, and you look again. 500 songs at most at once.

**The files aren't destroyed.** They're moved to a hidden folder on the same drive, `.stormamp-deleted` in the music
folder the song was in (with its `.lrc`, if it has one; covers and other files stay), and Plex is asked to look at
that album's folder again. Plex's own delete isn't used, its trash is never emptied, and "Allow media deletion"
needn't be on. The song goes from StormAmp at once, even if Plex still lists it. A song playing just then may be in
use, and is left where it is.

**Settings › Library › Deleted Songs** lists them (and the message after a delete has **Undo**):
- **Put Back** moves the files back and, once Plex has read them (a minute or so), puts the song back where it was in
  your playlists. It's never written over a file that's there now. Plex gives it a new number, so its play count and
  rating in Plex may start again.
- An album's songs deleted together are one row, put back or removed as one, or song by song under **Songs**.
- They're kept **30 days**, or 7, 90, 180, 365, or until you empty it. Then, or with **Delete Now…** (asked first),
  the files are removed for good, and can't be put back.

**Your synced playlists** (the owner's own on Tidal, YouTube Music and Spotify; never anybody else's): a song deleted
here comes off them at their next sync. One copied from Plex, or kept Both Ways, just follows; one brought back to Plex has
it taken off the service's playlist once, so adding it there again keeps it there. Put Back before that sync: nothing
was taken off. After it, the first two put it on again at the sync after; for one brought back, add it on the service
again yourself (the page says which). Deleting many songs of one playlist can hold its sync until you press **Sync
Anyway** (Both Ways' guard).

**Another copy:** if the library has the same song again (as Duplicate songs finds it), the question has a tick to put
that one in its place in your playlists. Then nothing comes off anywhere.

**Not downloaded again by itself:** Find Missing Songs leaves deleted songs alone, even after their files are gone for
good. Pressing Download yourself gets one as usual and lifts that; so does **Allow Downloads** on the Deleted
Songs page. Other programs (Tidarr on its own, say) aren't told. Copies already downloaded to a phone or PC stay there.

`deleted.py` (`deleted-songs.json` in the data folder; a `where.txt` beside each song's files says where they came
from). Routes, the owner's: POST `/api/library/delete/look`, POST `/api/library/delete`, GET/POST
`/api/library/deleted`. Tested with stand-ins only (`tests/check_deleted.py`): not yet with the real Plex, music drive
or services.

## Genres

**Settings › Library › Genres › Open…** (the owner only) lists every genre Plex has on the library's
albums, most albums first, with a box to find one. It's read from Plex a genre at a time (every music
library) and kept a day in `cache/album-genres.json`; **Read Again From
Plex** reads it now. Tapping a genre lists its albums (artist, year and all their genres), each ticked.

**Remove From N Albums** (asked twice) takes that genre off the albums still ticked, in Plex
(`app.genre_remove`, one edit an album: `genre[].tag.tag-`), and locks each one's genres so Plex's
next refresh doesn't put it back; unlock them in Edit Info or Plex to let Plex manage them again. Their
other genres stay. **Their Artists Too** (ticked to begin with) also takes it off each of their artists
that has it, but only when none of that artist's albums keeps it (since 11 Dec 2026: the message says how many
artists kept it). Each removal is recorded (`genre-removals.json` in the data folder: each album's and artist's
genres before), and **Put Back** on the page, asked first, puts the last one back as it was. Only albums the kept copy says have that genre are touched. What couldn't be changed is
listed with Plex's reason; the rest still goes through. Routes: `GET /api/genres` (`?fresh=1`),
`GET /api/genres/albums?g=`, `POST /api/genres/remove` `{genre, albums, artists}`, `POST /api/genres/putback`
(`lastRemoval` in `GET /api/genres` says what it would put back), all the owner's.
Test: `tests/check_genres.py` (a stand-in Plex).

## Edit Info

**Edit Info** (the owner only) changes a song's, album's or artist's details in Plex without
going to Plex. **Edit Song Info…** is in a song's ⋮ menu; **Edit Album** is on an album's page
beside Get Info and **Edit Album…** in an album's ⋮ menu; **Edit Artist** is on an artist's page;
and the Get Info window's button opens the right one. Nobody else sees it, and the server refuses it to
everyone else as well: every `/api/edit/…` route is marked owner-only in `API_ROUTES`, and an
API key can't reach any of them (a key only ever reaches `API_KEY_PATHS`). Every row of
[Recently Downloaded](#recently-downloaded-the-owner) opens it too, which is the quick way
through what's just come in.

What each kind has is every field Plex's own edit takes for it (as python-plexapi lists them,
`TrackEditMixins` and `AlbumEditMixins`), in groups — General, Album, Tags, Pictures — with the
rarely wanted ones folded under **More**:

- **Song**: title, track artist, track and disc number, year, your rating; genre, mood,
  collection, label; under More, date added, critic rating and audience rating. Most songs
  have no year of their own and follow the album's, so the Year box is usually empty with the
  album's year greyed out in it; type one only to give that song a year of its own. A song's
  year does lock, unlike an album's. Plex has no sort title, review or picture of a song's own
  (a song shows its album's cover), so none is offered.
- **The song's album.** In Plex a song's album and album artist aren't words on the song: the
  song sits inside an album, and the album has the artist. So they're shown in the song's
  **Album** block, with **Edit This Album…** to open that album's own editor — its details
  may be the wrong ones, and that's where they're put right, for every song on it. Plex has
  no way to move one song to a different album (only whole albums can be merged or split), so
  that isn't offered; doing it by rewriting the music file's own tags and having Plex rescan
  was considered and turned down (20 Nov 2026), since Plex may then treat it as a new song and
  drop it from playlists.
- **Album**: title, sort title, album artist, release date, record label, your rating,
  review; genres, styles, moods, collections, labels; cover and background; under More, date
  added, critic rating and audience rating. There's no Year box: setting an album's year on
  its own takes the value but Plex drops the lock, while setting the release date locks the
  date and the year, and the year follows the date.
- **Artist**: name, biography, genres, picture.

**Your Rating** is your own stars, the same ones as everywhere else in StormAmp (Plex keeps one
per person). **Critic** and **Audience Rating** are numbers of the item's own, 0 to 10, that
some Plex screens show. **Labels** are Plex's own labels (for sorting and sharing rules), not
the record label. **Date Added** keeps the time of day it had and moves only the day, and
can't be emptied or put in the future.

Saving writes straight to the Plex server with your own token, in the one request Plex's own
web app makes (`PUT /library/sections/<section>/all`, `metaedit.py`). **Every field you change
is locked**, so Plex's next refresh of that item leaves it alone; a padlock on the field says
which are locked, and **Unlock** hands one back to Plex. Only what you actually changed is
sent, so saving a form you didn't alter does nothing.

Everything is checked before anything is sent: one bad value, or a picture that isn't one,
changes nothing at all. The details go to Plex in one request, then the stars, then the
pictures. If a later one fails, what had gone in is put back as it was (values and locks), and
StormAmp says so — *nothing was changed* — and keeps what you typed in the form. A picture
that did go in can't be taken back from here, and the message says when that's happened; if
putting things back fails too, it says that and asks you to open the editor again to look.

Afterwards, the item is read back from Plex and both the values and the locks are checked
against what was asked for — nothing is shown as changed unless Plex really took it, and no
padlock is shown for a lock Plex didn't actually apply. Two fields behave differently, and
StormAmp says so instead of pretending:

- An album's **album artist** goes in and moves the album to that artist, but Plex reports no
  lock for it either, so a later scan can put it back from the files' tags. Renaming the
  artist itself changes it everywhere and does lock.

A **release date** is a whole date, `2003-03-24`. A year on its own is refused rather than
padded out to the 1st of January — that's how libraries end up with every album sitting on New
Year's Day. Look Up fills it in from MusicBrainz and Tidal, which give whole dates; TheAudioDB,
Last.fm and Discogs know only the year, so they leave it alone.

Tag fields (the genres) are compared as a set, ignoring order and case, because Plex hands
them back in its own order — reordering them is no change at all. The change shows in the
library straight away, and the whole library is read again in the background so search and
sorting catch up.

A **cover**, **background** or **picture** can come from a file on your device (JPEG, PNG or
WebP, up to 8 MB) or, for the cover and picture, from one of the providers below; Plex fetches
a provider's picture itself. An album's background is the wide picture behind it in Plex's own
apps.

### Look Up

**Look Up…** in the editor asks the providers you've chosen and shows their matches beside what
Plex has now, field by field — *Year: empty → 2006* — with **Use** on each line, **Use All Of
This** for a whole match, and **Use This Cover** for its picture. Nothing is saved until you
press Save, so you can take one field from one provider and another from another and check the
form first. The search words start from what Plex has and can be typed over.

The providers (`infoproviders.py`):

| Provider | Key | What it's good for |
| --- | --- | --- |
| MusicBrainz + Cover Art Archive | none | Names, release dates, track and disc numbers, genres, album covers |
| Wikipedia | none | Artist biographies, in the article's own opening words, and its picture |
| Tidal | your own Tidal sign-in | Album covers and artist pictures, titles and years |
| TheAudioDB | an API key | Artist biographies and pictures, album covers, genres |
| Last.fm | an API key | Genres from listeners' tags, short biographies, album covers |
| Discogs | a personal access token | Years, genres and styles, labels, covers, artist profiles |

Keys are yours: you make them yourself and paste them into **Settings › Library › Information
Providers**, which also says which providers Look Up uses. Each is kept encrypted on the
StormAmp PC (Windows DPAPI, like the other keys here), is never sent back to any page, and only
ever goes to the provider it belongs to. Every request says it's StormAmp and waits its turn —
MusicBrainz asks for no more than one request a second, and the rest are kept to a polite pace
too — so a look-up takes a moment rather than troubling a free service. Providers are asked at
the same time as each other, and one that's down or refuses only loses its own results.

Pictures are fetched by the server, never by the page (the app only loads images from StormAmp
itself), and only from the providers' own image addresses.

### Fix the Whole Album

**Fix The Whole Album…** (and **Fix The Whole Artist…**) takes one provider match for everything
at once. It shows every change it would make — the album's own fields, its cover, and each
song's title and year where the provider has a running order (MusicBrainz, Discogs and Tidal
do) — each on its own row with a tick box, and **nothing is written until you press Apply
Changes**. Songs are lined up with the provider's running order by disc and track number; any
that don't line up are left alone and counted in a note, rather than guessed at. Everything
ticked for one song or album is written to Plex in one go, and the same report of what Plex
took follows.

## Activity

The pulse button in the header shows what's going on, like Plex's own Activity: its badge
counts what's happening now, and it opens a list. **Everyone** has it: the owner sees
everyone's (it says "Everyone's", and each row says whose it is); anyone else sees only
their own ("Yours"): what they're playing, their read-along text and Tidarr downloads, and
downloads to their device. The owner can switch it between **Mine** (only their own: one with no
one's name on it, such as a Tidarr download started outside StormAmp, counts as theirs) and **Everyone**
at the top of the list; the badge follows it, and each device remembers it.

At the top is **Quick Settings**: **Play** your favourite playlist (by its name), **Identify Song**, Party and the owner's **Dashboard**
(the first three were header buttons: moved here, so the top row has room); on phones, Settings is the little gear opposite its heading.

- **Playing now**: music playing anywhere on the Plex server (StormAmp, Plexamp, Plex, on
  any device and for anyone it's shared with), with who, on what, and how far in, and what
  StormAmp's players have on that Plex doesn't hear of: audiobooks, Tidal songs, and anything
  when Report to Plex is off (from the players' Play on… reports; a paused one stays listed
  15 minutes, one that's closed drops off within a minute). Click a song to open its album in
  the library, a book to open its page. Someone listening in Plexamp or Plex who has never
  signed in to StormAmp is only in the owner's list. Your own StormAmp players have a
  **Control** button on their row: that one becomes the player this page's bar drives (its queue
  carries on; nothing is moved there). A Chromecast shows the button only on the device casting
  to it, since that's the only one that can tell it anything. Where Plex shows the same song
  (a Chromecast fetches its songs through StormAmp, which Plex sees as a session), it stays one
  row: Plex's, told which player it is - the speaker's name rather than Plex's idea of the client.
- **Syncs** to Tidal and YouTube Music (with progress), and how the last one ended.
- **Uploads** to YouTube Music, and how they ended.
- **YouTube Music downloads**: songs and music videos downloading with yt-dlp, and how they ended (an artist's
  videos asked for at once are one row, with how many are done).
- **Tidarr downloads** waiting, downloading or failed (with who asked for each, since
  StormAmp last started). One downloading has a progress bar and its percentage (Tidarr
  reads it from tiddl's "Total Progress" every 2 seconds; an older Tidarr doesn't say, and
  the bar just shows it's busy, as it does while one's processing). One held up by Tidal's
  rate limit says when it tries again.
- **Read-along text**: the audiobook whose text is being made (how far, which file), those
  waiting their turn, and how the last ones ended (made, stopped, or failed and why). A row
  opens the book.
- **Downloads to this device** (playlists and albums for offline).
- **Library**: a re-read from Plex, and **Audiobookshelf's library scans**: going (who
  asked for it with Refresh library, or "Audiobookshelf's own" for one it started itself on
  its schedule or on seeing a folder change), then done, with how many new books it found.
  The owner sees them all; anyone else sees the ones they asked for. They're read from
  Audiobookshelf's tasks, as the owner if they're signed in to Books, else as anyone who is.
  A row opens Books.
- **Audible downloads** (Books › Audible): the book downloading now and the ones lately
  downloaded or failed (with why). The owner sees everyone's; anyone else sees their own.
  A row opens Books › Audible.

Finished syncs, uploads, read-along text and library scans stay listed for 15 minutes; a sync or upload row opens its page.
It's checked every 15 seconds, every 3 while something's going on or the list is open, and
not while the page is hidden. If Plex or Tidarr doesn't answer, the list says so (Tidarr is
then left alone for a minute).

## Dashboard

The server owner's overview, like Plex's own dashboard: *Settings › Server › Dashboard* (its
own page, `/dashboard.html`; a new tab on a computer). Only the owner can open it, and it only
reads (`dashboard.py`, `/api/dashboard`, `/api/dashboard/services`).

- **Now playing**: everyone's music, everywhere (Activity's list, every 5 seconds), with how
  Plex sends each stream: direct play, direct stream or converting (and to what), the file's
  format and bitrate, what's going out, and whether the player is at home or away.
- **Server**: how long StormAmp has been up, the PC's processor and memory, StormAmp's own
  memory, and the space on the drives StormAmp, the snapshots, the backups and the music are
  on (Windows' own figures: no extra packages); the Plex server's name and version, and when
  the library was last read.
- **Services**: Plex, Tidal, YouTube Music, Tidarr, Audiobookshelf, Libation (Audible) and read-along: working,
  not set up, or what's wrong (checked once a minute).
- **Library**: songs, albums, artists, hours, songs added this week and month, the share
  never played (by the owner), and the albums added most recently.
- **Plays**, today or over 7, 30 or 90 days or a year, from Plex's play history (everyone's,
  including people who only use Plex): plays per day (a week a bar over a year; each person's
  in its tooltip), the top artists, songs and albums, the latest plays (who, on what), and who's
  listening how much. The history read is kept and only newer plays are read after that, so a
  year takes about 20 s the first time and moments after.
- **People**: the owner and everyone signed in, their StormAmp players (open now or not, and
  what's on), plays in the period, last played, when they first signed in and what they may do.

## Books (Audiobookshelf)

**Books** (beside Library) plays audiobooks from
[Audiobookshelf](https://www.audiobookshelf.org), for the owner and the people the owner
allows (Settings › People › Books), each with their own books and their own place in them.

- **Setting up (the owner, once):** open Books and give the Audiobookshelf server's address
  (like `http://192.168.1.20:13378`). Changing it later (Disconnect, on the sign-in page)
  signs everyone out of Books.
- **Everyone signs in with their own Audiobookshelf account** (their user name and password
  there). StormAmp doesn't keep the password: it keeps the sign-in Audiobookshelf hands
  back, encrypted for this PC (`books.json`, by StormAmp user). With Audiobookshelf 2.26 or
  later that sign-in renews itself as it's used; not listening for longer than the server's
  refresh-token time (a week by default, or as set there) means signing in again. **Sign
  out** forgets it here and there.
- **The page:** Continue listening (what you're part way through, with how long is left),
  then your library as **Books** (sort by title, author or recently added) or **Series**
  (each series with how many books and how many you've finished), or **My Books**: each
  person's own shelf of picks from the shared library. With more than one book library,
  **All Libraries** (first in the list, and the one shown till you choose) is every one of them
  as one list: books, series, search and Refresh Library (`ALL` in `audiobooks.py`: each
  library's whole list is read for the first page, merged and sorted there, and kept ten
  minutes for the pages after). The one chosen is kept on that device, and Back from a book
  comes to it. An ebook-only
  book (EPUB) lists its **Contents**, read from the EPUB itself by the reader's epub.js
  (`rdContents` in `reader.js`; kept on that device for the last 40 books, read again when the
  file's size changes), with ● where you're up to; each opens the reader there. A book's page has a star to put it
  there or take it off (**☆ My Books** / **★ In My Books**; just the star on a phone), and
  every book in a list has its own ☆/★ beside it. A series has one too, in the Series list
  and on its page (**Add Series to My Books**): it adds all the series' books at once, or
  takes them all off; it's half-lit when only some are in. My Books sorts by when it was
  picked, title or author, holds up to 500, and its search box only looks in it, as you
  type. Its series filter (**All series**, each series in it, or **Not in a series**) shows
  just that series' books, in series order. It's kept by StormAmp (`prefs.json`), not Audiobookshelf, so
  the library stays one shared folder that everyone sees. A book Audiobookshelf no longer has
  just drops off. A series' page lists its
  books in order and plays the one you're part way through, or the next you haven't finished.
  A book's page has **Resume** (or Play / Play again), **From the start**, **Mark Finished**
  (**Finished ✓** once it is: click it to mark it not finished), its description and its chapters (a chapter plays from there).
- **Visualiser themes** (2026-12-03): a book playing brings its theme the way a song does, from the same lists, by its
  title, its series or its author: a Harry Potter book the Harry Potter theme, a book of The Empyrean (or by Rebecca
  Yarros) Fourth Wing, a Halo or Star Wars novel theirs. A theme can have words for books alone (`books` in
  `viztheme.js`, as Fourth Wing's series), never matched for songs. Each book's tracks carry its series' names
  (`series`). The visualiser menu's picks and *Match Themes To Songs* work for books as for songs. Where the visualiser
  shows a book: the web on a computer, the Windows app and the Android app; a phone's browser (the iPhone) and the TVs
  show none for books, as before.
- **Search** (from two letters) finds books by title, and by author, narrator or series:
  Audiobookshelf finds those as authors, narrators and series, so their books are listed
  under "By …", "Read by …" and Series. Only the list changes as you type.
  The library's search box (at the top) looks in Books too: under the music, a **Books** section
  lists the books (audiobooks and ebooks) and series that match in each of your book libraries,
  the same way (title, author, narrator, series), up to 12, with Play (or Read) on each and
  **Search Books for "…"** to see them all in Books. It's asked separately, so the music never
  waits for Audiobookshelf; it's left out when Books isn't yours, you're not signed in to
  Audiobookshelf, there's no connection, or nothing matches (`books.js` bkFind).
- **Refresh library** (beside Search, for Audiobookshelf admins only: it's their rule) has
  Audiobookshelf look in the library's folders for new books now, rather than on its own
  schedule. Use it, for example, after Libation has downloaded a new book. The button says
  Scanning… until Audiobookshelf's scan is done, then the list fills again. Others don't
  see the button.
- **Playing:** a book plays like an album of its audio files, on this device or on any player
  in **Play on…** (another browser, the phone app, the TV, a Chromecast), from where you're
  up to. Books play as they are: shuffle and repeat are turned off for them, and there's no
  loudness levelling or crossfade. The player bar tags it **Book**; its ⋮ goes back to the
  book's page, or marks it finished. Books aren't kept ahead for offline (they're big).
- **Next and back go by chapter** (by file, for a book without chapters). Back goes to the
  start of the chapter first, and to the chapter before if pressed again within 3 seconds.
  Next on the last chapter plays the **next book in its series** (from where you're up to in
  it); back on the first chapter goes to the **previous book**, at its last chapter. A book
  that isn't in a series stops there and says so. This is the player bar, Now Playing, the
  keyboard's and phone's media keys in the browser, and Play on… remote control. In the
  Android app, its own controls (lock screen, headphones, the car) still go by file.
- **Where you're up to** goes back to Audiobookshelf as you listen (every 10 seconds or so,
  and at once on pause or stop), so its own apps carry on from there, and it's marked
  finished when you listen to the end (the last 10 seconds count). **Mark Finished** does it
  by hand, keeping where you're up to; it stays finished while you listen on from there, and
  going back more than 30 seconds, or Play again, unmarks it. This happens whatever
  Settings › Report to Plex says (that's only for Plex), in the browser and the Android app. Not yet while casting to a Chromecast: Resume there picks up from
  where the last other player left it.
- **Ebooks:** a book with an ebook file in Audiobookshelf has **Read** (or **Carry on
  reading**) on its page, and a Download button. An ebook-only book has a book icon instead
  of Play in the lists, "N% read" instead of a length, and Mark Finished; it's in Continue
  listening while you're part way through. A book with both audio and an ebook shows a
  small EPUB or PDF tag.
  - **EPUB** opens in StormAmp's reader, which uses epub.js, the library Audiobookshelf's
    own reader uses (epub.js 0.3.93 and JSZip 3.10.1 from npm, checked against npm's
    checksums, with their licences, in `static/vendor`, loaded the first time you read). Turn pages
    with the ‹ › at the sides, the arrow keys or Page Up/Down, or a swipe. Contents jumps to
    a chapter, and A− / A+ change the text size (kept on this device). It's in the app's
    colours, with the book's own styles. **Where you're up to** goes back to Audiobookshelf
    as you turn pages, and at once on closing, so its own reader and apps open at the same
    place. It's kept apart from your listening place in the same book. At the end, the
    reader offers **Mark Finished**.
  - **PDF** opens in the browser's own PDF viewer, in a new tab. A browser without one,
    such as the Android app, downloads it instead. Its place isn't synced.
  - **Other formats** (MOBI, AZW3, CBZ...) download, to read in another app.
- **↓ Download** (offline): on a book's page, saves its audio files (as they are, not
  converted) and its EPUB or PDF on this device, like a playlist's download (see Downloads
  under Player; in the Android app the audio is kept by the app, with the same retries).
  With no connection, Books lists the downloaded ones ("No connection: the books downloaded
  here", and an **On This Device** row on Books' home page when online); each plays from
  where you were up to, with its chapters, and its EPUB opens in the reader. Where you get to
  with no connection (listening or reading) is kept on the device and sent to Audiobookshelf
  once there's a connection again, with when it was: the server keeps it only if nothing
  newer was saved for that book since (from another device, say), so an old offline place
  never overwrites a newer one. It's also kept when StormAmp or Audiobookshelf is away (a
  restart, say) or you've been signed out, and sent later: StormAmp passes a kept place on
  before answering, so the device lets it go only once Audiobookshelf has it (or has newer). Marking finished needs a connection. Downloaded books aren't
  in Android Auto's Downloaded folder (the car would start them at the top of a file). A
  downloaded PDF opens from the device in a browser; in the Android app, with no
  connection, it may not open.
- Not yet: podcasts, playback speed, a sleep timer, books in
  Android Auto.
- **Read-along text:** a book's words in Now Playing's **Read Along** tab as it's read
  (highlighted and scrolling along; tapping a line goes there). Open on a file whose text
  isn't made yet while its book's is being made, the tab looks again every 15 seconds and
  shows it once it's done. It's made on request: the
  owner presses **Make read-along text** on a book's page, and StormAmp's transcriber
  (`transcriber/`, Whisper on a computer with an NVIDIA graphics card) works through the
  book's files one at a time. On a 3090 that's about a minute per hour of book. The page shows
  how far it's got, and Activity lists it too (Stop keeps what's done; Carry on finishes it
  later). Before the text starts coming it says what's happening: sending the audio, waiting at
  the transcriber, starting. Books wait their turn, and a restart carries on where it left off
  (a file the transcriber's already working on isn't sent again). The text is the book's, so everyone who plays
  it sees it. Names can come out spelt wrong. It's kept in `readalong\` in the data folder.
  - **Setting up (once):** see [transcriber/README.md](transcriber/README.md) for putting the transcriber on the GPU
    computer. Then, on any book's page, **Set up read-along text…**: its address (like
    `http://192.168.1.20:9300`) and its key (the file `key` in its folder), which StormAmp keeps
    encrypted for this PC.
  - **Letting others make it:** the same dialog (**Transcriber…** on a book's page) lists
    everyone who has signed in to StormAmp; tick who else can make read-along text (the same
    tick as Settings › People). They make
    it for books in their own Audiobookshelf (the audio comes as them) and can stop what they
    started. Only the owner can remove text, stop someone else's, or change the transcriber
    and who's ticked.
  - **In the ebook's words:** when the book also has an EPUB in Audiobookshelf, the
    transcript is lined up with it (`ebooktext.py`), and Read Along shows the ebook's own
    sentences: names spelt right, its punctuation, paragraphs and chapter headings. Each
    sentence appears at the time its words were read. Whisper's transcript still gives the
    timing, so it's as close as Whisper's lines, not word-perfect. Narration that isn't in
    the ebook (the narrator's intro, credits) keeps Whisper's words, in italics. Parts of
    the ebook that aren't read (contents, notes) are left out. Lining up happens once, in a
    second or two, after the text is made. Text made before this is lined up the first time
    someone opens the book's page or plays it, so nothing is transcribed again.
    The book's page says how well they matched ("In the ebook's words, 97% of the narration
    matched"). Under 60% it's taken to be another edition, or an abridged one, and Whisper's
    words are used, with the reason given. **Use Whisper's words** (on the book's page, or
    at the foot of Read Along) switches back, for all books on this device. PDFs and other
    formats aren't used. It's kept in `readalong\<book>.ebook.json`, and Remove deletes it
    too.
- How it works (`audiobooks.py`): each file is a queue track with ratingKey
  `abs-<file ino>-<book id>` and albumKey `abs-<book id>`, so every player streams it from
  `/api/stream/…` (StormAmp fetches it from Audiobookshelf as the person listening, Range and
  all) and shows its cover from `/api/thumb?a=…`. The players' Now Playing reports
  (`/api/timeline`) for a book's file go to Audiobookshelf (`PATCH /api/me/progress`) instead
  of Plex; positions in a file's first 3 seconds don't count (a resume reports 0 before it
  seeks). `/api/books/near/<id>` gives the books either side in its (first) series, and
  `POST /api/books/finished/<id>` `{finished}` marks it.

### Audible (through Libation)

**Books › Audible** (the link beside Sign out) lets each person allowed Audible (Settings ›
People, with Books) link their own Audible account. Their Audible books then download into the one shared audiobooks folder
Audiobookshelf watches, and new ones arrive as they buy them. Downloading is done by
StormAmp's Libation helper (`libation-helper/`; how to set it up is in
[libation-helper/README.md](libation-helper/README.md)). It runs in
Libation's Docker image on a Docker host, in place of the plain Libation container.

- **Setting up (the owner, once):** open Books › Audible, choose **Set up…**, and give the
  helper's address (`http://192.168.1.30:9310`) and its key (the file `helper-key/key` in
  `/opt/libation`).
- **Linking:**
  1. Type your Audible email and choose your store (Australia unless it's another).
  2. Open Amazon's sign-in page, sign in, and paste back the address the page ends on. "Page
     not found" is normal there.
  3. That address goes to Libation, which keeps Audible's sign-in. StormAmp never sees the
     password and doesn't keep the address.

  If Libation is busy downloading a book, the page waits for it, then shows the sign-in.
- **Who links what:** one Audible account per person, and each account to one person. An
  account that's already signed in at Libation (set up there by hand, like the owner's) can
  be linked only by the owner, since no one else has proved it's theirs. The owner sees those
  under **Signed in at Libation, not linked here**: **Link To…** links one to whoever's it is
  (anyone with Books and no link yet, the owner too), without signing in again. Its books then
  show as theirs. Unlink undoes it, but also signs Libation out of the account.
- **Your Audible books:** each one with Downloaded, Waiting, Downloading now, Couldn't download
  (with why) or Not in your Audible library now. A downloaded one opens the search for it in
  Books.
  - **Check Now** looks for new books in your account and tries failed ones again.
  - **Check Everyone** (the owner, under Everyone's links) does the same for every linked account at once.
  - On its own, the helper checks everyone every 30 minutes.
  - A book that fails 3 times waits for a Check Now or Check Everyone.
- **No double-ups:**
  - A book two people both own is one book in Libation, so it's downloaded once. It's listed
    under whoever's account Libation found it in first.
  - Books already downloaded aren't downloaded again.
  - Keep Libation's own Audiobookshelf upload turned off.
- **Audiobookshelf** scans as soon as new books are downloaded, as the owner, if the owner is
  signed in to Books as an Audiobookshelf admin. Otherwise its own folder watching or
  schedule finds them.
- **Into My Books:** a book downloaded through your account goes in your My Books by
  itself, once Audiobookshelf has scanned it in. StormAmp checks each minute, and finds it by
  the ASIN in its folder's name (Libation's `Title [B0…]`) or in its details.
  - Each one goes in once. Take it off and it stays off.
  - Books Libation downloaded before you linked count too (from your account's book list),
    but only if you're allowed Books. Ones still waiting or failed go in once downloaded.
  - One that isn't found in Audiobookshelf within 2 days is given up on (the server log says so).
  - What's waiting and what's done is kept in `audible-shelf.json`.
- **Unlink** has Libation forget that account's sign-in. Its books stay in the library. The
  owner sees everyone's links and can unlink anyone.
- Activity lists the downloads (see Activity). The dashboard's services list shows the
  helper. It's kept in `settings.json` `"libation"` (the key encrypted for this PC), and
  who's linked to what in `audible.json`.

## Tidal

The **Tidal** mode (beside Player and Editor; the owner, and anyone allowed **Sync Playlists**)
keeps copies of chosen Plex playlists on Tidal, for when Plex is down. Plex is the master: one way only, nightly (after 3 am, or at start-up if that
was missed) and on **Sync now**.

Setting up (once):
1. At [developer.tidal.com](https://developer.tidal.com/dashboard), in your app's
   **Settings**: add the redirect URI the page shows (`https://<your address>/tidal/callback`;
   each address you sign in from needs its own) and turn on the scopes
   `playlists.read`, `playlists.write`, `search.read`, `user.read`.
2. Paste the app's **client ID** on the page (the secret isn't needed: sign-in is OAuth
   with PKCE), then **Sign in with Tidal**. The tokens are kept DPAPI-encrypted in
   `settings.json`.
3. Tick the playlists and press **Sync now**.

Everyone's own Tidal (2026-11-15): anyone you allow **Sync Playlists** (Settings › People)
gets the Tidal tab too, for their own playlists on their own Tidal account. They press
**Sign In with Tidal** - no client ID or developer steps: they sign in through your Tidal app
(one app, everyone's sign-ins), on a phone as well as a computer. Their tokens, choices and
nightly setting are kept in `tidal-people.json` beside `settings.json` (DPAPI-encrypted, as
yours are), their matches and copies in `data\tidal.<them>.json`; they're synced each night
like yours. Setting up the Tidal app stays yours, and a new client ID signs everyone out
(their sign-ins went through the old one). Each address people sign in from needs its redirect
URI on your app: if Tidal shows them error 11102, their page shows the address to add. Taking
the tick away stops their syncs; their copies stay on Tidal. Tidarr (search, playing and
downloads) is still the one Tidal account - yours - whoever uses it.

### Back to Plex

The other way round (2026-11-15, `downsync.py`), on both the Tidal and YouTube Music pages, for
everyone who has the page: under the Plex playlists, **Back to Plex** lists your own playlists on
the service. Tick one and it's copied to a new Plex playlist of the same name, kept in step every
night and on **Sync Now** (its own button and nightly tick). The service is the master for these:
songs added, removed or moved there are done in the Plex copy, songs put in the Plex copy by hand
are taken off again, and it's renamed with the service's. Its description is the service's, with a
line saying StormAmp keeps it in step. Unticked, the Plex copy stays as it is.

As strict as the copies the other way:
- Only songs surely in your library go in: ones the copies the other way already paired with a
  library song (surely, or by your choice), or ones the library's matcher is sure of (the same
  test as playing a service playlist's songs from the library). Each playlist's page lists every
  song with a mark: ✓ in Plex (and which library song, where its name differs), ? to review (with
  the library songs it might be: **Use** one), ✗ not in your library, ⊘ the service won't play
  it, – left off (**Leave Off**), = in it twice (Plex hides repeats, so it's in once). **Look
  Again** forgets a choice. Choices are kept for that song, in every playlist.
- Tidal songs not in your library can be downloaded with Tidarr, for those allowed **Download**
  (Settings › People): **Download Missing**, or **Download** on one song. A song is downloaded
  once: StormAmp keeps which songs each download brought (60 days, `tidarr-got.json` beside
  `settings.json`), so the same song asked for another way (alone after its album or single, or
  an album whose songs all came already) is left out, and you're asked whether to **Download
  Again** (for one that's missing or went wrong). One that failed in Tidarr is always tried again.
  Pressing **Download** yourself also looks in the library (as the Tidal pages mark songs and albums): one
  downloaded before that the library hasn't got any more is just downloaded again, unless that was under an hour
  ago (Plex may not have read it in yet: asked, as before). Tidarr's finished downloads it still lists count as
  downloaded before, not as "already in Tidarr's queue" (`RELOOK_AFTER`, 4 Dec 2026). The playlist then waits
  for them (two days at most) and syncs again by itself once the library has been read again.
  YouTube Music songs not in the library (and ones to review) can be looked up on Tidal, by
  those allowed **Download**: **Find on Tidal** on one, or **Find Missing on Tidal**. It's as
  strict as the copies to Tidal (artist and title searched, scored on title, artist, album and
  length; through your Tidal sign-in, kept a day): a sure one is **On Tidal** and **Download
  Sure Ones from Tidal** gets them all; a maybe is shown to check before its **Download**;
  Atmos-only editions aren't offered (Tidarr can't get them). Then they wait as above.
- YouTube Music's own version (2026-11-30, the reverse of **Upload Missing**): for those allowed
  YouTube Music **Download** (Settings › People), a YouTube Music playlist's ✗ songs have
  **Download**, and its page **Download Missing (n)**, which get the song from YouTube Music with
  yt-dlp into the music folder, as the library's own YouTube Music downloads do. Tidal's
  **Download Missing** works the same way, through Tidarr. Both are buttons only: nothing downloads
  by itself at a sync. Only ✗ songs go, checked again by the server with the syncs' strict matcher
  just then (`app.sync_download`, POST `/api/<svc>/from/download` and `/both/download`): one already
  in your library, one to review (?), left off or unplayable is skipped and said, so nothing you have
  is downloaded again. More than 25 at once asks again with the count (**Yes, Download All n**); 200
  at most a press. The playlist then waits for them as above, its line says how many downloads are
  on the way, and each goes into the Plex copy in its place once the library has it. A YouTube Music
  song with no album is filed under its own title, so the tags it was downloaded with are kept
  (`fetched`, 60 days) and matched as strictly as the playlist's entry. Nobody gets a download they
  couldn't do before: Tidal needs Tidal **Download** and Tidarr set up, YouTube Music needs YouTube
  Music **Download** and yt-dlp installed; Spotify has neither. Not yet tried against real Tidarr,
  yt-dlp or Plex picking the files up.
- **Find Missing Songs** (2026-12-18, `findmissing.py`): a setting on each playlist brought back to
  Plex, and on each Both Ways playlist, for any service (Spotify too), offered only to those allowed
  Tidal **Download** or YouTube Music **Download** (Settings › People; nothing is granted by it, and it's
  asked again at every run). Off unless turned on. Choose where: **Tidal, Then YouTube Music**, **Tidal
  (Tidarr)** or **YouTube Music (yt-dlp)**; only the ones you may use are listed. After each sync of that
  playlist (nightly, Sync Now, or when downloads arrive), or on **Find Now**, its ✗ songs are looked for:
  never one to review (?), one in the library, or one the owner deleted from it (see Deleting songs).
  - **What downloads by itself** (the user's rule): only the playlist's own song from its own service, the
    exact one: a Tidal playlist's song with Tidarr, a YouTube Music playlist's song (that same video) with
    yt-dlp. Nothing of a Spotify playlist ever downloads by itself.
  - **Found on another service** (every Spotify song, or a Tidal song found on YouTube Music): a sure match
    (artist, title, album and length, by the matcher the copies to Tidal use: `tidal.choose`, "auto") is
    listed under **Songs Looked For** with the version found and a **Download** button (and **Download All
    Found (n)**). Nothing is sent until you press it. The server checks each one again first: still offered,
    still ✗ not in the library, its version not in the library under other tags, and you still allowed
    (POST `/api/<svc>/find/download`; not while a sync runs). A maybe is listed as *only maybe found*, with no
    Download; a Dolby Atmos-only Tidal edition isn't offered.
  - Tidal lookups use the owner's Tidal sign-in (`app.tidal_match`, kept a day); YouTube Music's use the
    signed-out search (`ytmfind`). 40 songs are looked up per playlist per run; the rest at its next sync. A
    song on its way is skipped, one found is offered for a week before it's looked up again, one not found
    is looked for again after a week, one sent that never came after three days; Tidarr and yt-dlp leave out
    what they've queued or got before.
  - Once downloaded, the tags it's filed with are kept (`fetched`), so the playlist's strict matcher knows it
    when Plex has it, and it goes in at the next sync in its place. The page says what was found (where),
    sent, on its way, downloaded and added, not found and only maybe found; Activity has a line for each run.
  - Kept in `<service>-find.json` beside the sync's own files; routes GET/POST `/api/<svc>/find`, POST
    `/find/now` and `/find/download`. Tested with stand-ins only (`tests/check_findmissing.py`): not yet tried
    with real Spotify, Tidal, YouTube Music, Tidarr or yt-dlp.
- Each write is the editor's own Apply (`apply_changes`): a snapshot of the Plex copy first (in
  your backups folder), the fewest removes, adds and moves, then the whole playlist read back.
  One that doesn't read back right is an error, and the next sync tries again. Nothing changed:
  nothing written, no snapshot.
- Held back (2026-11-20): the service sending an empty list for a playlist that had songs is an
  error, and nothing is changed. A sync that would take as many songs out of the Plex copy as
  Both Ways' guard allows (its setting: by default a third of it or 10 songs, whichever is fewer), and at least 3, or every song in it, is held: the page says how many, and the
  playlist's page has **Sync Anyway**, which makes that one sync as it was shown: if other songs would go by
  then, or the copy has changed, it's held again with the new count. The nightly tick and
  **Sync Now** count a night as done only once the sync was accepted (one already running: it
  tries again next time).
- The Plex copy is made once at least one of its songs is in the library (Plex can't make an
  empty playlist). Deleted in Plex, or deleted on the service, it stops being brought back and the other
  side is left as it is (since 18 Dec 2026; before, a Plex copy was made again). Plex not answering is an
  error, never a reason to make a second one.
- Never round in a circle: the service's copies of your Plex playlists aren't offered (or taken)
  here, and the Plex copies made here aren't offered (or sent) the other way.
- Kept beside the copies the other way: `tidal-down.json` / `ytmusic-down.json` (yours), each
  person's in the data folder (`tidal.<them>-down.json`, `ytmusic.<them>-down.json`). Activity
  shows them as **Tidal → Plex** (or YouTube Music). It runs after the sync the other way, never
  alongside it.

### Both Ways

The third way (2026-11-15, `twoway.py`), on both pages: a Plex playlist and a Tidal (or YouTube
Music) playlist kept as one, edited on either side: **Both Ways** in a playlist's menu in the
**Playlists** list (below), or **Sync Both Ways** on a playlist's own page. **New Playlist** makes
a new, empty one in Plex and on the service at once (Plex won't make an empty playlist, so it's made
with one song that's taken straight out again; if that fails, nothing is kept). One Plex playlist
goes Both Ways with one service only (2026-11-27): a second service, or one that already brings it
back, is refused, since two services writing one Plex playlist would undo each other (copies out to other
services are fine: 2026-12-08, below). The guard is under
**Settings**. Add to Playlist offers only the Plex half of one synced both ways, not the service's as
well (2026-11-21: the service's playlist list marks them, `bothWith`; a song added in Plex goes across
at the next sync).

**One Playlists list** (2026-11-21, in place of a section for each way, where one playlist could show
in all three): each service's page lists every playlist once - Plex's, then the service's own, by name
so two of the same name sit together, the synced ones first - each with a menu of how it syncs:
**Not Synced**, **To <service>** (a Plex playlist's copy kept there), **To Plex** (one of the service's
brought back) or **Both Ways**. Smart and shared Plex playlists only go to the service. A copy isn't
listed apart from what it's a copy of; one synced both ways is listed once, on the side it came from.
- **More than one service** (2026-12-08, the user's rule): any Plex playlist can be copied out (**To
  <service>**) to several services at once - one Both Ways with another service, or brought in from one,
  too. Each copy is its own: its own record in that service's file (`tidal.json`, `ytmusic.json`,
  `spotify.json`), its own sync, removals and hold-back; a change on one service's copy never reaches
  another's, as Plex is the master of them all, and copies never write back, so they make no circle. Only
  one service may write into a Plex playlist (**To Plex** from it, or **Both Ways** with it): a second is
  refused (`direction.written_elsewhere`, from `twoway.link` and turning one round).
- The list is in groups (2026-12-08, the user's ask): **On Plex** (Plex's own, shared ones and any
  deleted in Plex included), **On <service>** (the service's own), **Plex Smart Playlists**, then
  **Synced With Another Service**; a Both Ways one goes by the side it came from. The filter box
  searches them all, and hides a group with nothing left in it.
- A Plex playlist not synced with this service but brought in from another of theirs, or Both Ways with
  it, is listed apart, under **Synced With Another Service**, with how; its menu offers only **Not
  Synced** and **To <service>** (no greyed choices), as does a copy here of one another service writes.
  One only copied to another service is listed with the rest, says so ("Copied to …"), and offers every
  way. One synced with this service too says "also …". (2026-11-21: read from the other services' own
  status, `/api/<service>`, as the page opens.)
- Changing between two ways, or stopping Both Ways, asks first and says what happens to songs. From
  Both Ways to one way keeps the same pair (`TwoWay.unlink(then="copy"/"back")`: the two remembered as
  copy and master, so nothing is made again); the master's songs are what the copy gets at its next
  sync, so the songs only on the other side at the last sync come off (the question gives how many).
  So the question offers, ticked, **Sync both ways once first, so both sides match**: the server syncs
  it both ways once more and only then makes the change (`TwoWay.switch_after_sync`, `syncFirst` on
  `/both/unlink`; it carries on if the page is closed). The row says "Syncing both ways once, then…"
  meanwhile. If that sync doesn't go through (an error, or held back), nothing is changed and the row
  says so (`switchError`).
  From one way to Both Ways: the first sync puts the two together, taking nothing out; the order and
  the name come from whichever of the two has more songs (the user's rule, 2026-11-21), the other's own
  songs kept beside their neighbours there. The same number: the side it came from, as before.
- **Turning one round** (2026-11-25, `direction.py`): a playlist synced one way can be made to go the
  other way - **To Plex** on one copied to the service, **To <service>** on one brought back into Plex
  (Both Ways rows offer both directions too). The same two playlists: neither is made again, and the
  new master's songs are what the other gets from then on. Smart playlists show **To Plex** greyed, with
  why: they can't take songs from the service. Ones shared with you don't offer it: only their owner can. Every service (Tidal, YouTube
  Music, Spotify) can be read and written, so each direction is offered for each.
  - It asks first, **Turn It Round?**, from a preview read just then (`POST /direction/preview`, only
    reads): the songs that would come off the new copy (named) and go on it at the next sync, with and
    without the merge, the songs that stay on one side, and whether that sync would be held back.
  - **Merge first** is ticked (the user's choice): the two are linked Both Ways for one sync, which
    gives each side the other's songs and takes nothing out, then it's one way, the new direction
    (`TwoWay.switch_after_sync(otherwise=)`). If that sync doesn't go through, it's put back as it was
    and its row says why ("Direction not changed: ..."). The same if StormAmp is restarted during that
    sync: what to go back to is kept with the link (`switchBack`), and it's put back when the server
    next starts (`TwoWay._after_restart`). No other sync of that service can start while a direction is
    being changed (`twoway.Claim`). Unticked, the next sync makes the copy match
    the new master, as any one-way sync does.
  - Songs the new master can't have (a service song not surely in your library, a Plex song the service
    hasn't got) are treated as any unmatched song (the user's rule): they aren't on the copy, so they
    come off it at its next sync, and the usual hold-back still holds a sync that would take off a lot.
  - Turned round so Plex is the master: each Plex song keeps the service song it
    was brought back from (seeded as the copies' match, where there's none of their own), so the same
    song stays rather than another version; and StormAmp's "Kept in step with ..." note comes off the
    Plex playlist's description. The other way, the service's "Copy of my Plex playlist" note isn't
    copied into Plex.
  - **It came from**: the side that wins a tie if it ever syncs both ways (the order or name changed on
    both). The user's to choose, in the question; by default the new master. It's kept with the one-way
    sync (`origin`) and used when it's linked Both Ways again; Both Ways to one way asks it too.
  - No circles: a Plex playlist another of your services already copies into (To Plex there, or Both
    Ways with it) can't become a copy here too - two masters would undo each other; it says to change it
    there first. Nothing changes while a sync is running.
  - Tested with stand-ins only (`tests/check_direction.py`, `tests/check_direction_page.py`), never
    against the real Tidal, YouTube Music, Spotify or Plex.
- **Held back, every way** (2026-11-21): the guard in Settings (a share of the playlist or a number of
  songs, whichever is fewer) holds a sync back whichever way it goes. Both Ways when a side loses that
  many since the last sync; a copy in Plex (To Plex) or on the service (To the service) when the sync
  would take that many off it at once, or empty it - at least 3 songs for those. A held one says so in
  amber, and its page has **Sync Anyway**, for exactly what was shown (`Backup.put` hold, `let_through`).
- **Sync Everything** (2026-11-21, above the service tabs when someone has more than one service) does
  Sync Now on every service they have, in turn from the page (`/api/<service>/syncall` each); one not
  signed in, with nothing set to sync, or syncing already is named in the message and the rest go.
- One **Sync Now** runs all three ways that have playlists, one after the other (`/syncall`,
  `Service.sync_all`; they never run alongside each other), and one **Sync every night** turns all
  three nightly syncs on or off.
- Then a filter and New Playlist, the list, and **Settings** and **How It Works** folded at the end.

**The Services tab** (2026-11-15): the header has one **Services** tab in place of a tab each for Tidal,
YouTube Music and Spotify; inside it, a tab for each service the person has (it opens on the one last used).
A tab order saved from before puts Services where the first service was. Each service's page has
**Account** and **Playlists** (2026-11-21; before, a section for each way), each folding away (open or
shut kept on each device). One already copied one way is
linked to its copy and stops syncing one way; a new one gets its other side made. The first sync
puts the two together, removing nothing. Then every night and on **Sync Now**:
- A song added on either side goes on the other; one removed on either side is removed from the
  other (removed on one side and moved on the other: removed).
- The order and the name come from the side that changed them since the last sync. When both did,
  the side the playlist came from wins: Plex for one made in Plex or copied from it, the service
  for one brought back from it (Plex, if that isn't known). Each playlist's page can say otherwise:
  **When both change the order or the name**, Plex wins, or the service does, for that playlist.
- **Name lengths (2026-11-21).** A playlist kept in step with a service, any way (copied there, brought
  back, both ways), has a name no longer than the service takes: Tidal 250 characters, YouTube Music
  150, Spotify 100. Kept in step with more than one, the lowest wins, so the name is the same
  everywhere. The editor won't apply a longer name for one (it says which service and its limit), and
  a sync that finds a longer one - renamed in Plex itself - cuts it in Plex too. A new playlist has no
  limit until it's ticked; its first sync cuts it if need be.
- Songs only one side can have stay on their side, and their absence on the other is never taken
  for a removal: a service song not in your library (or only maybe), or a library song the
  service hasn't got (or only maybe, or won't take). Videos and songs the service won't play stay
  on it. They're looked up again at each sync, so once one is downloaded, chosen or found it goes
  across. A playlist's page lists every song in order, as at the last sync, marked ⇄ when it's on
  both sides, with filters (All, Needs a Look, On Both, Only in Plex, Only on Tidal); one on one side
  says why, with **Use** for the maybes, and **Download** / **Find on Tidal** for those allowed to
  download (2026-11-22: only the one-sided songs were listed before). **Download Missing (n)**
  (2026-11-30) gets every ✗ song only on the service at once, Tidal's with Tidarr and YouTube
  Music's own version with yt-dlp, as Back to Plex's does (above): only ones not in your library,
  never one to review, and the link's line says how many are on the way. Once in the library each
  goes into Plex in its place and is paired with the service song it came from, so it's never sent
  back as a new one. **Refresh Songs** reads both
  playlists now and adds what's changed on either since the last sync, under **Since Last Sync**: a
  song added on one side (+, after the rest) or taken off one (−), which the next sync carries across.
  It only reads: nothing is synced or written (`TwoWay.songs(live=True)`, `GET /both/songs/<id>?live=1`).
- **Pull down to refresh** (touch screens, as in the library) on any of a service's sync pages: a
  playlist copied to the service reads Plex and its copy there again (as **Check**; the copy isn't read
  while a sync is going); one brought back to Plex reads the service's playlist again; one synced both
  ways does **Refresh Songs**; the list of playlists reads Plex's and the service's again (`/lists?fresh=1`),
  and every synced playlist, both sides (`Service.refresh_all`, `GET /refresh`). Each row then says what
  the next sync would change, until that playlist syncs again: a copy to the service "Now: 25 songs in
  Plex · 24 on Tidal · 1 to go on Tidal at the next sync" (and songs to look up, or to come off); one
  brought back to Plex, songs to go into or come out of Plex; Both Ways, what was added or taken off
  each side since its last sync. One that can't be read says so on its row. It runs in the background
  (`POST /refresh` starts it, `GET /refresh` follows it), each row filled in as it's read: Both Ways,
  then the ones brought back, then the copies, smallest first (a 2000-song Tidal copy takes minutes).
  A copy, or one brought back, that the service says hasn't changed since it was last read (Tidal's
  last-changed time, Spotify's snapshot, all from one read of their playlists) isn't read again: Plex's
  side always is. YouTube Music doesn't say, so its are read every time.
  Only reads: nothing is synced. (`pullToRefresh` in `app.js`, shared with the library; `tdPull` in `tidal.js`.)
- The matching is the other two's, as strict: only sure matches cross.
- **The deletion guard:** when either side would have a third of the playlist or 10 songs fewer
  than at the last sync, whichever is fewer, counting both sides' changes put together (songs gone
  from it there, and those it loses because they went from the other side), nothing is written, and
  the page says so: **Sync Anyway** does it. Each person sets their own share and number under Both
  Ways (those are the defaults; at least one song, so in a playlist of three or fewer any removal
  is asked about).
  A side deleted altogether (since 18 Dec 2026) stops it syncing: the other side is left as it is, a
  playlist of yours like any other, and the server's log says so. It's never taken for "delete the other
  too", and never made again. Plex not answering, or being signed
  out of the service, is an error, never a deletion; a playlist missing from the service's list is
  asked about itself before it's taken as deleted.
- A song the service withdraws isn't a removal: Spotify lists one as an entry with no song, and it
  stays in the Plex playlist (marked "Spotify withdrew it", and not sent back). Spotify doesn't say
  which song an empty entry was, so when more songs went than it shows empty entries, the sync is
  held and asked about: **Sync Anyway** takes them all out of Plex too.
- On a first sync, a service playlist is only taken as empty without reading it when the service
  said its count was 0 (YouTube Music sometimes leaves the count out; that isn't taken as 0).
- A song on the service's playlist more than once is asked about (Both Ways keeps each song once,
  as Plex does). **Sync Anyway** takes out the repeats shown. If the repeated songs or their counts change, the app asks again. When Plex's read-back after a write doesn't
  match, the last sync's record is kept, so the next sync does it again rather than taking a song
  Plex didn't take as removed. A song in the Plex playlist that StormAmp's library doesn't know yet
  stays in it. A write to either side that fails partway marks that side (`dirty` in the link), and
  the next sync puts back songs missing there rather than taking them as removed (Spotify takes out
  every copy of a song to remove a repeat, then puts the staying one back: if that fails, this is
  what brings it back).
- Plex is written with the editor's Apply (a snapshot first, read back after), the service with the
  same writer as the copies (read back after). Nothing changed: nothing written.
- A smart playlist can't sync both ways (Plex makes it from rules). A playlist that syncs both
  ways isn't offered for either one-way sync. **Stop Syncing Both Ways** leaves both as they are.
- Kept in `tidal-both.json` / `ytmusic-both.json` beside the others (each person's own in the data
  folder). Activity shows them as **Tidal ⇄ Plex**. Only one of the three runs at a time.

How it works (`tidal.py`):
- Each Plex track is searched on Tidal (artist and title, then title alone) and the
  candidates are scored like Import matching (title, artist, album, length). The answer
  is kept in `tidal.json` beside `settings.json`, so each song is looked up once (again
  if its title, artist or length changes in Plex; not-found songs are retried after 30 days).
- Only confident matches go to Tidal. Opening a playlist on the page lists every song
  with a mark: ✓ on Tidal, ↻ goes on at the next sync, ? to review, ✗ not found,
  ⊘ not playable on Tidal (in your country), – left off, = in the playlist twice (Tidal
  has it once), … not looked up yet. Filter by mark; **Needs a look** shows the ? ✗ ⊘ ones.
  Any song opens (its button, or a click anywhere on its line) to pick the right Tidal song,
  paste a Tidal track link, leave it off, or **Look again** (searches Tidal afresh,
  replacing an earlier choice). Its title, artist and album link to the library's pages, and
  ‹ › come back to the list (the Tidal and YouTube Music pages are back/forward steps too).
- "On Tidal" is what the Tidal copy held when last synced or checked (**Check on Tidal**
  reads it again, without changing anything). The same song on the single and
  the album isn't a doubt; the explicit version is preferred unless Plex's title says Clean.
- Each Plex playlist gets its own new, unlisted Tidal playlist with the same name (never
  one already on Tidal); renamed when Plex's is. Its description is the Plex playlist's
  (first 500 characters; a short note if there's none). Covers can't be copied: Tidal
  keeps uploading pictures to its own apps. A sync removes what isn't in Plex
  (including songs added on Tidal by hand), adds what's missing, then moves songs into
  Plex's order, moving as few as it can. It then reads the playlist back and reports an
  error if it doesn't match, naming the songs on it that shouldn't be and the ones missing from it
  (2026-11-21). A read-back that doesn't match is read once more after 5 seconds first, as YouTube
  Music can show a playlist as it was a moment before. YouTube Music refusing to take a song off is
  an error naming the song, and so is an entry with nothing to remove it by (one greyed out there):
  take those off in YouTube Music itself. YouTube Music sometimes puts a song in as another video of it
  (the one it plays now): that song is taken as added, under that video, and the match is changed to it
  so later syncs keep it (2026-11-22; before, it was taken off and added again every night, and the copy
  called wrong). Both Ways does the same, and remembers that video as the song's on YouTube Music, so it
  isn't taken as removed there. Deleted on one side only - the copy on Tidal, or the Plex playlist - it stops being copied and the
  other side is left as it is, as one of your playlists (since 18 Dec 2026; a copy deleted on Tidal used to
  be made again, and one deleted in Plex waited on the Playlists list for you to choose). "Deleted" is only
  ever the service's or Plex's own "no such playlist": one merely missing from a list is asked for by
  itself, and left alone for that sync if the answer isn't clear. Playlists marked Deleted in Plex before
  then still have their menu: **Not Synced** or **To Plex** (its copy brought back into Plex).
- Each song goes to Tidal once per playlist. Songs Tidal lists but won't add (not
  available in your country) are reported. **Sync this playlist** syncs just one.

### An artist's releases on Tidal (their page in the library)
An artist's page in the library has **On Tidal** under the music videos: their releases on
Tidal that Plex hasn't got, newest first, with the last year's marked **New** and highlighted
at the top (four older ones, then "N more"), and **Tidal Page ›** for Tidal's own page. Each
opens Tidal's page for it, to play or (with Tidarr) download. It shows for anyone allowed to
search Tidal (Settings › People), when the owner's Tidal is signed in.
- **What counts as had** (`tidal.releases_missing`, checked in `tests/check_tidal.py`): an album
  in Plex by them of the same name, an edition aside (deluxe, remaster, clean; "X - Single" is
  X), but not another recording (a live or remix album is its own); a single, if Plex has
  that song by them. Releases crediting them as one of the release's artists, first or not (a
  collaboration single such as "Carrie Okay, salem ilese, Alna, LØLØ": since 2026-12-18, Tidal's `artistIds`;
  before, only ones naming them first), not ones whose songs merely feature them. A
  release's editions show as one: the stereo, explicit one with the most tracks, dated by its
  first edition.
- **Tidal's side is kept** (`tidal_lib_artist` in `app.py`): the artist found by name for a
  day, their releases for six hours; what Plex has is checked every time.

### Download an artist's releases (Download Releases)
For anyone allowed to download with Tidarr (**Download** in Settings › People, the same as any
Tidarr download), an artist's Tidal page and the **On Tidal** heading on their library page have
**⬇ Download Releases**. It opens a box with:
- **All Releases**: every release on Tidal crediting the artist (albums, EPs, singles,
  compilations, live ones, collaborations they're credited on), not ones they're only a guest on.
- **Studio Albums Only**: albums only, never live releases. EPs, singles and compilations
  (Greatest Hits, Best Of, Anthology, The Collection, B-Sides, Rarities…, or Tidal calling it
  one) are left out unless **Include Singles**, **Include EPs** or **Include Compilations** is
  ticked (a live one of those still isn't taken). Tidal has no "live" type, so live is read
  from the title: "(Live)", "[Live …]", "- Live", "Live At/From/In/On …", "Live!", a title
  that's just "Live", "Unplugged" and "In Concert". A title that only starts or ends with the
  word ("Live After Death", "Greatest Hits Live", but also "Live Through This", "Long Live") is
  decided by its songs: StormAmp asks Tidal for the album, and it's live if half or more of
  its songs say "Live" (kept six hours; if Tidal doesn't answer it's taken as not live). A
  word with "live" inside ("Alive") never counts.
- **Skip Acoustic** (with either): also leaves out anything with "Acoustic" in its title.
The box lists what will be queued, newest first, and what's left out and why (in your library,
already in Tidarr, downloaded before, Dolby Atmos only for someone not allowed Atmos), and it
changes as you pick. **Download N** queues the albums in Tidarr; only the ones listed go, and the
usual Tidarr checks still apply. A release's editions count as one (the stereo, explicit one with
the most tracks). The rules are in `artistdl.py` (`app.py` `tidal_artist_dl`, `POST
/api/tidarr/artistdl`), checked in `tests/check_artistdl.py` with a made-up discography. It's the
web page's, so the Android app (which shows the same page) has it too.

**The album comes first.** An album or EP counts as in your library only if you have all its
songs ("you have 4 of 5" otherwise, and it's listed): having its title track's single (or a song or two) doesn't stop the album being
downloaded. And a single or EP whose songs are all on an album that's being downloaded, or that
you have, or that's in Tidarr or was downloaded before, is left out ("On <album>"), so the
album's version is the one you get. A "Radio Edit" counts as the album's song; a remix, live or
acoustic version doesn't. StormAmp reads the albums' songs from Tidal for this (kept six hours,
four at a time, so the first look at a big artist takes a few seconds); a single Tidal doesn't
answer for is kept.

### Following artists: their new releases on Tidal and YouTube Music
Anyone allowed to search Tidal can **☆ Follow** an artist: on their page in the library (with the
buttons at the top, since 2026-12-15; it was on On Tidal's heading) or on Tidal's page for them, or
with **Follow Artist** / **Unfollow Artist** in a song's, album's or artist's ⋮ menu anywhere (since 2026-12-16;
the main artist: a song's album artist, Tidal's first named; `tidal.js` `folItem`). StormAmp (`follows.py`, its `watch` thread) asks the
owner's Tidal about every followed artist every 6 hours, a few seconds apart, while Tidal's
signed in; a release it hasn't seen for them before, out in the last 90 days, goes to each
follower's **New Releases**. What an artist has out when first followed is only noted, and a
new edition of an old release (deluxe, clean, Atmos) isn't news (`release_key`).
A release is theirs when Tidal credits them on it anywhere, not only first (`artistIds`; since 2026-12-23, when
Alesso & Pendulum's FADE came only from YouTube Music because Tidal names Alesso first); someone else's
compilation that only has a song of theirs isn't.
- **YouTube Music too** (2026-12-09, one Follow for both, Tidal's first): every followed artist is
  also looked up on YouTube Music by name (`ytmfind`, signed out) every 6 hours, for whoever may
  search YouTube Music. Tidal is asked first, and one Tidal already knew before it was news isn't
  news from YouTube Music for anyone who may browse Tidal (and has Tidal on in Settings › New
  Releases). Which of the two tells you, and which comes first, is below. YouTube Music gives only a year: a
  release is news when first seen and from the year 90 days ago or later. An artist Tidal hasn't
  got (Follow finds no one on Tidal), or anyone allowed YouTube Music but not Tidal (the same Follow
  at the top of the page, filled in by `ytmfind.js`), follows by name: `{"id": "ytm", "name"}`, kept as `y:` and the name
  as compared. Each release says where it's from (`src`), and opens there. YouTube Music's have a download button too
  (2026-12-26, the owner's: "add the download button"; `⬇ Single`/`EP`/`Album`, for anyone allowed YouTube Music
  downloads), the same as Download Album on its page (`ytmfind.js`, `YtmSel.dlAlbum`). They're drawn by `ytmfind.js`'s own
  album row (`YtmSel.folRow`; 2026-12-26, the owner's: "the tidal ones and yt releases should be the exact same
  features"), so a tap shows the songs under it and its ⋮ is the search's, as Tidal's rows, with Go to (the artist's Tidal page,
  or for one followed by name their YouTube Music channel). Each row has a **✕**
  (Dismiss; 2026-12-26, the owner's: "need a way to dismiss new releases") that takes it off New Releases for good:
  `POST /api/follow/forget {"id"}`, and it's kept in that person's `"gone"` (service, artist id and release key), so
  it isn't told from that service again. Only that service's copy goes (2026-12-26, the owner's: "If I dismiss a YTMusic
  release I still want to see the tidal release if I didn't download the YT one and vice versa"): the other's, named in
  its `also` until then, is listed in its place, already seen, and one found later is told as new. Once either is
  downloaded and in Plex, neither is listed.
- **Only the artist followed, not others of that name** (2026-12-23, the owner's: "Hide incorrect artists"): YouTube
  Music is searched by name, so a French Pendulum's "Arc no. 8" was news for Pendulum. Each artist there is a channel
  (`ytmfind` keeps each release's `credits`, name and channel id), but one artist can have more than one. The followed
  artist's channels are the ones whose releases Tidal or the library has (`known["ytm|<id>"]["channels"]`); a release
  from any other channel, for an artist followed on Tidal, is looked up on Tidal (a search, a handful at most each
  check), and left out only when Tidal credits it to someone else and not them. That channel is then noted as
  another artist's (`"others"`), so its releases are left out without asking again, and New Releases it told of
  before are taken off (each row keeps its channels, `ych`). Tidal not knowing a release, a release with no channel,
  or an artist followed by name only: kept, as before. Once their own page there is known, Tidal's word isn't the last:
  a channel with three or more releases and none of the titles on their own page (or in the library) is another
  artist's, whatever Tidal says, since Tidal can put two artists of one name under one id (2026-12-26: Tidal's Glare,
  the shoegaze band, had six singles of a Korean GLaRe's too, so GLaRe's 쫄지말go! was news for the band).
- **Each service checked against the other** (2026-12-23, the owner's: "If YT music sees it as a new release, make sure
  it checks against tidal as well, and vice-versa. Even if one service isn't 'new'"): a new release from YouTube Music
  is looked up on Tidal (`tidal_find`) and a new one from Tidal on YouTube Music (`ytm_find`, a handful each check),
  and the other's copy goes with it however old it is there: the one from the service they put first is shown, the
  other under *Also on*. Alesso & Pendulum's FADE was out on Tidal in February and news from YouTube Music (which
  gives only a year) in December; Tidal's copy, too old to be news, was never told. Each check also puts its copy
  with any release the other service told of before, so ones told before this get theirs at the next check.
- **Settings › New Releases** (2026-12-18, the owner's: "I do want to avoid double ups. But I have a preference
  for tidal as it's higher quality"): each person chooses which services tell them (*From Tidal*, *From YouTube
  Music*, each on or off; only the ones they may use show) and *Tell Me First From*. Tidal first and both on until
  they change it. A release (the same title, kind of recording, single/EP/album and who's named:
  `follows.release_key`) is told once per service at most. One the service they put second told of first is told
  again, once, when the first one has it: **Now on Tidal** (in the toast, the Android and Windows notifications, and
  under its title in Following), and it takes the other's place in New Releases, with an *Also on YouTube Music* link
  to the copy told of first (`also`). One the first service told of first isn't told from the second at all. A
  service switched off tells nothing, and what it told before is hidden while it's off. Kept in `follows.json`
  (each person's `services`: `order`, `off`), `POST /api/follow/services` (`{order, on}`), and `GET /api/follow`
  says it (`services`). `python tests\check_follow_services.py` checks it with fake Tidal and YouTube Music answers.
- **What you have isn't news** (2026-12-15): a YouTube Music release the library already has is
  noted but never news, and one from before is left out of New Releases (`app.ytm_release_owned`):
  an album or EP of that name by them (an edition, "- Single", "(Official Audio)", "Artist - Topic"
  and punctuation aside, as `tidal._release_key` compares), or a single whose song is on any of
  their albums. Live, remix, acoustic and collaborations are still their own releases.
- **What's in Plex already isn't listed** (2026-12-24, the owner's: "hide new releases already in a plex library"):
  Tidal's too, which stayed listed with a ✓ before (`app.release_owned`). An album or EP is left out once Plex has as
  many songs of it as Tidal's; one you have part of stays, marked ✓. A single is left out when its song is on any of
  their albums. Libraries unticked in Settings › Library › Music Libraries count too, those shared with that person.
  One left out is noted as seen, so nothing tells of it, and it's listed again if its songs leave Plex.
  `python tests\check_follow_owned.py` checks it with a made-up library.
- **Library › Following** (first in the artists list, with how many are new): New Releases,
  newest first (ones not shown before marked New; marked seen once shown), each opening
  Tidal's page for it, and the artists followed with ★ Following to stop. Unfollowing takes
  that artist's releases off too.
- **The page** says "N new releases from artists you follow" (Show, Dismiss) as it opens, and every
  half hour while open, until Show or Dismiss is pressed: then those releases are marked told
  for that person on the server (`POST /api/follow/told`, `{ids}`), so they don't pop up again
  on any of their devices. They stay New in Following; a release found later pops up once.
- **Activity** lists the ones not seen yet under **New Releases** (they count in the Activity
  button's number too). Tap one to open its page (Tidal's or YouTube Music's), ✕ to clear one, or **Clear** for
  them all (`POST /api/follow/seen`, with `{id}` for one). Clearing only marks them seen: they
  stay in Library › Following.
- **The Android app** (`FollowCheck.kt`) asks every 3 hours in the background (Android's
  JobScheduler, with a connection) and notifies each new release once (four or fewer: one
  each; more: one for all); tapping opens Following. Its first check only notes what's there.
  It needs StormAmp's notifications allowed on the phone, and Settings › Notifications' New releases
  switch on.
- `follows.json` (beside settings.json) keeps it; `tests/check_follows.py` checks it.

### Playlists made on Tidal

Once signed in to Tidal, the owner's own Tidal playlists are listed (the backup copies too, marked "copy")
under **On Tidal** (opening one switches to Player), with their covers and descriptions. Opening one shows
its songs: those in the library (matched like Import, or a near-identical copy on another
album) play as usual; the rest are greyed out with ↗ to open them on Tidal. A long playlist
takes a while to read the first time (about a minute for 1,500 songs); after that it's
kept until it changes on Tidal or the library is re-read.

**Add to Playlist** (a song's ⋮ menu, an album, or selected tracks) lists these too, under
"On Tidal", below the Plex playlists. Not the backup copies: Plex is their master, so add to
the Plex playlist and the song reaches Tidal at its next sync. Choosing a Tidal playlist adds
straight away, at the end: each song is found on Tidal as for the backup (and the match is
kept for it). If Tidal has more than one song it could be, nothing is added until you pick
(**Listen ↗** opens each on Tidal); your pick is also used for the backups. Songs already in
the playlist are skipped, and the playlist is read back afterwards to check. The message
says which songs Tidal doesn't have or won't play here.

### Downloading with Tidarr

With [Tidarr](https://github.com/cstaelen/tidarr) (a self-hosted Tidal downloader) connected,
songs in your **On Tidal** playlists that aren't in your library can be downloaded (by you, and
anyone you let in Settings › People).
Set it up in **Services › Tidarr**, the owner's page of its own (a tab after the services' own and before
StormLight; nobody else sees it, and the server keeps `/api/tidarr`, `/api/tidarr/setup`, `/api/tidarr/forget` and
`/api/tidarr/scan` to the owner). *Settings › Services › Tidarr › Open…* goes there too. Tidarr's address
(**http://** or **https://** from the drop-down, then e.g. `192.168.1.20` and port `8484`, its usual one) and its API key (in Tidarr's settings
dialog). **Save** checks the key, then keeps it DPAPI-encrypted in `settings.json`; if it won't do, why is said under
the boxes and the address and key stay as typed. Give Tidarr its own Plex settings (`PLEX_URL`, `PLEX_TOKEN`,
`PLEX_LIBRARY`) so Plex scans as soon as a download finishes; otherwise new songs wait for Plex's next scan.

- **Find On Network** (beside the address) looks for Tidarr on this server's own home network and lists each one
  found, with **Use This** to fill in its address. It asks port 8484 (Tidarr's default) of every machine on each
  private IPv4 network the server is on (each taken as its /24, at most four), and a machine counts only if it answers
  Tidarr's own sign-in check (`GET /api/is-auth-active`, which needs no key, with `{"isAuthActive": …}`), not just for an
  open port. One look at a time, 12 seconds at most; asked again within 20 seconds, the last answer is given again.
  Nothing else is sent, no key included. `POST /api/tidarr/scan` (`tidarr_scan` in `app.py`, `tidarr.find_on_network`).

- A greyed-out song has **⬇** beside its ↗: **Download This Song** or **Download the Album**.
  The playlist's header has **⬇ Download missing (n)**: just the songs, or their whole albums.
- Playing an **On Tidal** playlist (with Tidarr connected): its header's **▶ Your library first ▾** picks where
  songs play from: your library's copies with Tidal's (through Tidarr's player) for the songs you don't have,
  or **All from Tidal**. Songs playing from Tidal have a TIDAL tag; a song's ⋮ plays its other version.
  If Tidal can't play a song you have, your library's copy plays instead (and a message says why).
  Tidal songs with no copy are skipped, but after three in a row that won't play, the player
  stops rather than skipping through the whole playlist (Tidarr's Tidal sign-in gone, say).
  Same in the Android app (TidalTest).
- **Dolby Atmos editions.** Tidal lists an album's Atmos version as a separate album. When a song
  or album's media tags are only `DOLBY_ATMOS` (or `SONY_360RA`), there's no stereo version under that
  id, and Tidarr can't use it: its downloader (tiddl) skips Atmos songs, so the download finishes with
  nothing ("Path does not exist"), and its player can't play them. So matching for the backup and Add
  to Playlist picks the stereo edition when Tidal has one (an Atmos-only edition is still listed, marked,
  to pick by hand). Atmos-only songs and albums show *Dolby Atmos*, with no ⬇ or Tidarr ▶ (Tidal's
  preview still works), and aren't counted in Download missing. An Atmos album page has **Find the stereo
  edition**, which searches for the artist and title. Songs already matched before this keep their match.
  Songs already on their way aren't asked for twice.
- Each song shows how Tidarr is getting on: queued, downloading, filing (Tidarr's tagging and
  moving), downloaded (waiting for Plex), or failed (⬇ again to retry). Once Plex has scanned
  the new files, StormAmp reads the library again by itself and the songs play like the rest
  (the open playlist checks every 20 seconds while it's waiting). The Library page on screen is
  drawn again whenever the library has been read again, so a song just downloaded joins the
  search's results where you are - no need to search again. The page's timers don't run while
  the app is away, so coming back to it catches the downloads up at once.
- Searching the library (2 characters or more) also searches Tidal: under your library's
  results, **On Tidal** lists Tidal's artists, albums (**⬇ Album**) and songs (**⬇**: the song
  or its album), with progress shown the same way. Tidal is asked separately
  (`/api/tidarr/search`), so the library's results never wait for it.
- A Tidal artist opens their page (popular songs, then Albums and EPs & Singles, newest first);
  an album opens its songs, with **⬇ Download album**. Both are in the browser's trail, so Back
  works (`/api/tidarr/artist`, `/api/tidarr/album`).
- Songs already in your library show ✓ and their ▶ plays your copy (an album page's
  **▶ Play yours** plays all of them). Once a download is in Plex, the page notices by itself
  (it checks every 20 seconds for up to half an hour) and shows ✓.
- **What's Tidal's and what's yours.** Everything of Tidal's carries the same **TIDAL** badge the
  player bar uses for the song it's playing: on Tidal's artist, album and song rows among your
  library's results, on a Tidal album's and artist's page header, and in the trail at the top of
  the page. Tidal's own pages don't repeat it on every row - their header and trail already say it.
- **Open In Library** takes you from Tidal's copy to your own, on the rows of albums and artists you have. A Tidal
  album's and artist's own page has it as an **Open In Plex** button, first of those under the Play row (30 Dec 2026),
  with **Open On Tidal ↗** further along.
  A song you have has its ✓ as the button (its ⋮ has **Open In Your Library** too), which opens
  your copy's album with the song in view. Where only some of an album's songs are yours, the album
  has no copy of its own to open, so the header says "You have N of these (each ✓ opens yours)"
  and each song's ✓ opens the album yours is actually on. On an album's page a song is ticked only
  for your copy on that album: one you have only on a single (or another album) isn't ticked, so it
  can be downloaded, and says "You have it on “…”" under its name. One you have on a single of its
  own (a release named as the song, by the same artists, any length) says "You have the single
  version", or "You also have the single version" when the album's copy is yours too. StormAmp matches an album by its title
  and artist (an edition in brackets doesn't count), an artist by name, and a song as Import does.
  Everyone a release names counts, so a collaboration is a release of its own: "Hey There Delilah
  feat. LØLØ" (2026) isn't the "Hey There Delilah" of 2006, whichever of them you have. Plex puts
  a guest in the name and Tidal among the artists; both are read the same way. A guest only the
  service names (Plex often drops one) still counts as the song you have. Where Plex names only
  the lead as the album's artist and the service names everyone on it, the release is read both
  ways, so a collaboration single you have isn't offered to you again.
- The other way round, a library album's page has **Find On Tidal** beside Get Info: it searches
  Tidal for that album (other editions, the Atmos one, and so on).
- **Find On YouTube Music** on a Tidal album's and artist's page, and **Find On Tidal** on a YouTube Music
  album's page (2026-12-18): the library's search for that album (its first artist and title) or artist, that
  service's section opened if it was folded (it stays open, as opening it by hand would) and scrolled to
  (`svcFindBtn`, `svcFindOn` in `app.js`). Only where that service can be searched, and not offline.
- **▶** on a Tidal song plays it whole in StormAmp's own player, through Tidarr's player
  (Tidarr streams it from Tidal with its own sign-in: `/api/stream/sign/<id>`, then the signed
  `/api/stream/play/...`; StormAmp relays it at `/api/tidarr/play/<id>`, Range and all, so it
  works away from home too and never sees the Tidal login). Tidarr's player never renews its
  Tidal token (its downloads and its Tidal proxy do), so once it expires every song fails with
  "No playable quality available". When a song fails like that, StormAmp reads Tidarr's Tidal
  sign-in from `/api/settings` (only whether there's a token and when it expires) and asks for
  the song through Tidarr's Tidal proxy (`/proxy/tidal/...`), which renews an expired token; then
  plays it again. The error says which it was: Tidarr not signed in to Tidal, its sign-in expired
  and couldn't be renewed, or the sign-in is fine and Tidal won't stream that song (tested against
  a stand-in Tidarr). From an album it plays on through
  the album (**▶ Play** / **Shuffle**), from an artist through their popular songs; songs the
  library has play from the library. Every Tidal song row (search, artist and album pages) has a
  **⋮**: Play Tidal's version (for one you have: your copy is the fallback), Play next, Add to end of
  queue, Add to playlist… (your copy), Download the song or album, Go to Album or the artist, Open On
  Tidal ↗. (Every song's, album's and artist's ⋮, wherever it is, has one order and one set of names: `player.js` `rowMenu`.) Tidal songs aren't reported to Plex, can't be rated or
  added to playlists, and aren't kept ahead for offline. The player bar and Now Playing tag
  what's playing **PLEX** or **TIDAL** (Tidal songs are tagged in the queue too), the player
  bar's **⇱ Plex** becomes **⇱ Tidal** (opens the song in Tidal), and in the Android app the
  lock screen and Android Auto show "Artist · Tidal". If one won't play, the toast says
  why (`?check=1`): Tidarr not signed in to Tidal, a Tidarr too old to have a player, etc.
  Needs a Tidarr with its own player. It's the unofficial Tidal sign-in Tidarr downloads with,
  so Tidal could stop it working.
- The Android app plays them too (in its own player, so in Android Auto and on the lock
  screen): a queue track with `tidal` streams from `/api/tidarr/play/<id>` (Track.streamUrl),
  isn't reported to Plex or levelled by Plex's loudness, is fetched ahead into the cache like
  the rest, and its cover comes through ArtProvider's `tidal/` links. The web screens offer
  it only to an app that says it can (`StormAmpApp.playsTidal`, class `app-tidal`).
- In an older Android app, and as a fallback, **▶ Preview** /
  **▶ Preview on Tidal** opens Tidal's own embeddable player
  (embed.tidal.com), docked above StormAmp's player, with **Open in Tidal ↗** (whole songs, in
  Tidal) and ✕. It plays 30-second previews only: Tidal doesn't let other apps play its music,
  and the embed's only sign-in is Nostr, not a Tidal account. StormAmp starts it by message
  (`{"commandName": "play"}`, which the embed accepts from the page it's in); a browser that
  won't let a frame start sound before it's been clicked leaves it waiting for its own ▶.
  Opening it pauses StormAmp; playing in StormAmp closes it. The page's security policy allows
  frames from `https://embed.tidal.com` only.
- `tidarr.py` uses Tidarr's API: `/api/save` to queue, `/api/queue/list` for progress,
  `/api/remove` before trying a failed one again.

#### Recently Downloaded (the owner)

**Recently Downloaded** is the first row on the **Library** page, for the owner only: what
StormAmp has had Tidarr download lately, newest first, so each one's details can be fixed while
it's fresh. Nobody else sees the row, and the server refuses the list to everyone else as well
(`GET /api/recent`, owner-only in `API_ROUTES`, like every other owner-only route).

Each row has the album or song, when it came in and who asked for it, and two buttons:
**Edit Info** opens [Edit Info](#edit-info) on that very item, and **Open In Library** opens its
album (a song download opens its album with the song in view). The page is a level in the
library's own trail, so Back works as it does everywhere else.

- **What's listed.** StormAmp's own Tidarr downloads only. Music copied into the library by
  hand, or downloaded in Tidarr itself, isn't here.
- **How far back**: **7 Days**, **30 Days**, **90 Days** or **All**, remembered on the device,
  30 days to begin with. What StormAmp downloaded with Tidarr is kept 60 days
  (`tidarr-got.json`, `TidarrGot.DAYS`), so **All** means those 60 days.
- **Needs Info.** A row is tagged with anything the library is missing for it — *Year*, *Art*,
  *Album Artist*, and *Album* for a single song — read from StormAmp's own library index, so
  nothing is asked of Plex to draw the list. Genre isn't checked there (it isn't in the index);
  the editor shows it when the row is opened.
- **One download, one row.** An album and each of its songs are the one download, not a row
  each. The name comes from what Tidarr called it, kept with the download as it was queued, so
  a row still reads properly long after Tidarr's own queue has been cleared; for a download from
  before that (17 November 2026), the name comes from Tidarr's queue while it's still listed
  there, and failing that StormAmp asks Tidal what that download was and keeps the answer, so
  an older row reads as its album or song rather than its Tidal number. A download Plex hasn't got yet says where it is instead — *Downloading…*, *Waiting in
  Tidarr*, *Not in Plex yet*, or that Tidarr couldn't get it — and has no buttons until it
  arrives. Tidarr being off or out of reach only costs those words: the list still shows.
- An **API key** of yours with **Read** rights can fetch the list too
  (`GET /api/recent?days=30`); because the route is still owner-only, only the owner's own key
  gets it and anyone else's is refused. `recent.py` sorts out the downloads; `app.py`
  (`recent_downloads`) matches each to the library, the same matching the Tidal pages use for
  "you have this".

#### Dolby Atmos from Tidal, made stereo

Tidarr's tiddl gets stereo only unless its `config.toml` (Tidarr's config folder, `.tiddl/config.toml`)
has `[download] atmos_filter = "allow"` (or `"only"`); then a release Tidal has only in Dolby Atmos
comes down as Dolby Digital Plus (E-AC-3, about 768 kbps, a 5.1 bed with the objects folded in) in an
.m4a, which Chrome, Brave and most phones can't play. `atmosconv.py` makes each one stereo:
- Every 10 minutes it looks in the artist and album folders of Plex's music folders that changed since
  the last look, at each .m4a/.mp4's sample description (`stsd`: the codec's four letters, read from
  the file's start, or its end where the header is there). Only there: the letters turn up by chance in
  the audio itself (a library check found two such false alarms before this). A file is left until it
  has stopped changing for 2 minutes.
- ffmpeg's E-AC-3 decoder folds it to stereo (`-downmix stereo`, with the mix levels in the stream) into
  a 24-bit FLAC beside it with the same name, tags and cover. It's checked (FLAC, two channels, the same
  length within 1 s, the title and cover kept); only then does the Atmos file go to the Recycle Bin (if
  that fails, the FLAC is removed, so Plex never lists the song twice), and Plex scans that album's folder
  (`Plex.scan_folder`, a partial scan). It's a stereo mix of a lossy surround mix: fine to listen to, not
  a stereo master, so the matching still prefers a release's stereo edition where Tidal has one.
  A network drive (or a `\\server` path) has no Recycle Bin, and a local drive's may be turned off or too small for
  the file (looked at since 11 Dec 2026); Windows would delete it for good,
  so there the original is moved instead into `.atmos-originals` in the music folder, in its own
  artist and album folders (a rename, never a copy; the dot keeps Plex and the Atmos look out of it),
  and deleted from there 30 days later (`atmosconv.KEEP_DAYS`; the log says which).
  Which happens where, with StormAmp and Plex on Windows or Linux:
  [Making Dolby Atmos songs stereo](docker/README.md#making-dolby-atmos-songs-stereo).
- **Dolby Atmos editions on their own:** wherever Tidal's results are listed (search, a Tidal artist's page, a library
  artist's *On Tidal*, Following's new releases), Tidal's Dolby Atmos editions (`atmos`: separate albums, and their songs,
  with no stereo under them) are in a **Dolby Atmos** section of their own after the rest (tidal.js `tdrAtmosSec`). A release
  in stereo with Atmos as well stays in its usual place, with its tag. On a library artist's *On Tidal*, a release
  you haven't got that has an Atmos edition lists that edition in the Atmos section too (`tidal.releases_missing`;
  it isn't counted twice).
- **Atmos songs in your library are tagged** (2026-12-04): a song whose file is Dolby Atmos (Plex says E-AC-3, AC-4
  or TrueHD: `plex.track_from_meta`, `"atmos": true`) shows a purple **Dolby Atmos** tag, and a stereo FLAC made from
  Atmos here (`atmos.json`'s converted files: app.py `_mark_atmos`, `"atmos": "stereo"`) an outlined **Atmos** one;
  in song lists, on album pages (the album's heading too) and on the player. Files already in the library get it
  when the library is next read again from Plex (it is, whenever Plex's library changes).
- **Tags on Tidal results:** songs and albums Tidal has in Dolby Atmos as well as stereo show a
  *Dolby Atmos* tag (`hasAtmos`, from Tidal's mediaTags), and Atmos editions *Dolby Atmos only*
  (`atmos`), each explaining itself on hover. StormAmp asks Tidarr for tiddl's `atmos_filter`
  (`GET /api/tiddl/config`, every 10 minutes in the background and when Services › Tidarr opens;
  only that one value is read from the TOML) and sends it to the pages with whether the
  converter is on (`/api/session` `atmos`). An Atmos edition gets ⬇ only when Tidarr allows Atmos
  (`allow` or `only`); playing one through Tidarr's player stays off either way.
- AC-4 Atmos (which ffmpeg can't decode), a song whose .flac is there already, and anything that fails
  the check are left as they are and listed. State is in `atmos.json` beside the settings.
- **Services › Tidarr › Dolby Atmos**: the switch (*Make Dolby Atmos downloads stereo*, on unless turned
  off: settings `atmosStereo`), what's been made stereo lately and what couldn't be (two scrolling lists:
  each song's title, artist · album, when, and how far it was raised), and **Convert Now**:
  the whole music folder, Atmos songs from before too. Those aren't converted otherwise (the first start
  only takes what comes in after it), because Plex takes each stereo copy as a new song: the Atmos one's
  ratings, plays and playlist places don't carry over. Convert Now says so and asks first.
- **Telling Atmos downloads** (2026-12-04): the phone's "Tidal downloads finished" note ends "· stereo" or
  "· Dolby Atmos (12 songs, being made stereo)": Atmos songs in the music folder since those downloads started,
  still Atmos or made stereo since (`atmosconv.Converter.atmos_since`; someone else's download at the same time
  can be counted too). A fresh .m4a Plex hasn't analysed yet (it does one song first, the rest later) is labelled
  Dolby Atmos from the file itself (`_mark_atmos`, `_noCodec`), so the whole album shows it, not just one song.
- **Louder** (2026-12-04, settings `atmosLoud`): Atmos music is mixed to about -18 LUFS (Dolby's rule) and folding it
  to stereo loses more, so the copies came out near -25 LUFS against -7 to -9 for stereo masters. Each album folder is
  measured as a whole (ffmpeg `ebur128` on every song ready in it, `atmosconv.album_gain`) and all its songs get the
  same gain, kept with the folder for songs that come later. *As loud as stereo releases* (`match`, the default):
  raised to -9 LUFS, an `alimiter` holding peaks to -1 dBFS. On The Warning's "Six Feet Deep" that was +16 dB, about
  1% of samples touched, nearly all by under 2 dB (it measured -10 LUFS after). *Louder, as far as the peaks allow*
  (`peak`): only the gain that keeps the loudest peak at -1 dBFS (+11.5 dB there), nothing else changed. *As they
  come* (`off`). Files already converted aren't changed.
- Tested with `tests\check_atmos.py` (5.1 E-AC-3 files made by ffmpeg in %TEMP%; nothing of the music
  folder's) and a throwaway server whose converter saw only a made-up folder.

#### Music videos from Tidal

The owner can download music videos from Tidal with Tidarr too:
- An artist's page has **Find more on Tidal** by its music videos row (shown even when there are
  none yet). It lists Tidal's videos of the artist (`/api/tidarr/videos/artist/<rk>`: the artist
  found on Tidal by name, then their videos), each marked *your song* (a song in the library),
  *you have it* (the artist has that song's video already) or *on its way*. The ones of songs in
  the library you haven't a video of come ticked; **Download** queues the ticked ones in Tidarr
  (type `video`).
- A song's **⋮** (library lists, the player and Now Playing) has **Find music video on Tidal…**
  (`/api/tidarr/videos/track/<rk>`: Tidal's search for the artist and title, kept to that song by
  that artist).
- Tidarr can only save into the music folder, so `mvmove.py` moves each video it brings to Plex's
  **Global music videos path** (Plex's setting, here `M:\Music Videos`), into the artist's
  folder there (the one already there, however it's written, else one with the library's name).
  Each becomes "Artist - Title.mp4" with an .nfo beside it like the others. Tidal's MPEG-TS (.ts)
  is made an .mp4 with ffmpeg, the same streams with nothing re-encoded, so browsers and the app
  can play it. The new file is checked: it must have a picture, sound if the original had it, and
  the same length within 1.5 s. Only then is the original deleted, along with any folder that
  leaves empty. Plex is then asked to look at the artist again. A video asked for here is
  expected (`mvdl.json` beside the settings) and moved as soon as it turns up, wherever Tidarr
  put it. Videos that come with albums ("Artist/[Year] Album/NN Title.ts") move too, unless the
  artist has that song's video already. The mover looks each minute while videos are expected,
  otherwise every 10 minutes, only in artist folders that have changed. A file is left alone
  until it has stopped changing for 90 s. ffmpeg comes from the PATH or winget's folder.
- Each .nfo has the title and artist, plus the album and year of the library's song the video
  is of. That's the artist's song with that title from its first release (`mv_song_info`).
  **Services › Tidarr › Music Videos…** lists the videos in the music videos folder that have
  no .nfo, plus any .nfo StormAmp wrote without an album, and **Write them** writes those. Under it each one is
  listed by name (artist, title and file), in **No .nfo File** and **An .nfo With No Album**, with its own
  **Write** for just that one (`POST /api/tidarr/videos/nfo` with `paths`). The
  title comes from the file name without the artist and the "(Official Video)"-type words, or
  the library's own title when the song is found. Plex itself doesn't read .nfo files; they're
  for other apps (Kodi, Jellyfin and the like) and for keeping the folder tidy.
- **Where they go** (27 December 2026): **Settings › Folders › Music Videos** chooses, for Tidal's and YouTube
  Music's videos alike (`mv_place`, `mvmove.Mover.target`). **Separate Folder** (the default, and what it always
  did) is Plex's music videos folder, as above. **Alongside The Music** keeps them in the music library itself, the
  way Plex links a video kept with the songs: in the song's own folder, named after its file and ending
  **-video**, such as `07 Thunderstruck - Thunderstruck-video.mp4` beside `07 Thunderstruck.flac` (Tidal's that
  came with an album stay in that album's folder, beside their song). A video of a song the library hasn't got
  goes in the artist's folder as `Thunderstruck-video.mp4` (Plex shows it on the artist's page). No music videos
  folder is needed then. The .nfo goes beside each video either way, and **Write them** looks at the ones StormAmp
  put there (not the whole library). Changing it leaves videos already in place where they are. On a Linux
  server, StormAmp Server Setup can set it for the server (`STORMAMP_MV_PLACE`); Settings then says so and
  can't change it. Checked offline by `tests/check_mvplace.py`.
- **Videos Plex hasn't taken in:** Plex only looks for an artist's music videos when it refreshes
  the artist, so a video put in the music videos folder some other way (by hand, say) can sit
  there unseen. Every 10 minutes, with or without Tidarr, StormAmp compares each artist folder
  there with the videos Plex has for that artist (`Mover.catch_up`, `mv_plex_files`). For a folder
  with one Plex hasn't got, or where Plex still lists a video that's gone (deleted or renamed), it
  asks Plex to look at the artist again. It asks once for each new
  state of the folder, so a file Plex won't take isn't asked about over and over; that is kept
  in `mvdl.json` as `plexSeen`. Only folders that changed are compared again. A folder is matched
  to a library artist by its name, so a misspelt folder (`Lynyrd Skynard`) isn't matched until
  it's renamed.
- **Deleted or renamed videos:** Plex keeps listing a video whose file has gone until it next
  looks at the artist. StormAmp leaves such a video out of what it offers, since Plex is on this
  PC and can't play it, and asks Plex to look at the artist again straight away (at most
  once in 10 minutes an artist). If a video fails in Now Playing anyway (a page holding an
  older list), the cover comes back with the song playing on, and the artist's videos are
  asked for again. If that video has gone, the song's other video shows instead, if it has
  one, with nothing said. Only a video still there that can't play says "This music video
  won't play here", and it isn't offered again that session.
- **Showing a new video at once:** whenever StormAmp asks Plex to look at an artist again (a
  video moved in, or the check above), it watches Plex's list of their videos (every 5 s, up to
  3 minutes) till the change is in. Then it forgets what it had of them and says so in
  `/api/status` and `/api/activity` (`videosChanged`). Each page drops what it kept of that
  artist's videos, and if their song is playing, Now Playing looks again, so the video button
  turns up by itself: within 15 s for the owner (Activity), a minute for others. The
  browser doesn't keep its own copy of the list. Tested with scratch folders and a stand-in Plex: one refresh per change, none
  repeated, a failed refresh retried, and an artist added later picked up.
- **Services › Tidarr › Music Videos…** also shows what's on the way, what was moved lately and what
  couldn't be (with why). **Look through the music folder for videos** finds every video in the
  music folder, including the album videos that were there before this (they're left for you, not
  moved by themselves). Duplicates of videos the artist has come unticked, and **Move ticked**
  moves the rest in the background.
- Tested against stand-ins for Tidal and Tidarr, with scratch folders for the music and videos
  folders: a picked video is queued, lands, is made an .mp4 and moved, and Plex is asked to look
  again. A broken file stays put and is listed with why. The duplicate check and the folder
  scan were tested the same way. With the real Tidarr, a video on its own lands as
  `L:\Music\Videos\<Artist>\<Title>.mp4` (an .mp4 already, so it's just copied): the first one,
  P!nk's "Who Knew", was moved and Plex listed it under the artist.
  `Artist/Videos/…` and album folders are understood too.

### Pay Back on Tidal (artists paid for what you download)

Songs downloaded with Tidarr and played from the library aren't Tidal streams, so the artist
isn't paid for them. **Pay Back on Tidal** (Settings › Services, the owner's; off until
you turn it on) fixes that: while you play a library song in StormAmp, the same song plays on
Tidal at the same time, on your own Tidal account, in a hidden Tidal web player on the StormAmp
PC with the sound off. It's Tidal's own player, so Tidal counts the play as it would anyone's.

- **It follows you.** It pauses when you pause, stops when you stop or skip, and moves on when you
  do. When the song ends it pauses there, so Tidal never plays on into songs you didn't hear.
  With two of your players going at once, the one that started last is followed; the other's
  song carrying on never takes Tidal back (its next song, or the followed one stopping, does).
- **Only real listens.** Only your plays (it's your Tidal), only while a player is online and
  reporting (Settings › Playback › Report to Plex on), and only songs with a sure Tidal match: the
  same matches the Tidal sync uses (a song never matched is looked up the first time it plays;
  an unsure match is left until you check it on the Tidal page). Songs played offline and sent
  later are never played back, and a player that goes quiet counts as stopped after 40 seconds; if it comes back on the same song, Tidal carries
  on from where it paused.
  It follows each player's play reports; if they stop coming while the player's Play On status
  still does (every 15 seconds or so), it follows that status instead, so Tidal keeps up with a
  player whose reports got stuck. A status never takes Tidal over from another player that's
  playing.
- **Stand-Ins** (a second switch, off unless you turn it on). A song Tidal hasn't got, or whose
  match is waiting in Review, plays one of the same artist's songs on Tidal instead: one from the
  same album if Tidal has that album, otherwise a different one of the artist's popular songs each
  time. Only when Tidal has exactly one artist by that name (two artists called the same, or none:
  nothing plays, so the wrong artist is never paid), never a Dolby Atmos-only song, and never for a
  song you skipped on the Tidal page. "A feat. B" counts as A; "A & B" is never cut down to A.
  Settings shows which song stood in. The pay goes to that recording, which is usually the same
  artist and label, but not always.
- **Tidal plays in one place at a time.** If you start Tidal itself somewhere else, Tidal
  stops it on the PC. It then waits, and plays nothing on Tidal, not even your next songs, so
  the two never keep interrupting each other. After **Resume After (Minutes)** (in its
  Settings; 120 unless you change it) it takes Tidal back with your next song by itself. Or
  press **Resume Now** in Settings (or **Resume Pay Back on Tidal** in the tray icon's menu on
  the PC) to take it back straight away. Set the minutes to 0 to wait for Resume Now only. The
  wait carries on over a server restart. Tidal has to stay stopped for about 8 seconds before
  it counts as playing somewhere else, so a song ending or the next one loading never does.
- **Signing in.** Turn it on, then **Show Tidal Window** opens the player on the StormAmp PC:
  sign in to Tidal there once (a song that starts while you're signing in waits until you're done). Closing the
  window hides it again; it keeps playing along. On the
  PC itself, the tray icon's menu has **Show Tidal Window** too (it says so if it's turned off).
  Each time the server restarts, the Tidal player starts afresh (hidden, still signed in): the
  old one sees the server's new start and quits, and the tray app starts a new one at once. It also starts a fresh
  one if the player's browser stops or it stops answering (since 11 Dec 2026).
- **What it can't tell you:** whether a muted play pays the same as one you hear, or anything
  about the artist's side; nobody outside Tidal can see that. But you can check that Tidal
  counted each play (below).
- **Live Check.** Every 10 seconds the Tidal player tells the server what Tidal's own page is
  doing: whether it's playing, where its clock is, and which song is in its address. If Tidal's
  clock isn't moving on your song for 30 seconds (stopped, stuck, a different song, or no word
  from the player at all), Settings shows **Not Playing on Tidal** and why, the server log says
  so, and the song is tried once more on Tidal. (Before that, if Tidal's page didn't show the
  song's play button, the player loads the song's page afresh and tries once more itself; the
  song Tidal is on already, played again, is played from the start instead. Tidal's page can
  have more than one player in it, for when it goes on to the next song itself: the Tidal player
  watches the one that's playing, or the one that played last.) When a song doesn't start, the
  server log and Settings say what Tidal's page was doing: the song it was on, stopped or
  playing and where, and how many players the page had. A song's name changing on Tidal's page
  (shown late, or more fully, as in "… (Remastered)") isn't taken for Tidal moving on to another
  song, and **Finished on Tidal** only counts once Tidal's clock has reached the last 20 seconds
  of the song: a song stopped early is **Tidal stopped the song early, at m:ss**, tried once
  more like the rest. If
  that doesn't fix it, the play is marked
  **Didn't Play**, and with **Tell Me When It Stops** on (it is unless you turn it off) your
  phone, or the StormAmp app on a PC, gets a "Not playing on Tidal" notification (at most one
  every 10 minutes, and once a day for being signed out of Tidal; tick Pay Back on Tidal in
  the app's Notifications). Signed out, it doesn't try the song again: sign in with **Show
  Tidal Window**. Nothing is said while
  Tidal is busy on another device; that's the wait above.
- **Your Plays Lately** lists each play with how long Tidal really played it, by Tidal's own
  clock ("3:10 of 3:20 on Tidal"), and the last 7 days' share ("Tidal played along for 97% of
  your listening"; songs played 30 s or more on Tidal; ones that weren't).
- **What Tidal's Page Sent** (under the list) shows where Tidal's page sent things while it
  played, and whether they went through: only the address (numbers and ids blanked) and the
  answer, never what was in them, never the query, and nothing from signing in. A play report
  that went through (an address like `/event-batch`) marks the plays around it **✓ Reported to
  Tidal**. Which of Tidal's addresses are its play reports is a best guess until it's been
  seen against real Tidal; the list is there so it can be pinned down.
- **Check on Last.fm.** Link Last.fm in Tidal's own settings, so Tidal sends Last.fm each song it
  counts as played. Then type your Last.fm username in **Check on Last.fm** (and put a Last.fm
  API key in Settings › Information Providers, free from Last.fm). While Settings is open,
  StormAmp reads your Last.fm every couple of minutes (or now, with **Check Now**) and marks each
  play in **Your Plays Lately**:
  - **✓ Seen on Last.fm:** Tidal counted it.
  - **Not Seen:** Tidal didn't send it, 15 minutes after it played.
  - **Too Short to Count:** it stopped before half the song (or 4 minutes) had played, so
    Last.fm wouldn't count it anyway.
  - **Waiting:** too soon to tell.

  It also counts the last 7 days ("47 of 48 seen on Last.fm"). A stand-in is looked for under
  the song Tidal really played. StormAmp only reads your Last.fm, and only your plays from the
  times Pay Back on Tidal was playing. It never sends plays there. The list of plays is kept for
  14 days, over restarts (`tidalmirror-plays.json` in the data folder). If your Last.fm hides
  your recent listening, it says to turn that off in Last.fm's privacy settings. Tested only
  against a stand-in Last.fm.

How it works: the server (`tidalmirror.py`) hears each play, pause and stop from your players
(the same reports Plex gets, every 10 seconds while playing) and keeps one order: which Tidal
song, and playing, paused or stopped. The PC's helper, `tidal\StormAmpTidal.exe`
(`windows\TidalMirror`), asks for it, opens the song's page in Tidal's web player in a hidden,
muted WebView2 window and presses its play button, and says how it went. The tray app starts the
helper and it goes when the tray app does, so it runs while you're signed in to the PC (under
the Windows service, with the tray icon running). It talks only to the server on this PC, with a
key the server keeps in `tidalmirror.key` in the data folder; it needs the .NET 8 Desktop
Runtime and WebView2, as the Windows app does, and keeps its Tidal sign-in in
`%LOCALAPPDATA%\StormAmp\TidalWeb`. Turned off, it opens nothing and only asks the server now and
then. To build it by hand: `dotnet publish windows\TidalMirror -c Release -r win-x64
--self-contained false -p:PublishSingleFile=true -o tidal` (the installer does this itself).

Tested with stand-ins only (`tests/check_tidalmirror.py`, and `tests/check_tidalmirror_helper.py`,
which drives the real helper against a stand-in Tidal page: `run_all.py --tidal`). Not yet tried
with real Tidal: which of Tidal's buttons it presses are the names Tidal's web player used in
late 2026, and a change on Tidal's side could stop it until the helper is updated.

### Tidal songs in your playlists

A Tidal song you don't have (from Tidal's search, an artist or album page, or one playing from Tidal in Up Next)
can be added to a playlist: its ⋮ › **Add to Playlist…**. StormAmp's playlists are Plex playlists, and Plex can only
hold songs in its library, so the song is downloaded with Tidarr first (for you, and anyone allowed **Download**).
Until Plex has it, it shows on the playlist's page under **Waiting for Download**, saying where it goes; once
Plex has it (usually a few minutes: Tidarr's download, then Plex's scan), it goes into the playlist at that place,
with the same checked write as Apply (a snapshot first, read back after). **Remove** takes one off the list (a
download already going still comes into your library). A Tidal song you already have is just added, as yours.
It's the same **Add/Remove From Playlist…** list as any song's: tick a playlist to add it, untick one to let the
waiting song go (Plex playlists only: Plex can't make a new playlist empty, and the services' and phone's lists
hold library songs). A song already downloading or downloaded (say you pressed **Download** first) isn't
downloaded again: it waits for that same download, and the message says so.

A whole Tidal album goes in the same way: **Add To Playlist…** on the album's page (under its details) opens the
same window, and each of its songs is added in the album's order, one at a time: the ones you have straight away,
the rest downloaded and waiting, each placed after the song before it, so the album stays in order whichever
download finishes first. A song already in the playlist stays where it is. Songs Tidarr can't download (Atmos-only,
say) are left out, and the window says how many. With the whole album in your library it's just your copies,
as a library album's Add to Playlist.
A YouTube Music album works the same way (its page's **Add to Playlist…**, or its ⋮), downloaded with yt-dlp.

- **Sync stays right.** A waiting song is kept by StormAmp beside the playlist (`tidal-waiting.json` in the data
  folder, `tidalwait.py`), never in Plex, and every sync only reads Plex: Both Ways never takes it for an addition
  or a removal and it can't trip the guard, and the copies to Tidal, YouTube Music and Spotify don't change. Once
  it's in, it's an ordinary Plex song added to the playlist, and goes to the copies and Both Ways like any other.
- **Where it goes:** after the song it was put after (at the end: after the last song, or the Tidal song waiting
  before it, so two added one after the other stay in that order whichever downloads first). If that song has been
  taken out meanwhile, at the place it was put.
- **Never twice:** if the playlist already has the song when it arrives (added another way meanwhile), it isn't
  put in again; asking for one already waiting is refused.
- **Not to a playlist brought back from a service** (Back to Plex): the service decides what's in it, so a song added
  in Plex would come off at its next sync. You're told to add it on the service instead.
- **Shared playlists:** one shared with you to change takes it as it takes your edits (written as its owner). If by
  the time it arrives it's shared only to listen to, it's kept waiting with why, and not written.
- A song not in after two days is marked **Hasn't come in yet** and kept (it's still looked for each time Plex's
  music changes) until it comes in or is removed. One whose playlist was deleted is let go. Adding needs a
  connection; the TV shows the playlist as Plex has it.

## YouTube Music

The **YouTube Music** mode (owner only; "YT Music" on phones) does everything the Tidal
mode does, on YouTube Music: backup copies of chosen Plex playlists (private, same
name), the same song marks and fixes, your own YouTube Music playlists under **On YouTube
Music** in the list, and **Add to Playlist** into them. It also uploads songs YouTube Music
doesn't have, from the library, when you choose. **Back to Plex** (see Tidal) works the same;
songs not in the library can be found on Tidal and downloaded with Tidarr, by those allowed to. It uses `ytmusicapi` (unofficial: YouTube
Music has no public API), which the installer brings (from git: `pip install -r requirements.txt`).

YouTube Music songs don't play in StormAmp itself (YouTube only allows its own visible
player, and no background play): they open in YouTube Music instead. With Edit Mode off, a
YouTube Music playlist's header has **▶ Play on YouTube Music**; a song that isn't in your
library has a ▶ (on hover) and **YT ↗**, and a tap on its row on a phone opens it there (in
the YouTube Music app, if it's installed); a library song's ⋮ has **Play on YouTube Music**.

**One sign-in: a YouTube session.** Not a Google sign-in: since 29 August 2025 YouTube Music
answers every request made with a Google (OAuth) sign-in from an app like StormAmp with HTTP 400
"Request contains an invalid argument" (ytmusicapi issue 813, still open; its maintainer, 1
September 2026: "I don't see any path forward"). So since 15 November 2026 StormAmp doesn't use
one at all: no Google Cloud client to set up and no **Sign in with Google**. Since 17 November
2026 StormAmp also throws away, as it starts, whatever was kept from before: the owner's Google
Cloud client ID and secret, and everyone's Google tokens and account. A Google Cloud project
made only for this isn't needed any more (Firebase, for push notifications, is separate). A
sync's error from before then that came from it says so, and to sync again.

What YouTube Music does take is a signed-in YouTube *web* session, which Google won't let an
app make for you: a sign-in page inside an app is answered with "This browser or app may not be
secure" (tried on 15 November 2026 and refused, even reporting a desktop browser). Somebody
therefore has to hold a YouTube session, and since holding one means being able to act as the
whole account, **you choose who**: **Your YouTube Sign-In** on the YouTube Music page asks, and
it's a real choice, not a setting. It's what syncs your playlists, and what uploads songs.
Anyone allowed YouTube Music makes this choice; only uploading needs the owner's separate
**Upload Songs** permission.

- **Not at all.** Nothing of a YouTube sign-in is kept for you - so nothing syncs either.
- **Kept by StormAmp.** You hand a session over (below), and the server syncs your playlists
  and does the uploading with it, with nothing of yours open - and holds your sign-in to do it.
- **On your own computer.** The StormAmp app for Windows signs you in there and keeps the
  sign-in there. Syncing your playlists goes through that app: the server hands it each
  YouTube Music call, and it makes them with the session kept there (only the calls a sync
  makes - never deleting a playlist). It uploads to Google from there too; the server is asked
  what to upload and told which upload turned out to be which song. The trade: syncing and
  uploads happen while that app is open. Uploads can be asked for from a phone too (Upload
  Waiting Songs, or Upload My Version on a song): the app collects the request the next time it
  asks the server for work, and uploads from the computer - so only while it's open, which the
  page says. (Either way somebody presses Upload: nothing uploads by itself.) The choice is offered only inside that app, because that is the only place it
  works - see [windows/README.md](windows/README.md) and [ytmclient/README.md](ytmclient/README.md).

Choosing anything but "Kept by StormAmp" forgets whatever session the server was holding for
you, and while your sign-in is kept on your own computer the server refuses to take a session
for you and refuses to upload on your behalf - so the choice means what it says rather than
being a label on the same arrangement.

Going the other way - from your own computer to **Kept by StormAmp**, chosen in the app that
holds the sign-in - moves it across rather than asking you to sign in again: the app hands it
to the server (which checks it with YouTube Music, and only takes it over https or on the
server's own PC) and then forgets it, so there's only ever one copy. If the server won't take
it, nothing changes. Chosen anywhere else, you sign in afresh. The Windows app asks you itself,
in a box of its own, before the sign-in leaves the computer (the page asking is the server's,
so only the app can tell it's really you). It only sends it to StormAmp's web address, never the
home one, and not at all if that address is plain http (anywhere but the server's own PC): it
says so instead, before anything changes.

Signing in for **Kept by StormAmp** without copying anything out of a browser's developer
tools: open the page in the StormAmp app for Windows and press **Sign In with This Computer's
Browser**. Your own browser opens at Google's sign-in page; once you've signed in and closed it,
the app asks you once more, and the session goes straight to the server and nothing of it is
kept on that computer (the sign-in browser's own profile included). Copying the sign-in from a browser by hand is still
there, folded away, for anyone without a Windows PC.

   If you do hand a session over, it's made in a real browser:

   - **Anyone** (the owner included): sign in to music.youtube.com in Chrome or Edge on a
     computer (or Firefox), press F12 for the developer tools and pick **Network**. Type `browse`
     in its Filter box, then click **Library** in YouTube Music: a row starting `browse?` appears.
     Right-click it › **Copy** (**Copy Value** in Firefox) › **Copy as cURL** (cmd or bash, either
     will do), and paste all of it into the box on StormAmp's YouTube Music page. The page finds the
     sign-in in it and sends only that (just the `cookie:` line, or all the request headers, works
     too). With several Google accounts signed in to that browser, it's the one YouTube Music was showing
     that's used (a cookie line alone doesn't say which: then it's the first that's signed in).
     It's checked against YouTube Music before it's kept, protected like every other secret, and
     never shown again.
   - **On an Android phone, with no computer:** install Firefox and its **Cookie-Editor**
     add-on (by cgagnier), sign in to music.youtube.com in Firefox, then Cookie-Editor ›
     **Export** › **Header String** copies the same cookie line; paste it into StormAmp's YouTube
     Music page (on Android it offers Kept by StormAmp and shows these steps). Remove the add-on
     afterwards, since it can read the session too, but don't sign out of YouTube in Firefox: that
     ends the session StormAmp holds. An iPhone isn't covered (StormAmp still asks for a computer
     there), so it needs a computer once; any browser on any computer will do. Added 2026-11-28; the
     page is tested with a stand-in phone, but a real Firefox export hasn't been tried yet.
   - **The owner** can instead open a sign-in window on the StormAmp PC: sign in, then close
     the window. StormAmp then starts that browser hidden on the same profile, only to read
     the session cookies it kept (Google refuses sign-in in a browser being remote-
     controlled, so the window itself is the plain browser).

   Once it's in, StormAmp keeps it from lapsing by itself (see **Keeping the sign-in**), so
   this is a once-in-a-long-while job, not an hourly one.

   **What it means to hand one over.** That cookie line *is* the YouTube session: whatever
   holds it can act as that account on YouTube (history, subscriptions, playlists, uploads),
   so it's the account, not a permission to upload - Google has no narrower credential for
   this. It's kept DPAPI-encrypted in `ytm-people.json` and used only for that person's own
   syncing and uploads, but it is on the owner's PC, and whoever runs that PC could read it: a server
   that uploads on your behalf must hold your sign-in in the clear at the moment it uses it.
   Nothing can make that untrue, so the page says so rather than implying otherwise.
   Only the sign-in cookies are kept (`ytmusic.only_needed`); the rest of what a browser
   sends - settings, what you last searched for - is left behind. Handing one over is
   refused over the plain http address (it would cross the network in the open): use the
   https address, or the StormAmp PC itself. Signing out of YouTube Music in the browser it
   came from ends it everywhere, StormAmp included; **Forget It** only removes StormAmp's copy.

   **If you'd rather not**, keep it on your own computer instead (the third way, above).

   **Which browser:** your default one if it's Brave, Chrome, Chromium, Edge or Firefox; if
   it's something else (Opera, say), Edge, or else the first of Chrome, Brave, Chromium and
   Firefox that's installed; the page says which and why. The Chromium ones' cookies are
   read through their DevTools protocol, Firefox's through WebDriver BiDi (Firefox started
   with `-headless --remote-debugging-port 0`, which says on stderr where it's listening;
   then `session.new`, `storage.getCookies` and `browser.close`). Its profile gets a
   `user.js` that skips Firefox's first-run pages. It's always a profile of StormAmp's own in
   `cache\` (`ytm-signin` for Edge, `ytm-brave`, `ytm-chrome`, `ytm-chromium`,
   `ytm-firefox`), never your everyday one: that one's open whenever you're browsing, and
   holds every site's sign-in. The kept sign-in is renewed with the browser it came from
   (`sessionBrowser` in `settings.json`; none means Edge, from before). When your default
   browser changes, the page offers **Switch to …**: sign in once in the new browser's
   window; the old sign-in keeps working until you do. StormAmp's hidden browsers are told
   apart from the sign-in window by their debugging port (Firefox drops `-headless` from its
   own command line). Tested on a throwaway Firefox profile with made-up cookies, offline; a
   real Firefox sign-in hasn't been tried yet. The Linux side (finding the browser with
   `xdg-settings` and on the PATH, the lock links, `pgrep`/`kill`) is written but hasn't
   been run on Linux.

   Google renews these cookies while they're used in a browser, so the copy StormAmp kept went
   stale within hours ("signed StormAmp out", though the window itself still showed you signed
   in). So StormAmp renews its copy from the profile: the browser is started hidden on it at
   YouTube Music (with the browser's own user agent) for 20 seconds, as an open tab would be, then the cookies
   are read again. This happens every hour whether YouTube Music is used or not (a keep-alive:
   left alone, the copy lapsed 2 to 4 hours after a renewal; after a renewal that failed, it
   waits half an hour), before a sync if it's over an hour old, and as soon as YouTube Music treats StormAmp
   as signed out (then the call is tried again), at most every 10 minutes. A lapsing sign-in
   can still list your playlists while reading one comes back as an empty page: that counts
   as signed out too. Empty or garbled answers, which YouTube Music sends now and then, are
   asked again (up to 3 times). The server log says each time ("renewed the sign-in" or
   why it couldn't). Not while the sign-in window is open. If the profile itself is signed
   out, sign in again as above.

   A hidden browser left on the profile (StormAmp stopped partway through a renewal) used to
   make every renewal give up ("the sign-in window is open") until the copy lapsed. Now any
   hidden browser on the profile is closed first; the sign-in window itself never is, and opening
   the sign-in window while StormAmp's own hidden browser is renewing is refused (try again in
   half a minute) rather than cutting the renewal off.

   **The page says what YouTube Music says.** Each time YouTube Music refuses the sign-in (a
   401/403, or the signed-out pages above), that's kept in `settings.json` (`sessionLapsed`), and the page shows it as ✗ signed out,
   with when and why, and a button to sign in again; it goes back to ✓ as soon as a call with
   it works (for the session: a renewal, signing in again, or its account menu answering; a
   lapsing session still answers some calls, so those don't count). Opening the YouTube Music page also checks the
   sign-in in the background (at most every 10 minutes), renewing the session first if it
   had lapsed. Network trouble or a plain bad request doesn't count as signed out.

   **Renew now** (next to the sign-in, signed in or out) renews it straight away, from
   anywhere: the browser runs hidden on the StormAmp PC, so you needn't be there
   (`POST /api/ytm/window/renew`, owner only). It takes about 20 seconds and then says whether
   it worked, and why not if it didn't: the sign-in window is open on the PC, or the profile
   itself is signed out (then only signing in again in the window, on the PC, fixes it).
   Pressed while StormAmp is checking the sign-ins (it does every 10 minutes while the page is
   open), the renewal follows straight after the check.

The session is kept DPAPI-encrypted in `settings.json` (anyone else's in `ytm-people.json`); the
matches and copies in `ytmusic.json`. A Google client and token from before may still be there,
also encrypted; neither is used.

Uploads: a song that's not found (or won't play) opens to **Upload my file**, and a
playlist's page has **Upload missing (n)**. The original file is sent if YouTube Music takes
its format (MP3, M4A, FLAC, OGG, WMA, under 300 MB); otherwise Plex's MP3 conversion, tagged
with title, artist and album. Uploads are private to you. YouTube Music takes a few minutes
to process each; StormAmp watches for them (up to 20 minutes) and uses each upload for that
song as if you'd picked it, so it goes on at the next sync. Any still processing after that:
**Look again** on the song later. While uploads are going, more can be added (from any
playlist): they join the end, and songs already in them aren't sent twice.
A song already among your uploads (from an earlier try) isn't sent again: that upload is used.
Each sync (at most every 10 minutes) checks the songs set to your uploads against your uploads list as it is now: one whose upload isn't there any more - uploaded again since, which gives it a new id, and left greyed out in the playlist - is set to the upload that is (the same title, artist and length), and the sync puts that one in. One with no upload left is left as it is and named in the server's log. An uploads list that won't read changes nothing.
YouTube Music shows an upload by the file's own tags, which can differ from Plex's (an album
Plex has by "David Rippy" but tagged "Ensemble Studios"); StormAmp also looks by the title, and
takes the one upload with that title and length. It also reads the sent file's own title and
artist tags (ffprobe) and searches by those: as YouTube Music often gives an upload no length,
the one upload with the file's own title and artist is taken (two such, or one whose known
length is out by more than 3 s: none). That's how "Basura! Basura!" is found, though its file
calls it "Roi-r! / Basura! Basura!". While uploads go, their songs show as **⇡ Uploading**
(waiting their turn, being sent, or sent and being processed) instead of To Review or Not
Found, the playlist's page follows them as they move on, and the counts (on the playlist's
page and in the list of playlists) are as the songs stand now, not as the last sync left them:
a song reviewed is off "to review" at once. When the uploads (or a sync) finish, the page is
brought up to date where it stands, not reloaded: the scroll, filter, search and an open
song's unsaved pick all stay. On the service's page, smart playlists are listed in a section of
their own, under the others. A file whose name YouTube Music would refuse
or garble (".MP3", "&", "#", "+"…) is sent as a copy named safely. The activity panel lists any
that failed, and why. While waiting, StormAmp reads your uploads list every 20 s but searches for
each song at most every 2 minutes (every minute if the list won't read), so a big batch doesn't
flood YouTube Music. If YouTube Music signs StormAmp out partway through, the uploads stop with
one message: sign in for uploads again, then press **Upload missing**.

### YouTube Music in the library's search, and downloading with yt-dlp

(2026-11-28) Searching the library (2 letters or more) shows **On YouTube Music** after **On
Tidal**: YouTube Music's songs and albums, each with a red **YT Music** badge, and **✓ Play
Yours** where the library has it already (matched as Tidal's are). Tapping an album shows its songs
in place, under the row (tap again to hide them). Its **⋮** has **Go to Album Page** (2026-12-08: its songs,
**Add to Playlist…**, **⬇ Download Album**, Open In YouTube Music), Show Songs Here, Add to Playlist…, Download
Album and Open In YouTube Music. Each song has a **⋮** too. Tidal's albums do the same (with Play, Shuffle and
Go to the artist in the ⋮ as well), in the search, on Tidal's pages and in a library artist's On Tidal and
On YouTube Music. StormAmp searches YouTube Music signed out (`ytmfind.py`, a ytmusicapi with no
sign-in), so nobody's YouTube sign-in is used for it, and the same search asked again within 10
minutes is answered from memory.

**An artist's own page there** (2026-12-27): the search lists YouTube Music's **artists** too, and tapping one, an
artist's name on a song or **Go to** in a ⋮ opens their page, like Tidal's: their popular songs (10, then *more*), albums,
EPs & singles and videos, with **Add To Playlist…**, **Open In YouTube Music ↗**, **Find On Tidal**, **Follow**, and
an **Open In Plex** button (the first button) when they're in your Plex library. It's read by the artist's own id (`ytmfind.Finder.profile`,
`GET /api/ytmfind/channel/<id>`), so two artists of one name each have their own; their monthly listeners help tell which
is which. Following from it follows that one. A library artist's On YouTube Music has **YouTube Music Page ›** once
StormAmp knows which one is theirs, and a followed artist only on YouTube Music opens it from Following.

**On an artist's page** (2026-12-04): a library artist's page has **On YouTube Music** under **On Tidal**, folded
until opened like it (YouTube Music isn't asked till then): YouTube Music searched for the artist's name, keeping only
the songs and albums that name them (`ytmfind.Finder.artist`, `GET /api/ytmfind/artist/<ratingKey>`), checked against
the library as the search's are. It lists what isn't in Plex (albums, then 8 songs and *more*), says how many you
have, and has the same Preview, Playlist and Download buttons.

**Incomplete in Plex** (2026-12-09): both artist sections (On Tidal and On YouTube Music) also list, under
**Incomplete in Plex**, the albums and EPs you have fewer songs of than the service has, each saying "you have 4 of
5". On Tidal compares your copy with the release's smallest stereo edition (a deluxe's extra songs don't make the
standard one you have incomplete) and offers its usual Download; YouTube Music's song counts are read for up to 12
albums you have (`app.py` `ytm_incomplete`, kept like its other answers): open one to see and download the songs
you're missing. Download Releases follows the same rule: an album you have only some of is in its list, saying how
many you have.

**Folding the services away.** Each service's heading under the search (**On Tidal**, **On
YouTube Music**) folds its results away with a tap (▾/▸), and a folded one isn't searched at
all until it's opened again. They start folded, and each device remembers which are open. A library artist's
  page has **On Tidal** (their releases Tidal has that you haven't) folded the same way: Tidal isn't asked until it's
  opened.

**Folding Plex's results away** (2026-12-31): wherever Tidal's or YouTube Music's results are shown with your own, yours
have a heading too, **On Plex**, that folds them all away with a tap (playlists, artists, albums and songs together).
It's open until you fold it, and folded it still says how many there are (**hidden: 11 results**). That's the library's
search (its page, the window beside other pages, and **Browse Library** in Add tracks), an artist's page (their
releases; Top Tracks and music videos stay), the search on an artist's page, and a party's search. StormAmp remembers it
for you, on every device (prefs `plexShut`; `static/app.js` `PlexFold`), as two choices, like Tidal's and YouTube Music's
own: one for searches, one for artist pages. On a party's link page it's kept on that device. Ticked songs that are folded
away stay ticked, and the bar counts them as hidden. With no Tidal or YouTube Music beside them, or with **Only Songs With
Videos** ticked, there's no heading and nothing is hidden.

**▶ Preview** opens a screen of its own with YouTube's own player on it (the privacy-enhanced
`youtube-nocookie.com` embed), the song's name, **Download** and **Open in YouTube Music ↗** under
it. YouTube's rules for its player are that it's on show, at least 200×200, with nothing laid
over it, its own controls and logo left alone, and no sound taken out of it - so StormAmp's
player stops while it's open (and starting StormAmp's player closes it), and it's never laid over
Now Playing's album art. What that means:

- It plays only while the screen is open and on show: not with the screen off, in the
  background, on the lock screen, in Android Auto or with StormAmp's visualisers, EQ or volume
  levelling. It's a preview, one song at a time; nothing moves on to the next by itself.
- **Android app**: no other site's player goes in the app (it hands its bridge to every frame
  in the page, the same reason Tidal's player isn't used there), so **▶ Preview** opens the song
  in YouTube Music instead.
- **iPhone Safari, the Windows app and a browser**: on the screen, as above. Some songs' owners
  don't let other apps play them: the screen says so and offers YouTube Music.
- The TV doesn't have it.

**Download** (the owner, and those allowed **Download** in Settings › People) has the server
fetch the song's best audio with [yt-dlp](https://github.com/yt-dlp/yt-dlp) (`ytdl.py`), one
song at a time, and save it in the music folder the way Tidarr does: `Album Artist\[Year]
Album\01. Title.opus`, tagged from YouTube Music (title, artists, album, album artist, year,
number and total, the song's address as a comment) with YouTube Music's square cover inside and
as `cover.jpg` in the folder when there's none. Then Plex is asked to look at that folder. A song
whose file is there already (in any format) is left alone. **Download Album** does every song on
an album. Each row says how it's going (waiting, downloading, tagging, downloaded: Plex is
adding it, or why it failed); downloads still waiting when the server restarts carry on.

Downloading from YouTube goes against YouTube's terms of service; it's there because the
owner chose to have it. yt-dlp is never given the Google sign-in anyone's playlists use (yt-dlp warns
that an account used with it can be banned). The owner can add a **spare account** for downloads (below);
without one an age-restricted song fails, saying so. When YouTube
refuses for a reason StormAmp knows (its "not a bot" check, too many asks, members only, private, not in
your country), songs and videos both say so in plain words (`ytdl.why_failed`); yt-dlp's own line is in
the server's log. The "not a bot" check is about the server's internet connection, not the song: every
download without a sign-in fails until YouTube lets it go, and updating yt-dlp doesn't help if it's
already the newest.

**Settings › YouTube Music Downloads** (the owner):

- **Install yt-dlp and Deno**: both go in the data folder's `tools\` (nothing is installed into
  Windows or StormAmp's Python, so a StormAmp update keeps them), fetched from their own GitHub
  releases and kept only if they match the SHA-256 the release lists. yt-dlp needs Deno (a
  JavaScript runtime) to get past YouTube's checks now; ffmpeg is StormAmp's own.
- **Saved As**: **Keep the original** (Opus, or AAC in .m4a, as YouTube sends it; the default)
  or **Convert to FLAC** (to match the library: bigger files, no better sound).
- **Folder**: with more than one Plex music folder, which one; otherwise Plex's music folder.
- **Keeping yt-dlp Working**: YouTube changes often and yt-dlp breaks with it, so before a batch
  it updates itself (`yt-dlp --update-to`) if it hasn't for 6 hours, on the **Nightly** channel
  (yt-dlp's own advice; the default) or **Stable**. **Update yt-dlp** does it now.
- **Spare Google Account** (30 Dec 2026; none unless added; also a card on **Services › YouTube Music**): a sign-in copied from a private browser window
  (Copy as cURL, as for uploads), for songs and videos YouTube refuses without one: its "not a bot" check
  and age restrictions. Each is asked for without it first; after a "not a bot" refusal it's given straight
  away for 6 hours. With it yt-dlp goes slower. It serves everyone allowed to download. The account the
  owner's playlists sync with is refused here, and so is a copy with several accounts signed in. It's kept
  encrypted (`settings.json` `ytdlLogin`), handed to yt-dlp as a file that's there only while it runs, kept
  as yt-dlp renews it, and never logged or shown. **Forget It** takes it off; the page says when it has ended.
  Needs https, or the server's own PC (`POST /api/ytdl/login`, `ytdl.Login`).

**+ Playlist** (on the preview screen, **Add to Playlist…**) puts a YouTube Music song in one of
your playlists. One you have goes in as yours. One you don't is downloaded with yt-dlp first and
waits on the playlist's page under **Waiting for Download**, marked YT Music, then goes in at its
place once Plex has it, exactly as Tidal songs do (see Tidal songs in your playlists: the same
list, `tidalwait.py`, with the same rules for the syncs, shared playlists and ones brought back
from a service). If its download fails, the waiting row says why. Needs **Download**
(`POST /api/playlists/<id>/ytm` `{"song": {...}, "end": true}`).

Settings › People has **Search** (the results and the preview) and **Download** (needs Search)
under YouTube Music, off for everyone but the owner until ticked. The routes: `GET
/api/ytmfind?q=`, `GET /api/ytmfind/album/<MPREb_…>` (Search), `POST /api/ytdl/download`
(`{"songs": [...]}` or `{"album": id}`) and `POST /api/ytdl/states` (Download), and the owner's
`GET /api/ytdl`, `POST /api/ytdl/settings`, `/install` and `/update`. Covers come through
`/api/ytm/img` as YouTube Music's do. Checked offline by `tests/check_ytdl.py` (a stand-in
ytmusicapi, yt-dlp and GitHub; the real ffmpeg for the tags); adding to a playlist by
`tests/check_tidalwait.py`).

#### Music videos from YouTube Music

yt-dlp downloads YouTube Music's music videos too (16 Dec 2026, `ytvideo.py`, `static/ytvideo.js`), filed
where Plex looks for them the same way Tidal's are (Music videos from Tidal, above): in Plex's **Global music
videos path** (here `M:\Music Videos`), in the artist's folder (the one there already, however it's written,
else a new one with the library's name for them), as **Artist - Title.mp4** with an **.nfo** beside it (title,
artist, and the album and year of your library's song it's of), then Plex is asked to look at the artist again.
With **Settings › Folders › Music Videos** at **Alongside The Music**, each goes beside its song in the music
library instead, as Tidal's do (above), and "you have it" looks there.
- **One video:** the library search's **On YouTube Music** has a **Videos** list (▶ Preview, **Download Video**,
  and ⋮ **All Videos of …**). A YouTube Music song's ⋮ has **Find Music Video…** and **All Videos of …**; a
  library song's ⋮ has **Find Music Video on YouTube Music…** (only videos of that very song by that artist).
- **All of an artist's:** **Download All Videos…** on an artist's page (by **Music videos**, and on the **On
  YouTube Music** heading) lists every music video YouTube Music has for them (their channel's whole Videos
  list, kept to the ones naming them), with a count. Ticked: the ones you haven't got. Not ticked: ones you have,
  ones already on their way, and second copies of a song (a lyric video after the official one). Untick any, or
  **Tick All**, then **Download**.
- **Tidal's too, in the same list:** for someone who may also download from Tidal (Tidarr connected), **Download
  All Videos…** lists Tidal's and YouTube Music's videos together, each marked TIDAL or YT MUSIC (it replaces
  **Find more on Tidal** there). A song both have is one group: Tidal's copy is ticked, YouTube Music's shown as
  "also on Tidal" and not ticked; if either is already on its way, the other isn't ticked; if you have the song's
  video from either, neither is. Tidal's ticked ones go to Tidarr (and are moved as above), YouTube Music's to
  yt-dlp, from one **Download**. A library song's ⋮ then has one **Find Music Video…** for both. The server gives
  each video the same key for the same song and version (`ytvideo.match_key`; a Tidal video off a live album
  counts as live). With only one of the two allowed, it's that one's list as before.
- **Only Songs With Videos** (30 Dec 2026): a tick box over the library's pages (artists, an artist, an album, search,
  Made for You's mixes and year, Recently Downloaded) and on a playlist's page. Ticked, only songs with a music video
  show (the same ones that get the TV icon), and artists and albums that have one; Play, Shuffle, Add to Queue and Add
  to Playlist then use only those, and playing turns Now Playing's video on. A song played from the search plays on
  through the others found. One tick for every page, until it's unticked or the app is opened again. Downloads stay whole
  (they're kept in step with the album or playlist), Radio isn't cut down, and what Tidal and YouTube Music have is
  hidden meanwhile. Not in Edit Mode, Up Next, the TV app or Add Tracks' Search tab. `/api/videos/songs` gives the albums and
  artists too, and `/api/browse/search` and `/api/browse/artist/<key>/find` take `mv=1` (cut down before their limits).
- **From their Tidal or YouTube Music page too** (30 Dec 2026): an artist's own Tidal page and YouTube Music page
  have **Download All Videos…** beside Follow. If the artist is in your Plex library, it's exactly the list their
  library page gives (by the library's artist); that page's **Open In Plex** button then opens their Plex page (it
  shows only when the library has an artist of that name, as the search marks them). If they aren't in the library:
  from Tidal's page, Tidal's videos of that very Tidal artist and YouTube Music's by name; from YouTube Music's page,
  that very channel's (`/api/ytmfind/videos/channel/<id>`), and not Tidal's, which would mean guessing at a Tidal
  artist by name. Tidal's by its id is `/api/tidarr/videos/tidal/<id>` (Tidal download permission).
- **Which artist, and which videos:** where Tidal or YouTube Music has several artists with exactly the name,
  the one whose albums and songs share the most titles with the library's is used; if none shares any, none is
  guessed at and the list says so. From YouTube Music, a video credited to the artist is kept only if it is an
  official music video, names them in its title, or is one of their songs (so a band like Rocket no longer brings
  another Rocket's 50 videos).
- **Untick Live Videos:** live videos are marked "live" in the list; the **Untick Live Videos** box beside Tick All
  leaves them all unticked (Tick All then skips them too), and is remembered on that device.
- **What counts as having it:** the artist's folder has a video of that song, matched strictly once what describes
  the video is taken off ("(Official Video)", "[4K]", "HD", "(Lyric Video)", the artist's name before a dash),
  and the same version: a live video isn't the studio one. Ones already waiting aren't queued twice.
- **Format** (Settings › YouTube Music Downloads › **Music Videos**, the owner's): **Plays everywhere** (the
  default: H.264 with AAC up to 1080p in an .mp4, which every TV plays as it is, the Tizen 5.0 Samsung too; it can't
  play AV1, which most of the music videos folder is, so Plex converts those for it), **Smaller** (H.264 up to
  720p) or **Best picture** (up to 4K, VP9 before AV1, in an .mkv; older TVs have Plex convert it). YouTube has
  H.264 only up to 1080p. Each is checked with ffprobe before it's filed.
- **Activity** shows each download, and an artist's all at once as one row: how many of them are done, the one
  downloading now, and why any failed (age-restricted ones need the spare account: Settings › YouTube Music Downloads).
- Who may: as the song downloads (Settings › People › YouTube Music: Search to see them, Download to download).
  Routes: `GET /api/ytmfind/videos/artist/<ratingKey>`, `/videos/name?n=`, `/videos/track/<ratingKey>`,
  `/videos/song?a=&t=` (Search), `POST /api/ytdl/videos` (`{"videos": [...], "batch": "All videos · Name"}`)
  and `POST /api/ytdl/states` with `"videos": true` (Download). Their states are kept in `ytvideo.json` beside
  the settings.
- Checked offline by `tests/check_ytvideo.py` (a stand-in ytmusicapi and yt-dlp, temp folders for the music
  videos folder, the real ffmpeg). Not yet tried with real YouTube, a real download or Plex picking one up.

## Spotify

The **Spotify** mode (2026-11-15; the owner, and anyone allowed **Spotify** in Settings › People)
does what the Tidal mode does, on Spotify: copies of chosen Plex playlists kept there, **Back to
Plex** (your own Spotify playlists brought into Plex) and **Both Ways**, with the same strict
matching, the same deletion guard and the same rules against syncing in circles. Songs it can't
find surely in your library can be looked up on Tidal and downloaded with Tidarr, as YouTube
Music's are, by those allowed to download. Nothing plays from Spotify (it only plays in its own
apps), and nothing downloads from it. The calls are in `spotify.py`; the service is
`SpotifyService` in `musicservices.py`; the rest is shared with Tidal.

**Not tried against the real Spotify** (the owner hasn't Premium): it's built to Spotify's
documented rules as of November 2026 and tested against a stand-in (`tests/check_spotify.py`).
The first real sign-in and sync are the test.

Spotify's rules for an app like this (Development Mode, since February 2026):
- The Spotify account that makes the app must have **Premium**, and the app stops working while
  it hasn't. Spotify asks Premium of that account only.
- At most **5 people** may use it, each added by the app's owner under **User Management** in
  its dashboard (by their Spotify account's email). Anyone else is refused at sign-in; StormAmp
  says so, and keeps nothing.
- Only playlists the person owns or collaborates on can be read, so only those are offered.
- The redirect URI must be **https** (or `http://127.0.0.1:<port>` on the StormAmp PC itself):
  sign in from StormAmp's https address. The page says when the address it's on won't do.
- Each app's daily quota is Spotify's; when it's used up, a sync says how long to wait.

Setting up (once):
1. At [developer.spotify.com](https://developer.spotify.com/dashboard), **Create App**: add the
   redirect URI the page shows (`https://<your address>/spotify/callback`) and tick **Web API**.
2. Under **User Management**, add each Spotify account that will sign in.
3. Paste the app's **client ID** on the page (no secret: OAuth with PKCE), then **Sign In with
   Spotify**. The tokens are kept DPAPI-encrypted in `settings.json` (`"spotify"`).
4. Tick the playlists and press **Sync Now**.

Everyone else's, as with Tidal: they sign in with their own Spotify account, kept in
`spotify-people.json`, their matches and copies in `data\spotify.<them>.json`, synced each night.
They sign in through your app, or **their own Spotify app** (2026-11-15): the same steps on their
Spotify page, their client ID kept as theirs. That needs Premium on *their* account, not yours,
and they don't count toward your app's 5. Without an app of yours it's the only way in. A new
client ID of yours signs out everyone signed in through it; changing their own signs them out
(**Use the Owner's App** goes back to yours).

How it differs underneath (`spotify.py`):
- A playlist's songs are read from `/playlists/{id}/items` (each one's `item`; the older
  `tracks`/`track` spellings are read too). Spotify's entries have no ids of their own, so each
  is the song's id and which time it's in the playlist.
- Removing goes by the song, every time it's in the playlist: when one of two is to stay, it's
  added back, and the order is put right after. Moving is one song at a time.
- Songs are looked up one at a time (Spotify doesn't let this app ask for many at once); those a
  search found aren't asked for again. A search gives at most 10 songs, only ones that play in
  the person's country.
- Deleting a playlist on Spotify only unfollows it, so a copy that isn't among theirs any more
  counts as deleted (it isn't synced any more, and the Plex side is left as it is), but only when the whole list of their playlists
  was read (counted against Spotify's own total): after a short read it's left alone until the next sync.
- Their own files (local files) and podcast episodes in a playlist stay where they are and are
  never matched.

## Plex quirk: hidden repeat entries

Plex's API shows each track only once per playlist, but the database can contain a
second row for the same track (older Plex versions allowed it). The editor reads the
Plex database **read-only** to find those rows and can remove them (only when Plex
runs on this PC). Current Plex
ignores adding a track that's already in a playlist, so the editor blocks it too.

## The server's routes

`app.py`'s API is a table, `API_ROUTES` (below the `Handler` class): each entry is a method (or
any), a test (a path, a pattern for the whole path, or a function of the path and query), the
`Handler._api_…` method that answers it and, for the owner's own, `True` (the owner-only check
then comes before the method runs). The first entry that fits is used, so order matters. Before
the table: `/tidal/callback` and `/spotify/callback`, share links' pages (`/link/…`), the
static files, `OPEN_API` and `/api/remote/`. A request with an API key (`Authorization: Bearer sak_…`)
reaches only `API_KEY_PATHS` for its kind (see Home Assistant and API keys).

**Recent queues** (`queues.py`, 2026-11-16) are ordinary routes: `POST /api/queues` keeps one for
whoever's asking, `GET /api/queues` lists theirs, `GET /api/queues/<id>` gives one back, and
`POST /api/queues/forget` drops one or all. Each person only ever reaches their own.

**Edit Info** (`metaedit.py`, `infoproviders.py`, 2026-11-17) is five owner-only routes:
`GET`/`POST /api/edit/item/<id>` (what Plex has and its locks, then the save),
`POST /api/edit/lookup/<id>` (the providers' matches), `POST /api/edit/bulk/<id>` (the
whole-album preview, and the apply), `GET`/`POST /api/edit/providers` (which providers are set
up, and the owner's keys) and `GET /api/edit/image` (a provider's picture, fetched by the
server, only from `infoproviders.IMAGE_URL`). `metaedit.py` holds what each kind can have
changed and what Plex is told; it never guesses that a change went in — it reads the item back
and reports what Plex kept.

**Parties** (`party.py`, 2026-11-16) are handled before the table too, at `/api/party/…`, because they
are the one part of the API someone with no account here can reach: `Handler._party_guard` lets a signed-in
person through as themself, and anyone else only with the party cookie, and only to `PARTY_GUEST`.
`/party/<CODE>` serves `static/party.html`, the guest's page. Adds and takes reach the player hosting as
the remote's `add` and `remove` commands, so the queue everyone sees is the player's own.

**Tidal and Spotify sign-ins come back to the browser that started them** (`Handler._signin_back`,
`musicservices.TidalService.finish`). Starting one sets a 15-minute cookie, `ppe_<service>_bind`
(SameSite=Lax, so it's sent on the service's way back). Back with it, the sign-in is kept at once.
Back without it (the phone or Windows app opens sign-ins in the phone's or PC's own browser), the
account is signed in to but nothing is kept: a page says which account it is and whose StormAmp
sign-in, with **Finish Signing In** and **Cancel**. That stops anyone with the grant starting a
sign-in and sending its link to someone else, whose account would otherwise have become theirs.

**The old router** (one long if-chain, `Handler._route_old`, kept beside the table from 2026-11-09) was taken out on 2026-11-11, with its `oldRouter` switch: the table had run two days, and every address the old one answered is in it.

**Tidal, YouTube Music and Spotify** (the `Service` classes, the uploads and `SERVICES`) are in
`musicservices.py`, moved out of `app.py` on 2026-11-09. It reads what it needs of `app.py`
(settings, Plex, the library) as `app.<name>`: `app.py` hands itself over as it starts
(`musicservices.app = sys.modules[__name__]`). A YouTube Music upload run is `UploadRun` there:
send each song (or use its upload if it's there already), then watch for the sent ones.

**The player's interface** (2026-11-09): `native.js` (the Android app's own player in place of
`<audio>`) and `remote.js` (Play on…) reach the player only through `Player`, at the end of
`static/player.js`: a getter for each name they use, and a setter for the ones they replace
(native.js swaps in the app's engine: `loadCurrent`, `seekTo`, `togglePlay`, the reports...;
remote.js wraps `playQueue`, `playNext`, `addToQueue`, `playBook` to play on the player it
controls). Setting anything else throws, so what each may change is listed in one place; a name
either newly needs goes there. The other files still use the player's names directly.

## Tests

`python tests\run_all.py` runs every check that uses stand-ins only (no Plex, no network), one at a time
with a time limit, and is safe any time; `--plex` then runs the ones that use the real Plex server too;
`python tests\run_all.py auth books` runs only those named. The installer's build runs the offline ones.

Each offline check gets an empty temporary data folder (`STORMAMP_DATA`) and `STORMAMP_NO_PLEX=1`, so it never
reads or writes the real data folder or reaches the real Plex; the ones that import `app.py` also load
`tests\_isolate.py`, which refuses any write to the real data folder (also when a check is run on its own).
`--guard` also notes the real data folder's files before and after each check (size and time only) and lists
what changed. The checks run through node (`.js` beside them) fail when node is missing, unless
`STORMAMP_ALLOW_NO_NODE=1`. Scripts that use real services (YouTube Music sign-ins, the real Plex) are in
`tools\dev\`, not here. About 106 checks: about 100 offline, 6 with `--plex` (and `--android`, `--ha`).

Added since the list below was written (all offline, stand-ins only):
- `check_routeaccess`: who can reach every route (nobody, someone who isn't the owner, a party guest, each
  API key scope); a new route without a sample here fails it. Also `../` in static paths and the X-PPE header.
- `check_auditfix`: the 20 Nov 2026 audit's fixes: the Owner PIN, a page showing someone else refused (409),
  damaged saved files read from their last good copy, link previews ending, per-file locks let go, parties
  not open to guests looking like none, and `"/"` as a folder.
- `check_tv_setup`: setting a Samsung TV up from a phone (tizen/setup.js's SHA-256, HMAC and QR codes, the
  `/api/tvsetup/` routes, and the launcher itself against a stand-in for something else answering as StormAmp).
- `check_tvrelay`: the Samsung TV app from the StormAmp app on someone's computer (tvrelay.py, /api/tvapp/*): only
  people with the "tvapp" grant get the TV app's files and the relay, a "tvapps" key's update reaches only its own
  person's app and how it went comes back, the app closed is said plainly, a grant taken away stops key and relay.
- `check_samsungtv`: the Samsung TV App page (samsungtv.py) with stand-in Tizen tools: certificates found, wrong
  passwords refused, passwords kept only encrypted and given to the packager without a command line, Tizen's setting
  put back, a build per Tizen version signed once, automatic updates held while a TV plays, the "tvapps" API key.
- `check_settings_tabs`: Settings' tabs (Title Case headings), that the windows its search looks inside build
  their page with nothing awaited first, and Check For Updates in the pinned foot.
- `check_refresh_page`: a refresh coming back to the page that was open (`app.js` navRestore): the page is taken
  from the browser's history entry, never the address; a link, someone else signed in or a page that's gone means
  the start page with nothing said; the device's kept copy is the apps' only and short-lived; and every kind of
  page there is can be come back to. Read from the code.
- `check_watch_session`: a watch sign-in only for the phone app's own code, never a page's script.
- `check_fixes1118`: the 18 Nov 2026 audit's fixes.
- `check_download_claim.js` (run by `check_offline`, through node): what the page does with the Windows app's
  downloads at start, against an IndexedDB stand-in: the app's own list is taken (a record with no file is
  dropped), a read that fails is tried again first, and the 1.0.18 app is still told which downloads finished.
- `windows\downloads-selftest` (`dotnet run -c Release` in that folder; not part of `run_all.py`): the real
  `Downloads.cs` in temp folders: only what's in the index is listed, served or deleted; a download deleted by
  hand leaves the index; the index lost or an older version's is made again from the downloads there; which
  folders can be chosen; a folder change that fails, and one stopped dead at each point, put back or finished.
- `check_downsync`: Back to Plex: what goes in the Plex copy, keeping it in step, reading Plex back, waiting
  for downloads, and a sync that would take many songs out held back for Sync Anyway.
- `check_twoway`: Both Ways: edits on both sides at once, order and names, songs only one side has, the guard.
- `check_tidalpeople`, `check_ytmpeople`, `check_ytmsvc`: everyone's own Tidal and YouTube Music, kept apart.
- `check_ytmclient`, `check_ytmrelay`: YouTube Music uploads and calls done through the person's own PC.
- `check_ytmrenew`: staying signed in to YouTube Music (the cookies Google hands back), against a stand-in.
- `check_namelimit`: a synced playlist's name kept to the lowest limit of the services keeping it in step: which
  limit, the editor refusing a longer name, and a sync cutting one in Plex (Both Ways' half is in `check_twoway`).
- `check_plexgone`: a Plex playlist copied to a service, then deleted in Plex: said plainly, the copy left
  alone, and stopping it or bringing the copy back into Plex.
- `check_ytmreadback`: a YouTube Music copy read back after a sync: a removal YouTube Music turns down, a
  read that shows the playlist as it was a moment ago, the songs a wrong copy has too many of or lacks, and a
  song YouTube Music puts in as another video of it.
- `check_tidalmark`: Tidal's albums, artists and songs you have, opening in the library.
- `check_mvhls`: music videos converted by Plex as they go (HLS).
- `check_mvalign`: where a song is in its music video (`mvalign.py`), from made-up sound: an intro, a scene
  and an outro, a radio edit, another song, silence.
- `check_mvaway`: music videos and the app put away and back (`check_mv_away.js`, node): all of `mv.js`
  with a fake page, the way Android's WebView and Safari pause a hidden video, the Android app's word
  coming late, the network not back, Plex's conversion gone, picture-in-picture, the TV's part, and the
  seek bar and lyrics going by where the song is in the video; a far jump losing the read, and a video
  ending onto a song with none (in the little window too).
- `check_nowart`: the now-playing cover's public address (Show On Discord).
- `check_peoplewait`, `check_plexpeople`: Settings › People for someone who hasn't signed in yet; who the
  server is shared with.
- `check_recent`: Recently Downloaded.
- `check_tidalwait`: Tidal songs added to a playlist: waiting, put in at their place, and every sync left right.
- `check_ytdl`: YouTube Music in the search and yt-dlp downloads: results, album details, tools checked by SHA-256, where a download goes, its tags and cover, no sign-in given to yt-dlp, the grants.
- `check_ytdllogin`: the spare Google account for downloads: used only when YouTube refuses without it, its file gone afterwards, renewals kept, an ended one not used, the playlists' own account refused, never logged or shown.
- `check_ytvideo`: YouTube Music music videos with yt-dlp: an artist's whole list, strict "you have it" matching (extras off, live apart), where each is filed and its .nfo, the formats, skipping, Activity's batch row.
- `check_pcbridge`: the Windows app's bridge and the pages agree on what it can do.
- `check_scriptnames`: no two of the page's scripts declare the same top-level name.
- `check_playfrom`, `check_pageheld`, `check_takenaway`: Play From…, what the page holds on to, and music taken
  away rather than paused (through node).
- `check_vizshapes`: the visualisers' shape names, and (`check_vizshapes.js`, through node) every shape built
  with a stand-in canvas.

- `python tests\check_auth.py`: offline. Sessions, renewal, logout, and the host-name check.
- `python -I tests\check_editinfo.py`: offline, stand-ins only. Edit Info: the exact request Plex is
  sent for a plain field, a tag and a lock, and for every song and album field by Plex's own name
  (through the real `Plex.edit_item` and `Plex.rate`); an album renamed and its artist changed; that
  a song's album can't be written on the song; a save that fails part-way being put back, and said;
  that an unchanged form sends nothing; the values that are
  refused; that a change Plex doesn't take is reported rather than shown as done; pictures from a file
  and from a provider; each provider's answers being read correctly and only its own picture addresses
  being allowed; the whole-album preview lining songs up by disc and track number; and that every
  `/api/edit` route is the owner's only and out of an API key's reach.
- `python -I tests\check_party.py <StormAmp folder>`: offline, stand-ins only. Parties: who may join
  (this server's people, or a guest with the link), that a guest's sign-in reaches the party and nothing
  else, that adds reach the host's player as the remote's `add`, that only your own adds can be taken
  back, where Tidal songs may come from, saving a party as a playlist, the long poll, and starting one from
  a playlist (it's put on the player first, the party takes its name, and someone else's playlist
  can't be started from). Also: a song added while the host's player is away still reaches it minutes
  later (while playing and skipping still go stale in seconds), the party shows it waiting meanwhile,
  and Play Next only for whoever the host allowed. Covers: an album of the library by its key, a song
  from Tidal by its address on Tidal, and nothing that isn't a music service's address.
- `python tests\check_tidal.py`: offline. Choosing Tidal tracks, the reorder moves, and syncs
  against an in-memory Tidal.
- `python tools\dev\ytm_check.py` (real services: not a check, kept out of `tests\`): read-only, on the StormAmp PC. Tries each saved YouTube Music
  sign-in (account, library, two saved copies) and prints no cookie or token values.
  `--renew` also tries a renewal from the sign-in window's profile, without saving it.
- `python tests\check_remote.py`: offline (about 10 s). Play on…'s relay (`remote.py`): only
  your own players, commands held and delivered, stale ones dropped, a server restart. A
  Chromecast counts for Activity only, never for Play on….
- `python tests\check_paths.py`: offline (instant). Plex's paths as this PC sees them
  (`paths.py`): prefix pairs in every style, network paths both ways, the longest pair
  winning, folder boundaries, and what doesn't match being left alone.
- `python tests\check_libation.py`: offline (about 30 s). The Libation helper
  (`libation-helper/helper.py`) against a stand-in LibationCli (`tests\fake_libationcli.py`):
  the key, signing in (a bad address, a cancel, and a failed sign-in tidied away), checks and
  downloads, a shared book downloaded once, failures and Check now, a sign-in waiting for a
  download, unlinking.
- `python tests\check_plsections.py`: offline (a second). The playlist list's sections
  (`auth.py` `Prefs`, and `static/app.js` read as text): an order and the hidden ones kept
  per person, names refused that the page would never send, a section StormAmp doesn't know
  yet keeping its place, and the walk that puts a section added later in at its usual place.
- `python tests\check_playlistbackup.py`: offline (a few seconds). Playlist backups
  (`playlistbackup.py`) against a stand-in Plex: the backup file format, names and encoding,
  a folder per person, Plex's own and empty playlists left out, one failing not stopping
  the others, and the nightly timing.
- `python tests\check_audible.py`: offline (about 20 s). `audible.py` against the helper on
  the stand-in: who may link what, each person's books, Check now, Activity, Audiobookshelf
  asked to scan when books arrive, unlinking.
- `python tests\check_audible_shelf.py`: offline (a few seconds). Downloaded books into the
  downloader's My Books, against `fake_abs.py`: found by folder name or details, waiting for
  a scan, ones from before linking, only with Books, taken off staying off, and giving up after 2 days.
- `python tests\check_books.py`: offline (about 15 s). Books (`audiobooks.py`) against a
  stand-in Audiobookshelf (`tests\fake_abs.py`, which also runs on its own for trying the
  pages: `python tests\fake_abs.py 18379 <folder for its audio>`; needs ffmpeg): each
  person's own sign-in and progress, search (title, author, narrator, series), series in order,
  renewing and ending sign-ins, files with Range, where you're up to from Now Playing reports,
  refreshing a library (admins only, one scan at a time, done when its scan task is) and its scans for Activity (who asked, Audiobookshelf's own, how many new books), ebooks (an ebook-only book, a PDF beside audio, the file, where you're up to kept apart from listening), places kept with no connection (sent with when they were: an older one doesn't overwrite newer progress), a server change. `fake_abs.py --ebooks` adds the ebooks when running it on its own.
- `python tests\check_readalong.py`: offline (about 30 s). Read-along text (`readalong.py`)
  against `tests\fake_abs.py` and a stand-in transcriber (`tests\fake_transcriber.py`):
  making a book's text, the queue, stopping part way and carrying on, failures tried again,
  a wrong key, and a restart. Then in the ebook's words: a book with an EPUB and a narrator's
  intro (matched, headings, the intro kept as Whisper's, in time order, Whisper's on
  request), one with only a PDF, and one whose ebook is another text (not used).
- `python tests\check_deleted.py`: offline, a few seconds. Deleting songs from the library, against a stand-in Plex and
  Tidal and a made-up music folder: only what was shown goes, the trash and Put Back, playlists and their places, the
  syncs, Find Missing Songs, a file in use, a stop part way, and the owner only (people, keys and nobody refused).
- `python tests\check_dupes.py`: offline, instant. The library duplicate checker's tabs
  (`dupes.py`: same file, same folder, formats, same album, other albums) from made-up tracks.
- `python tests\check_import.py`: importing backups whose paths are off, against a made-up
  library: commas and characters the backups lose, `file://` M3Us, relative paths, a file in two
  library folders, wrong paths found by title and length.
- `python tests\check_search.py`: offline. The library search: words in any order across a song's
  title, artist and album, with small typos, and the word left out when nothing has them all.
- `python tests\check_search_cap.py`: offline, about a minute. A made-up 40,000-song library: long queries (60 words,
  a 100,000-character paste) answer within 4 s, and ordinary searches still find the song.
- `python tests\check_jsonstore.py`: offline. State files saved with a byte order mark are read; the update and
  playlist-watch files keep a .prev and are asked again while Windows has them open.
- `python tests\check_shares.py <StormAmp folder>`: offline. Shared playlists against stand-in Plex
  servers: each kind of sharing, what each may change, leaving, backups of others' edits.
- `python tests\check_sharedsync.py <StormAmp folder>`: offline. Syncing a shared playlist, on Tidal, YouTube
  Music and Spotify stand-ins: the people it's shared with only Plex to the service, when set up and at each
  run; existing syncs paused, switched or turned off; its owner every direction; sharing ended and given back.
- `python tests\check_links.py <StormAmp folder>`: offline. Share links against a made-up library and a
  stand-in Tidal: the StormAmp and Tidal links, link pages and their previews.
- `python tests\check_foryou.py <StormAmp folder>`: offline. Radio, mixes and the year in review from a
  made-up library and play history.
- `python -I tests\check_year_notice.py`: offline. December's Your Year Is Ready with faked dates: December only,
  once per person across two signed-in devices, kept through a restart.
- `python tests\check_apikeys.py`: offline. API keys through a test copy on port 8768: shown once, only
  their hash kept, each kind reaching only what it should, revoked and locked keys refused.
- `python tests\check_keyplay.py`: offline. Finding a playlist or song by name for a play key.
- `python tests\check_follows.py`, `check_atmos.py`, `check_updates.py`: offline. Following artists,
  Dolby Atmos made stereo, and server updates (see those parts).
- `python tests\check_videos.py`: music videos' versions (from made-up files): what each is,
  from its .nfo or title, and which a song gets first.
- `python -I tests\check_queues.py <StormAmp folder>`: offline, stand-ins only. Recent queues: kept
  just before one is lost and got back; the last ten; each person's own; songs on a phone left out of
  the server's copy with the song that was playing still right; nothing private kept; a long queue cut
  down around it; the same queue kept twice counting once; forgetting; and a party's queue when it ends.
- `python -I tests\check_dlonce.py <StormAmp folder>`: offline, stand-ins only. A song downloaded
  with Tidarr isn't downloaded again by another way to it (its single, then the song), unless asked.
- `python -I tests\check_samealbum.py <StormAmp folder>`: offline, stand-ins only. A Tidal album
  page ticks a song only for a library copy on that same album, not one on its single.
- `python -I tests\check_actmatch.py <StormAmp folder>`: offline, stand-ins only. Activity's Plex rows
  each matched to their own StormAmp player (two players on the same song), so Control and Bring
  Here show on the right one.
- `python -I tests\check_continue.py <StormAmp folder>`: offline, stand-ins only. Carry on from
  another device: places kept per person and device, the phone's own songs left out, a playing
  device paused, API keys refused, kept through a restart.

The remaining tests run against the live Plex server:

- `python tests\check_duplicates.py`: read-only. Unit cases for the duplicate / live /
  alternative-version rules, then lists what each playlist would show.
- `python tests\check_matching.py`: read-only. Re-matches the newest backups of every
  playlist and compares them with live Plex, plus the hard files (old `M:` backup, Soundiiz exports).
- `python tools\dev\explain.py <file> [n] [--compare-playlist NAME]`: shows the match decisions for one file.
- `python tests\check_setup.py`: choosing the Plex server, with this PC's server reached
  by its network address as if it were elsewhere. Temporary settings and cache copy;
  plex.tv is replaced with stand-ins; nothing is written to Plex.
- `python tests\check_users.py`: Sign in with Plex and what a friend can and can't do, on
  port 8767 with temporary settings. plex.tv is replaced with stand-ins; nothing is written to Plex.
- `python tests\check_apply.py`: creates a throwaway `ZZ PPE test …` playlist, exercises
  every kind of edit with read-back checks, then deletes it.
- `python tests\check_details.py`: the same for the poster and description (sets, clears,
  uploads PNG and JPEG posters, back to the collage), then deletes the playlist.

## No warranty

StormAmp is provided **as is, with no warranty of any kind**, and you use all of it (the server, the web app,
the Android, watch, Windows and TV apps, and the Home Assistant integration) **at your own risk**. It changes
your Plex playlists and song details, syncs with Tidal, YouTube Music and Spotify, and can download and delete
files, so keep backups of your music and playlists. The StormAmp authors aren't liable for any loss or damage
from using it. The full terms are sections 15 and 16 of the [AGPL-3.0](LICENSE).

## Licence

Copyright (C) 2026 the StormAmp authors.

StormAmp (the server, the web app, the Android, watch and Windows apps, the TV launcher and the Home Assistant
integration) is free software: you can use it, change it and share it under the terms of the **GNU Affero General
Public License, version 3** (AGPL-3.0), in [LICENSE](LICENSE). It comes with no warranty.

In short: anyone may run it, change it and give it to others, even for money, but whoever gives out a changed version,
or runs one for other people over a network, must offer those people its full source under the same licence.

Please give a changed version you share a name of its own, not "StormAmp", so it isn't taken for this one.

What StormAmp bundles keeps its own licence: epub.js and JSZip (`static\vendor\`, their licence files beside them);
in the Windows server installer, Python (PSF licence), the packages in `requirements.txt` (each its own, all
permissive) and FFmpeg (GPL version 3, its licence in `ffmpeg\`). FFmpeg's source, with that of the libraries in it, is
`ffmpeg-<version>-source.zip` beside the installer on each release that has FFmpeg 9.1 or later; which FFmpeg, and where its
source comes from, is in `installer\ffmpeg.json`.

The apps are built with others' libraries, which keep their own licences too (as their packages state):
- **Android app** (`android/app/build.gradle.kts`): AndroidX Media3 (ExoPlayer, session, datasource), Activity,
  Browser, Core, Fragment and MediaRouter, Google's ZXing core (the TV's set-up QR code), Kadb (Install on Watch)
  and Firebase Cloud Messaging: Apache 2.0. Google Play services Cast and Wearable: Google's Android Software
  Development Kit License. Kotlin's standard library: Apache 2.0.
- **Watch app** (`android/wear/build.gradle.kts`): AndroidX Media3, Core, Wear Tiles, ProtoLayout and Wear Ongoing,
  and Guava: Apache 2.0. Google Play services Wearable: Google's Android Software Development Kit License.
- **Windows app** (`windows/StormAmpPlayer/StormAmpPlayer.csproj`, `ytmclient/StormAmp.YtmClient.csproj`): .NET 8,
  Windows Forms, System.Drawing.Common and System.Security.Cryptography.ProtectedData: MIT. The WebView2 SDK
  (Microsoft.Web.WebView2): Microsoft's BSD-style licence. TagLib# (TagLibSharp): LGPL 2.1, unchanged (its
  source is at github.com/mono/taglib-sharp).
- **Home Assistant integration** (`homeassistant/custom_components/stormamp/manifest.json`): no packages of its own;
  it runs inside Home Assistant (Apache 2.0).
- Used only to test them, never shipped: JUnit 4 (EPL 1.0) and AndroidX Test (Apache 2.0).
