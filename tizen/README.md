# StormAmp for Samsung TVs

A Samsung TV app (Tizen) for StormAmp, sideloaded from this PC. The app itself is tiny
(`index.html`, `launcher.js` and `setup.js` here): it connects to the StormAmp server and opens its TV page,
`static/tv.html`. So the player updates when the server does, with no reinstall.

## What it does

A player made for the TV remote: the arrows move, **OK** chooses, and **Back** goes back
(from Home it closes the app). The remote's ▶❚❚, ⏭ ⏮ and ⏩ ⏪ keys work on every screen.

- **Home:** your **★ Favourite** (it plays shuffled from a random track, with repeat all),
  what's playing, your **pinned** playlists, then all playlists (A–Z, then smart ones).
- **Library:** artists A–Z, then an artist's albums, then an album's tracks.
- **Search:** your Plex library's artists, albums and songs, as you type (OK on the box
  opens the TV's keyboard; ↓ or the keyboard's Done reaches the results). OK on a song plays
  it, then the rest of the songs found.
- **A playlist or album:** Play, Shuffle, ☆ Favourite (playlists), and its tracks. OK on a
  track plays from there. Long playlists show 200 tracks at a time ("Show more").
- **Now Playing:** big cover, progress, shuffle, previous, play/pause, next, repeat, and the
  **visualisers** and **music videos** (`static/tvviz.js`, `static/tvmv.js`: see the main README's
  Samsung TVs part).
- **Tidal songs** sent to the TV (Play on…) are skipped: it plays the Plex library only.
- **Plex:** shows under Now Playing as "StormAmp on Samsung TV" and counts plays, like
  Plexamp does. Tracks the TV can't play are played as MP3 (Plex converts them).
- **Signing in:** set up from a phone (below), the TV is signed in as whoever typed its code.
  **Add someone** shows a 4-letter code; enter it at **plex.tv/link** on your phone.
  Each person signs in with their own Plex account, as on the other StormAmp apps.
- **Who's listening?** Several people can be signed in on one TV, as with Plex's profiles.
  With more than one, StormAmp asks who's listening when it opens. **Add someone** signs
  another person in (a new code). Under **When StormAmp opens on this TV**, choose
  **Ask who's listening** or **Open as** someone, to skip the question. The button with
  your name by the clock switches people at any time. Each person gets their own playlists,
  pins, favourite, plays and queue. **Remove someone…** signs a person out of this TV only.
  (Each person's sign-in lasts 30 days from when they last used it on that TV.)
- **Play on…** Your phone or a browser can control the TV (play, pause, skip, seek, volume)
  and send it things to play, as with Spotify Connect, while StormAmp's open on the TV and
  you're the one listening. It shows as "Samsung TV" with the TV's model in brackets until
  renamed (✎ in the phone's **Play on…** list).
- The queue is remembered when the app closes.

Built for both TVs: Tizen 6.5 and Tizen 5.0. Tizen 5.0's browser is about Chrome 63, so `tv.js` avoids newer
JavaScript.

**Which TVs:** the TV apps were designed and tested on two Samsung TVs, a **Q60B** (Tizen 6.5) and an
**RU7100** (Tizen 5.0), and on one Android TV box. Other TVs may work as they are, or may need changes.
The TV apps are offered as they are, **with no warranty, and you use them at your own risk**. If yours needs
changes, an AI coding tool can help you adapt the TV app to suit your own TV: point it at `tizen/` and
`static/tv.html` / `static/tv.js`.

Opening, it shows StormAmp's splash screen (the logo on a warm glow, a gold line running
under it) while it connects; the TV page (`static/tv.html`, `#boot`) carries on with the same
splash until its first screen is ready. Both are in the accent colour of whoever last listened on
the TV (TV app 1.0.7, 27 Dec 2026): the app can't read the TV page's, another site's, so it makes a
random id of its own (`lid`), hands it to the page (`#tvlid=`), which tells the server who's
listening under it (`POST /api/tvlook/set`), and asks the server for that person's colour by it
(`GET /api/tvlook?id=`, open: only the colour goes out), keeping it for its next start. The logo is
`logo.png` as two stencils, `logo-ink.png` and `logo-accent.png` (`tools/make_icons.py`), which the
Android TV app copies in too. The splash's styles are a file of their own
(`launcher.css`): Samsung TV apps ignore styles written into the page, as they do scripts,
which had left the icon full size in the top left.

The first time, the TV is **set up from a phone**, so nothing has to be typed with the remote
(27 November 2026). It looks for StormAmp on the home network: it asks every address on the TV's
own network (its /24, from Samsung's `webapis.network.getIp()`, which needs the `network.public`
privilege) for the server's `/api/find` on port 8765, a couple of dozen at a time. Then it shows a
code (like `ABC-DEF-GHJ`) and a QR code, and tells each StormAmp that answered that a TV's waiting.

- On a phone signed in to StormAmp, a box comes up by itself (**A TV Is Waiting**): type the code
  in it and press **Set Up**. Or it's in **Settings › Devices › Set Up a TV**, or, on an Android
  phone with the StormAmp app, scan the QR code (it opens the app with the code filled in:
  `stormamp://link/tvsetup/...`, which needs the app from 27 November 2026 or later).
- The TV then opens StormAmp signed in as whoever typed the code, and remembers the server.

Why a code and not just the first server that answers (it used to be): anything on the network
can answer `/api/find` as StormAmp. No part of the code is ever sent (30 November 2026; before,
its first three characters named the TV, and something on the network that answered first could
pass messages between the TV and the real server and keep the sign-in). The TV and the server each
make a key from the whole code (`setup.js` has its own SHA-256, HMAC and PBKDF2, as the Tizen 5.0 TV's
page may not have the browser's). The TV waits at each server it found under a name made from that
key and that server's own address, so what one server hears is no use at another. The server the
phone gave the code to proves it has it, tied to its own address and given only to the TV's
address; the TV checks that against the address it is really talking to, shows it has the code
too, and gets a one-time ticket sealed with the key, which `tv.html` swaps for a sign-in. Something
else on the network that answers as StormAmp never has the key, can't make the proof, can't open
the ticket, and is ignored; an answer that came by a redirect is ignored too. A mistyped code
matches no waiting TV, and the phone says so. A TV app from before this can't be set up from a
phone by a newer server (it says so, and asks for the address): install the new TV app. What it
doesn't stop: someone who can read or redirect the home network's traffic itself, as it's plain
http there; and a device can still get in the way of set-up (never into it) by filling the
waiting places, when the TV falls back to typing the address.
(`app.py`'s `TV_CODE_CHARS` and the `/api/tvsetup/` routes; `tests/check_tv_setup.py`,
`tests/check_tv_relay.py`.)

**Type the Address Instead** on that screen, or nothing found on the network (another port, another
network), or the server can't be reached later, asks for the address, as before; **Find on
Network** there looks again. A typed address is trusted as typed. The
servers it has used are there to choose from (the last 6, the last used first); **Forget One…** takes
one off the list.

**Changing server** (TV app 1.0.6, 23 Dec 2026): choose your name at the top right, then **Change Server…**
under Who's Listening. The sign-in screen has it too. It opens that same list, with the server in use ticked; Back
returns to it. Only addresses are kept, so each server has its own sign-ins. On an Android TV it needs the
app version that came with this. (The server's page can't pass anything to the app's own page, so
`launcher.js` leaves two steps behind it, `#change` and `#app`: Back from Home lands on `#app`, which closes the app,
and Change Server on `#change`. The page shows the button only when the app says it can, `#tvapp=2`.)

## Installing from the StormAmp app on your computer (Settings › Devices › Samsung TV App)

In the StormAmp app for Windows or Linux (27 December 2026, `tvsign/`, used by both apps) the same page is run by
that app, on that computer: your certificates and their passwords stay there (Windows: DPAPI; Linux: a file only
your account can read) and never reach the server. It signs and installs on the TVs on that computer's network, set to
trust that computer in Developer Mode. The server only hands it the TV app's files (`GET /api/tvapp/launcher`).

Anyone the owner allows (**Settings › People › Samsung TV App**, the "tvapp" grant; the owner always) can use it for
their own TVs, with their own certificates. **Update the TVs by Themselves** works while the app is open.

An API key with **Updates the Samsung TV App Only** (made by anyone with that grant) asks the server for an update,
and the server passes it to that person's app while it's open (`tvrelay.py`: the app asks `GET
/api/tvapp/relay/next`, held open, and says how things stand and how each job went with `POST
/api/tvapp/relay/state`; nothing secret in either). `GET /api/samsungtv` with the key shows whether the app is open,
what it last said, and the jobs asked for and how they went. With the app closed an update is refused, said plainly.

## Installing from the StormAmp server (the owner's, in a browser)

The server signs and installs the app for you, from any StormAmp page (the owner's; 27 December 2026,
`samsungtv.py`, `app.js` `samsungTvDialog`, `tests/check_samsungtv.py`):

1. **Samsung's tools:** it uses Tizen Studio's command line tools where it finds them (a folder you give, its own
   copy, or a `tizen-studio` folder in a home folder or at the top of a drive). **Get Tizen CLI** fetches Samsung's
   installer (Windows, or 64-bit Intel/AMD Linux; about 280 MB), checks it against the size and SHA-256 StormAmp
   expects, and installs it into StormAmp's data folder (`tizen-studio`), with no administrator needed.
2. **Signing:** choose the folder with your `author.p12` and `distributor.p12` (found for you when they're in a
   `SamsungCertificate` folder, where Samsung's Certificate Manager puts them, in a folder a Tizen Studio profile
   names, or under a `Signing Keys` folder at the top of a drive), and type their two passwords once. The
   certificates stay where they are. StormAmp keeps only the passwords, encrypted for this server (Windows: DPAPI;
   Linux: its own key file), and checks them as you save. When it signs, Samsung's packager gets them as Tizen's own
   encrypted password files in a temporary folder (Windows) or typed into its password prompt through a
   pseudo-terminal (Linux), never on a command line. Tizen's `default.profiles.path` is pointed at a temporary profile
   meanwhile and put back exactly as it was.
3. **TVs:** set each TV's Developer Mode Host PC IP to the server's address (step 4 below), add it by its address or
   **Look on the Network** (Samsung TVs answer on port 8001), and **Check** it. **Update** (one) or **Update All TVs**
   signs the right build for each (Tizen 6 and later: the square icon; Tizen 5.x: the wide one, by what
   `sdb capability` says), each kind once, and installs it.
4. **Update the TVs by Themselves:** when a server update brings a newer TV app, it's installed on the TVs that answer,
   looked at every half hour, but never while a TV player is playing (that would close StormAmp on that TV).

Until the app's way has replaced it, the owner's key goes to the server's own signing when the owner's app is closed.
An API key made by the owner with **Updates the Samsung TV App Only** reaches just this page's state, Check and Update
(`GET /api/samsungtv`, `POST /api/samsungtv/check`, `POST /api/samsungtv/update` with `{"tvs": [ids]}` or `{}` for all),
so Home Assistant or a script can start an update. Nothing else: not the certificates, passwords or TV list.

## Installing by hand (from a Windows PC with Tizen Studio)

The TVs' Developer Mode trusts one PC on the network (e.g. 192.168.1.10), which needs Samsung's
Tizen Studio command line tools and a Samsung signing profile (its distributor certificate must
cover the TVs). Signing and installing are done there by `sign-tv.ps1` in this folder, which makes
both TVs' builds straight from this folder, so there's nothing to copy.

**Once, to set up the PC:**

1. Install the Tizen Studio CLI (`web-cli_Tizen_Studio_<version>_windows-64.exe` from
   download.tizen.org; it brings its own Java), e.g. `<installer> --accept-license C:\tizen-studio`.
   It asks for administrator rights. Its data folder (`tizen-studio-data`) goes beside it.
2. Add the signing profile, pointing at your `author.p12` and `distributor.p12`, with no saved
   passwords (`sign-tv.ps1` asks for them each time anyway). Either make it in Tizen Studio's
   Certificate Manager, or write `tizen-studio-data\profile\profiles.xml` yourself:

       <profiles active="MyProfile" version="3.1">
       <profile name="MyProfile">
       <profileitem ca="" distributor="0" key="D:\Certificates\author.p12" password="" rootca=""/>
       <profileitem ca="" distributor="1" key="D:\Certificates\distributor.p12" password="" rootca=""/>
       <profileitem ca="" distributor="2" key="" password="" rootca=""/>
       </profile>
       </profiles>

3. Put your own values in `sign-tv.json` here (git leaves it out):

       { "tizenStudio": "C:\\tizen-studio", "profile": "MyProfile",
         "q60b": "192.168.1.40", "ru7100": "192.168.1.41" }

4. On each TV, point Developer Mode at this PC: open **Apps**, press **1 2 3 4 5** on the remote,
   turn **Developer mode** On, enter the PC's address as **Host PC IP**, choose OK, then restart
   the TV (hold the remote's power button until it turns off and on again). The PC's address must
   not change: give it a fixed address, or a DHCP reservation in the router.

**Each time the app changes:**

1. In PowerShell, in this folder: `.\sign-tv.ps1`. It signs the Tizen 6.5 TV's build (the square
   `icon.png`) into `build\q60b\`, then the Tizen 5.0 TV's (`icon-ru7100.png` as its icon, as that
   TV's app bar tiles are 512 x 423) into `build\ru7100\`. Samsung's packager asks for the
   certificate passwords for each (type them; they aren't shown). It signs with a temporary copy of
   the profile with the passwords blanked, and puts Tizen's `default.profiles.path` back as it was,
   even if it stops part way. `-Only q60b` or `-Only ru7100` makes just one.
2. Install, with the TV switched on: `.\sign-tv.ps1 -Install` signs and then installs both. Or
   install a build that's already signed by hand:

       $sdb = "C:\tizen-studio\tools\sdb.exe"; $tizen = "C:\tizen-studio\tools\ide\bin\tizen.bat"
       & $sdb connect 192.168.1.40:26101
       & $tizen install -n StormAmp.wgt -s 192.168.1.40:26101 -- "$PWD\build\q60b"

   It says "install completed"; `& $sdb -s 192.168.1.40:26101 shell 0 applist` lists
   'StormAmp' 'StrmAmpTV1.StormAmp'. On the Tizen 5.0 TV, "download failed[116]" means its storage
   is full (as with CleanFrame), not a certificate problem. `sdb connect` failing, or the install
   refused, usually means the TV's Host PC IP isn't this PC (step 4 above).

   A TV's address can change from month to month. To find
   a TV, ask each address for Samsung's device info on port 8001
   (`curl.exe -s http://<ip>:8001/api/v2/` gives its modelName).

On Linux or macOS the same steps work with Tizen Studio there: `tizen package -t wgt -s <profile>
-o <out> -- <folder with the app's files>` signs, then `sdb connect` and `tizen install` as above.

Samsung TV apps block scripts written into the page itself (only script files run), so the
launcher's script is `launcher.js`. With one inline, the app stops at its icon and
"Connecting…".

## CleanFrame

`cleanframe/` gives StormAmp a mark in CleanFrame like its others (Plex, Spotify...): the
logo's speaker in white, the S and bolt cut out of the circle, `stormamp.svg` (drawn by
`tools/make_icons.py`). Running the script again on a CleanFrame that has the old plain S
swaps in the speaker, its measurements and its source note. Copy the folder to the machine CleanFrame is built on and run
`python3 add-stormamp-icon.py ~/Projects/CleanFrame` there: it adds the icon, its
measurements and its source note, and maps the app (`StrmAmpTV1.StormAmp`) to it, checking
each spot first. Then package, sign and install CleanFrame as usual (both TVs' builds).

Only the app (this folder) needs installing again, and only if it changes; changes to the
player (`static/tv.*`) reach the TVs when StormAmp restarts.

Samsung's developer-mode installs keep working after the TV restarts. If one ever stops
opening, install it again (step 3).
