# StormAmp Player for Windows

StormAmp in a window of its own, like the Android app: the same screens (the server's own pages, in
Microsoft's WebView2), plus what a browser tab can't do.

- **Close to tray.** The window's ✕ puts it in the tray and the music keeps playing. Click the tray icon
  to bring it back; right-click it for Play / Pause, Next, Previous and Quit. Turn this off in
  Settings › This App › Close to Tray.
- **Full screen.** A full-screen visualiser or music video covers the whole monitor the window's on: no title bar or
  borders, and the taskbar behind it. F11, or the Full Screen button beside Refresh, does the same for the whole app.
  F11 or Esc leaves it, and the window goes back as it was (maximised, filling half the screen, or its own size and
  place); with a menu, window or panel open, Esc shuts that first. Closing to the tray leaves full screen too. Alt+Tab, the
  Windows key and notifications work as ever (Windows can hold notifications back in full screen: Windows Settings ›
  System › Notifications › Do not disturb). The screen stays on while a visualiser or video plays, not while the app's
  minimised or in the tray. It isn't the "exclusive" full screen some games have, which a web page can't use; it looks
  the same. A window snapped with Windows' Snap goes back to the same place and size, but Windows no longer counts it as snapped.
- **Media keys.** The keyboard's play/pause, next and previous keys and Windows' own media controls
  (the volume flyout, the lock screen) work as they do for a browser. Windows lists the player there as
  "msedgewebview2".
- **Downloads to a folder you choose.** Settings › This App › Download Folder (Music\StormAmp Downloads to
  start with). Change… moves the songs already downloaded. **The download folder is StormAmp's own: don't keep
  anything else in it.** Change… only takes an empty folder, or one that was a StormAmp download folder before.
  The app keeps an index of its downloads (downloads.json, beside its settings) and only ever lists, moves or
  deletes what's in it; anything else found in the folder is left alone. A download deleted by hand drops out
  of the index, and the song can be downloaded again. With no index for the folder (a first run, the index
  lost, an older version's) it's made from every file there that's named like a download; the page then keeps
  the ones your downloaded playlists and albums have and deletes the rest, and unfinished downloads left by a
  crash are cleared as the app starts, so nothing of StormAmp's is left in the folder unlisted.
  A folder change is written down before it starts, so one cut short is put back, or finished, at the next start.
  A file of a download's name that isn't one of StormAmp's is never replaced: that download fails, saying so, and a
  folder change into a folder holding one moves nothing. If the folder isn't there, nor the folder it's in, but its downloads are
  in the index (a drive not back yet), it isn't made again empty: downloading says the folder isn't there, and the
  downloads are all there again once the drive is. If only the download folder itself is gone (deleted by hand), it's
  made again, and the songs that were in it can be downloaded again.
  Each file is named by the song's number in Plex. Downloaded songs play with no connection: once StormAmp has been open with a connection, the
  app opens offline too.
- **With the server off.** The app opens from its kept copy of StormAmp's page, so the window isn't blank:
  a bar under the header says StormAmp can't be reached, with Try Again and Change Server… beside it, and
  says whether there's anything to play here (downloads, Music on This PC). The server is asked again
  every 15 seconds and the app picks up by itself when it answers. The app's own "can't be reached" page
  (offline.html, with the same two buttons) only shows when there's no kept copy either - the very first
  run, or after the app's data has been cleared.
- **Music on this PC.** Library › On This PC plays the songs in the folders you choose (Folders tab, or
  Settings › Local Music › Music Folders): never the whole PC. It also reads the .m3u/.m3u8 playlists in those
  folders, and offers PC Playlists, which mix songs on this PC with songs from the library. None of it
  is sent to StormAmp: names, paths and tags stay on the PC (local.js stops any request that carries
  them).
- **Saved servers.** Once it has used more than one StormAmp server, Settings › This App › StormAmp Server ›
  Change… has a drop-down of the others (the last 8, each with its home address): pick one, then Connect.
  Forget takes the one picked off the list. Only addresses are kept; each server's sign-in stays its own.
- **Home address.** Settings › This App › StormAmp Server › Change… also takes a home address (for
  example http://192.168.1.10:8765), as the Android app does. The page stays on the web address, but while
  the home address answers, everything comes straight from it over the home network (2026-11-15; it was
  songs and downloads only): the page, what it asks the server (with its sign-in cookie, and any cookie set
  there kept as the web address's), notifications and updates. So at home it works even with the web address
  down. When home answers again, StormAmp carries on by itself: offline, it's told it has a connection and
  goes on as it is (no reload); the "can't be reached" page opens it again. It's checked when the app starts
  (before the page opens, 1.2 s at most), when the network changes, and every 15 s after; a request that
  can't reach it goes to the web address (one that sends something isn't sent twice). Tidal and Spotify
  sign-ins coming back, share links and a YouTube Music sign-in being handed over always use the web address.
- **Show On Discord.** Your Discord profile can show what you're playing here, the way it does for
  Spotify: "Listening to StormAmp", the song, who it's by, the album cover and a progress bar. Off until
  you turn it on in Settings › This App › Show On Discord. It needs a free Discord application of your own —
  Set Up… in that row says how, and takes the Application ID it gives you (just the number: StormAmp
  never asks for your Discord password or a token). Whatever you name that application is what Discord
  shows after "Listening to".

  It follows whatever **you** have music on, not only this PC: if nothing is playing here but your
  phone, a TV or another browser is (the server already knows, since all your players tell it), that
  song is what shows. The one heard from most recently wins if two are going, and a player left
  paused is ignored, so a phone put down hours ago doesn't leave a song sitting on your profile.
  Only your own players count, never anyone else's.

  It only works beside the Discord desktop app on this same PC, and only ever posts to the Discord
  signed in there — Discord has no way for a server or a phone to set someone's status, which is why
  there's no version of this on Android or the iPhone, and why each person who wants it runs it on
  their own PC (their own Discord, their own music). In Discord, User Settings › Activity Privacy ›
  Share your detected activities with others has to be on. If Discord isn't running, the row says so
  and it starts showing as soon as Discord opens.

  Covers: songs from Tidal, Spotify and YouTube Music already have a cover address anyone can fetch,
  and that one is used. A song from your own library has its cover on your StormAmp server, and Discord
  fetches the picture itself, so the server hands out an address for that one cover that asks nobody to
  sign in: a key the server signs itself, good for a month, naming that cover and nothing else (the page
  asks for one with `/api/nowart/<song>`, and `/nowart/<key>` serves it). Your Plex token stays on the
  server, your sign-in never leaves the PC, and the library can't be read through that address — but the
  server's own address is part of the picture's address, so anyone who looks closely at your Discord
  status can see where your StormAmp is. That is the price of showing your own covers.

  The page has to ask the server for that address, which takes a moment, so the lookup below holds back
  three seconds first (`ArtGrace`): otherwise every song you play would cost a lookup, and show that
  cover before your own arrived.

  Where the server can't give one — it's an older server, or what's playing isn't in the library — the
  cover is looked up by name in Apple's public music search instead (no account, no key): the artist,
  album and title of what's playing go to Apple and nothing else. Apple's search always answers
  something, so an answer is only used when it really is that song: the right artist, the right title,
  and the right album where there is one. Nothing fits, nothing shows — somebody else's cover is worse
  than no cover. Answers are kept in discord-art.json so the same album is only looked up once.

  What it sends is kept well inside Discord's limit of five status updates every twenty seconds: only
  a real change goes (a new song, play, pause, a jump of 10 s or more), never the clock simply ticking
  on. The bar is worked out from where the song is up to, so it shows the song's real place and length,
  and it's sent again after a jump, a new song or playing again. Paused for more than a couple of
  seconds, the status comes off your profile until you play again (`PauseGrace`): Discord can't show a
  stopped clock, and an activity with no bar gets Discord's own timer counting up from when it first
  went up, so leaving a paused song on showed a running "♫ 21:09". The couple of seconds' wait is so a
  song ending and the next starting doesn't blink it off. Stopping, quitting StormAmp or turning the
  setting off takes the status off too.

- **Plays from the tray.** In the tray or after starting with Windows, the page is still "visible" to
  WebView2 (KeepPageAwake), so Play from the tray and the next song in the queue start without the window.
- **One at a time.** Starting it again shows the one that's running.
- **Start with Windows.** Settings › This App › Start with Windows: it opens in the tray when you sign in
  (this Windows user only).
- **Notifications.** While it's open or in the tray, Windows notifications when your jobs on the
  server finish (Tidal downloads, uploads, syncs, backups, Audible, read-along text), new releases
  from artists you follow, and app updates; the jobs still going show on the tray icon's tooltip. Each
  can be turned off in Settings › This App › Notifications. Windows' own notification settings have to
  allow them too.
- **Updates itself.** It asks the server for a newer version two minutes after it starts and every 6
  hours (or Settings › About › Check for Updates), downloads it when you say, and installs it when you
  say (StormAmp restarts) or when you Quit.

The server's own tray app (StormAmp.exe) has the same icon with a server badge, so the two aren't
mixed up.

## Rip CD

Activity › Quick Settings › **Rip CD** (18 December 2026), shown only in this app and only to someone the owner
lets rip (Settings › People › CDs: **Rip CDs**, then **Rip To Library** and/or **Rip To Folder**; the server checks
again on every call). Nothing to install on the PC:

- **Drives.** Every CD drive is listed with its maker and model and what's in it (*Audio CD, 12 Tracks*, *Not an
  Audio CD*, *No Disc*); the one last ripped with is chosen when it has a CD.
- **Cover.** The release's own (Cover Art Archive), or **Choose Picture**: the panel makes it a JPEG and sends it to
  the server (`POST /api/rip/cover`, held in memory for the person who sent it, their last four), and the app
  fetches it for the rip by its token (`ownCover`). It goes in every file and beside them; a cover the folder has
  already is left. A cover that can't be fetched is said, and the rip goes on without.
- **Reading.** The drive is read through Windows' own CD-ROM driver (`CdRom.cs`: the table of contents, raw
  audio sectors, eject; no other program). *Careful* (the default) reads each track twice and compares them
  sector by sector (1/75 of a second); a sector that differs, or won't read, is read again up to 8 times, after
  reading far away so the drive's cache can't hand the same answer back, until two reads agree. *Thorough* (28
  December 2026, for damaged discs) tries up to 40 times, with the drive asked to slow to 4x (some don't listen),
  until three agree, or two when no other two do. *Fast* reads once and only retries errors. Each sector is judged by
  itself, so a scratch doesn't spoil the good audio beside it. One no reads agree on keeps the commonest answer and
  is counted unsure; one that never reads is left silent and counted. The most spent on a third of a second of audio
  is about a minute, or four when Thorough. Each track then says *Read Cleanly*, *Fixed by Reading Again* or
  *Possible Errors*, with its CRC (as EAC shows it) and the times to listen at.
- **Damaged discs** (28 December 2026). **Skip This Track** leaves the track being read and goes on. **Rip Bad Tracks
  Again**, after a rip, reads the tracks with possible errors, and any skipped, again thoroughly (`CdRip.Again`; not
  one AccurateRip has already shown is right). A better read (fewer bad and unsure sectors, or a match in AccurateRip)
  takes the file's place; otherwise the file stays. Only a file that rip made is ever replaced, only while it's as the
  rip left it, and only with the same disc in the drive. In the library the server keeps track of that by a token it
  gave for each track (`app.rip_put_add`, in memory: gone after a restart, when the file is left and why is said). It
  works until the app is closed or another CD is ripped. The disc isn't ejected while there are tracks to read again.
- **Ripped Already** (28 December 2026). Each disc ripped is remembered by its MusicBrainz disc ID (worked out from its
  table of contents, so any audio CD has one), with where its files went and the names used; it's known again only while
  a file of it is still there under the name it was given. Folder rips: `rip-discs` in the app's data folder
  (`CdRip.Remember`, `CdRip.Ripped`, given with the drives by `Scan`), this computer's only. Library rips: the server's
  `rip-discs.json` (`ripcd.remember`, from the ID tagged in each FLAC the app sends, so older apps' count too; asked
  by `/api/rip/ripped`, for those who may rip into the library). Files moved or renamed since aren't found.
- **Find**, beside each track: named by its sound first (below), with a search by name under it for when that can't
  tell (28 December 2026): that track alone looked for among MusicBrainz's recordings
  (`ripcd.track_matches`, `/api/rip/tracks`), for a mixtape. Closest by title and artist, then length (a hint only:
  mixtapes fade and cut); the one chosen gives the track its title, artist and MusicBrainz recording ID.
- **Find** and **Find All** by sound (28 December 2026; called Listen until the 29th): 12 seconds of the track read once
  (`CdRip.Clip`, mono WAV, a third of the way in; two thirds if that part isn't known), handed to the page, which sends it
  to `/api/rip/name` (`recognise.py`, held in memory only; not put in the Identify Song list). Shazam answers about
  3 asks a minute (measured 29 December; `recognise.Pace`, shared with Identify Song): sooner is a 429 with `wait`, and
  the page asks again by itself then. One sped up or slowed down comes as not `sure`, with its `speed` in percent. A track with a name already is
  offered what was heard. Not while a CD is being ripped.
- **Past Rips**: how each of the last 30 rips went, track by track, kept in `rip-reports` in the app's data folder;
  **Copy Report** puts one on the clipboard.
- **Read offset.** Every make and model of drive reads audio a little early or late (by a set number of
  samples). The panel's **Read Offset** comes from what was last used with that drive (kept by the app, by the
  maker and model Windows gives), else from AccurateRip's list of drives (`ripcd.drive_offset`, the list kept on
  the server for a month), else 0. Reading puts it right (a sector more either side is read; past the start or
  end of the disc's audio is silence, as EAC leaves it), so the files and CRCs are what AccurateRip counts.
- **AccurateRip** (`AccurateRip.cs`; **Check With AccurateRip**, on by default). The disc's three AccurateRip IDs
  are worked out from its whole table of contents (an Enhanced CD's data track counts in the lead-out), the
  server fetches its entry (`ripcd.accuraterip`; plain HTTP, AccurateRip has no HTTPS; nothing about the person
  is sent), and each track's v1 and v2 checksums are set beside it: *Accurate (12 agree)*, *Not Accurate*, or
  *Not in AccurateRip*. The panel says before ripping whether the disc is there. A track that doesn't match is
  tried shifted up to 5 sectors either way (one pass, a running sum: `AccurateRip.FindShift`); a match there says
  *Accurate Only Shifted +48*, and when two or more tracks agree on the same shift (none as read) it offers
  **Use +N For This Drive**. That can also mean another pressing of the CD, so it's offered, not set, and the
  files already made stay as they were read. No AccurateRip results are sent back to AccurateRip.
- **Looking it up** (the server, `ripcd.py`): MusicBrainz by the disc's ID, then by its table of contents (for a
  pressing nobody has attached the ID to), then gnudb (asked as "stormamp", never with anyone's email: it may
  refuse). Pick a release, edit the artist, album, year,
  genre, disc number and each track's title and artist, untick tracks to leave out. **Skip Lookup** goes straight
  there with nothing filled in; **Find Close Matches** lists releases like the words typed, to choose from; **Clear
  Names** starts over.
- **FLAC** is made on the PC (`Flac.cs`, lossless, a few per cent bigger than `flac -8`) and tagged with
  TagLibSharp: names, numbers, year, genre, the MusicBrainz release, release group, disc and recording IDs,
  and the Cover Art Archive's front cover.
- **Rip To Library**: each FLAC goes to the server, which makes the format chosen with its ffmpeg and files it in
  the Plex music folder chosen as `Album Artist\[Year] Album\NN. Title.ext` (`D-NN.` for a set of discs), the
  way Tidarr's downloads are named, with `cover.jpg`. **Tell Plex Now** has Plex look at the folder as each
  track arrives. **Rip To Folder**: into the folder chosen here (Music\StormAmp Rips until another is), in
  Artist and Album Folders or straight in; FLAC as it is, other formats made by the server and sent back.
  Opus gets its cover put in here (ffmpeg leaves it out); WAV keeps only basic tags.
- Before ripping it warns when the library has the album already (the strict match New Releases uses: a
  deluxe or live edition is its own). When any of the tracks are where they'd go already (the same name, in any format:
  `ripcd.there` for the library, `CdRip.There` for a folder) it asks first: **Replace Files** (each old file goes once
  the new one's finished, one in another format too; in the library the owner only, as deleting is), or **Save In
  Another Folder** (`[Year] Album-1`, `-2`...). Otherwise a file already there is never replaced (but for **Rip Bad
  Tracks Again**, above). One rip at a time; Cancel
  stops after the sector it's on, and what's finished stays. A swapped disc is refused (its disc ID is checked
  against the one looked up). **Eject When Done**, and Eject and Open Folder after.

Checks: `cd rip-selftest && dotnet run -c Release` (a stand-in drive and server: MusicBrainz's example disc ID,
an Enhanced CD, the FLAC encoder decoded back by ffmpeg sample for sample, careful reading fixing a sector that
reads wrong once and owning up to one that never reads, damaged discs read all three ways, a track skipped, bad
tracks read again (better, no better, the file changed since, another disc), whole rips to a folder and the library, Cancel, a
swapped disc, files already there, the server refusing) and `python tests\check_ripcd.py` (the lookups against
canned answers, naming, each format through ffmpeg, the grants). The AccurateRip parts are checked against
whipper's own test disc (its IDs and entry path, which whipper checked against EAC) and its sample entry, the
AccurateRip reference checksum loop worked out in both C# and Python, shifts found either way up to 5 sectors,
and offsets put right with a stand-in drive that reads 48 samples out. **Not yet tried with a real CD or drive.**

## YouTube Music uploads from this PC

Uploading to YouTube Music needs a signed-in YouTube *web* session, which Google won't let an
app make (a sign-in page inside an app is answered "This browser or app may not be secure").
The server can hold one someone hands it (StormAmp's YouTube Music page), but then it sits on
the server owner's machine, and a server that uploads for you must hold your sign-in in the
clear while it uses it. Nobody can make that untrue.

So the third choice, which this app is for: **the sign-in never leaves the person's own PC**.
This app signs them in, keeps the cookies here, uploads to Google itself, and tells the server
only what landed. The server never holds the credential.

Everything that isn't a window is in **[ytmclient](../ytmclient/README.md)** - a `net8.0`
project (not `net8.0-windows`, so a Linux front end can use it unchanged): making the sign-in,
keeping it, renewing it, uploading, and the server calls. That README has the how and why of
each piece; nothing about uploads lives in this project. What's here is only the Windows end:

- `YtmUploads.cs` runs the work off the window's thread and tells the page how it's going
  (`ppeYtm`, as `Updater` has `ppeUpdate`).
- `Bridge.cs` adds `ytmUploads` (which only this app answers true to, so the page offers the
  choice nowhere else), `ytmStatus`, `ytmSignIn`, `ytmSignOut`, `ytmUpload` and `ytmCancel`.
- The sign-in is kept in `%LOCALAPPDATA%\StormAmp Player\ytm-session.dpapi`, encrypted for this
  Windows account; the sign-in browser's profile is `ytm-signin\` and the files being uploaded
  pass through `ytm-uploads\`, both under the same folder.

On the page (StormAmp's YouTube Music page, Your YouTube Sign-In), the choice reads: not at
all, kept by StormAmp, or on this computer. Choosing this computer forgets whatever sign-in the
server was holding, and from then on the server refuses to take one for that person or to
upload on their behalf.

**Syncing goes through this app too.** Since August 2025 YouTube Music refuses a Google sign-in
from an app like StormAmp (HTTP 400), so a YouTube session is the only thing that syncs - and
for this person it's here. So while this app is open and signed in, the server's sync hands it
each YouTube Music call it would make; the app checks it's one a sync makes, signs it with the
session kept here, and hands back YouTube Music's answer. The cookies never go to the server.
That's `ytmclient/Relay.cs` (and the server's `ytmrelay.py`); `YtmUploads` starts it when the
app opens and stops it when the app quits.

What this costs the person: uploads, and syncing their playlists, happen while this app is
running, not on the server. That is the trade: the server never sees their sign-in, and in
exchange it can't work on their behalf while their PC is off. A sync asked for while the app
is closed says so; the nightly one runs once the app is open again.

**Uploading from a phone.** The upload buttons are in this app, and on the person's phone too:
pressed there, the server keeps the request, and this app collects it with its next "anything
for me?" (`/api/ytm/relay/next?take=uploads`; saying it takes them is what lets the page offer
them, so an older app is never asked) and uploads from here, after any run going. Each run's
progress goes back to the server (`/api/ytm/client/progress`), so Activity shows it wherever
the person is looking.

## Building

Needs the .NET 8 SDK; WebView2 comes with Windows 11.

```
powershell -NoProfile -ExecutionPolicy Bypass -File windows\publish.ps1 -Bump
```

That makes one file, `dist\StormAmp Player\StormAmpPlayer.exe`, and also puts it in `pcapp\` (with
StormAmpPlayer.json: its version, size, SHA-256 and signature), where the server offers it to the apps
already installed. `-Bump` raises the version's last number first: an installed app only updates to a
newer version. Leave it off to rebuild without offering an update.

Each version is signed (`windows\sign_player.py`, ECDSA P-256 over "StormAmpPlayer|version|size|sha256",
with `private\release-signing\windows-app-key.pem`, kept out of git). The app checks that signature with
the public key built into it (`Updater.PublicKey`) before it offers an update, then the download's size
and SHA-256 against the signed ones, so a copy changed on the way (plain http at home) or on the server
isn't taken. Back the key up: without it, installed apps can only be updated by putting the next version
in by hand. Apps from before this (1.0.x) don't check, so install the first signed version by hand.

It also builds the installer, `dist\StormAmpSetup.exe` (setup.iss; needs Inno Setup 6:
`winget install JRSoftware.InnoSetup`), and puts it in `pcapp\` too. Signed-in people on a Windows PC
get it from StormAmp in their browser: it's offered once a month, and Settings › Devices › Windows App
offers it any time (only to people the server would give the Android app to).

The installer is for one Windows user and needs no admin to install in your own folders. You choose the folder
(`%LOCALAPPDATA%\Programs\StormAmp Player` to start with): any folder your Windows user can write to,
because the app replaces its own file when it updates. For one it can't write to, such as Program Files,
Windows asks for admin once, and your Windows user is allowed to change that one folder, so updates don't ask again. The Start menu shortcut, a desktop shortcut and Start with Windows are
each your choice too, and it adds an Installed Apps entry. If the PC hasn't Microsoft's .NET 8 Desktop Runtime or WebView2, it downloads them from
Microsoft; Windows asks for permission to install .NET. Uninstalling keeps your settings and
downloaded songs.

## Where things are

- `%LOCALAPPDATA%\StormAmp Player`: settings.json (server, folders, window), pc-music.json (the tags
  read from your music folders), pc-playlists.json (PC Playlists), downloads.json (the songs it downloaded, and where), notify.json (notification switches, what's been told), crash.log (anything that went wrong the app didn't expect: it says so when it happens. A fault about a file names it, so the path of a download or of a song on this PC can be in there; it stays on this PC, nothing sends it), update (a downloaded update), art (covers), WebView2 (sign-in,
  the page's own storage).
- The page asks the app through `window.StormAmpPC` (Bridge.cs): the same calls as the Android app's
  `window.StormAmpApp` where they do the same thing. Downloaded files and songs on this PC are served
  to the page at `/__pc/dl/<ratingKey>` and `/__pc/l/<id>`, answered by the app from the files
  (MainForm.OnResource): those requests never reach the server.

## Testing a copy

`STORMAMP_PLAYER_DATA=<folder>` runs it with its own settings and data (a separate single-instance
lock too; it also writes each notification to toasts.log there, and what the home address did to
trace.log; `STORMAMP_PLAYER_MUTED=1` mutes it), and `STORMAMP_PLAYER_DEBUG_PORT=<port>` opens WebView2's DevTools protocol on that port.

**Full screen** (FullScreen.cs) has checks of its own in `fullscreen-selftest/`: `cd fullscreen-selftest && dotnet run`
opens a real window and a real WebView2 on a Windows desktop of its own that's never shown, and tries them on every
monitor the PC has, with its scaling. That desktop has no taskbar, so whether the taskbar's covered needs a look in
the app itself. `dotnet run -- run <StormAmpPlayer.exe>` starts a test copy of the app on such a desktop, to be driven
over its debug port with nothing on the screen.

**Show On Discord** has checks of its own in `discord-selftest/`, against a fake Discord rather than
the real one: a named pipe that speaks the same frames, so nothing reaches anyone's Discord account.
`cd discord-selftest && dotnet run` covers the handshake, the activity it builds (type 2, the song,
the cover, the progress bar), not re-sending the same thing as the clock ticks on, pausing, stopping,
a wrong Application ID, Discord quitting and coming back, and turning it on and off while it runs.
`DTEST_ART=1` adds a real cover lookup (the only checks that use the network). The server's side of
the covers — the signed address, and what it will and won't serve — is `python tests\\check_nowart.py`.

To drive the whole thing — page, bridge and all — against the fake instead of real Discord, run
`discord-selftest/bin/Debug/net8.0-windows/discord-selftest.exe serve stormamp-e2e-ipc-0 <log file>`,
then start the app with `STORMAMP_DISCORD_PIPE=stormamp-e2e-ipc-` (that variable puts the fake's pipes
where Discord's would be, and is the only reason it exists), and use `drive.mjs <debug port> '<JSON
list of expressions>'` to call `window.StormAmpPC.discordNowPlaying(...)` in the page. Each activity
the fake is sent is appended to the log file. Needs Node 22 or newer (it uses the built-in WebSocket).

## No warranty

StormAmp Player for Windows is provided **as is, with no warranty of any kind**, and you use it **at your own
risk**, as with all of StormAmp (see [No warranty](../README.md#no-warranty) in the main README). The StormAmp
authors aren't liable for any loss or damage from using it. The full terms are sections 15 and 16 of the
[AGPL-3.0](../LICENSE).
