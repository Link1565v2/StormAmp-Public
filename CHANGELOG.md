# What's New in StormAmp

The newest first. Each day says what changed, in everyday words; how each part works is in
the [StormAmp guide](README.md). "Needs a server restart" means it works once the server has
been restarted (the tray icon's menu › Restart server); page changes show once the app or
page is reloaded. StormAmp's history before 13 November 2026 isn't recorded here.

## 31 December 2026

- **Install in Program Files (Windows):** the installers for StormAmp Server and StormAmp Player used to refuse a folder that needs admin, such as Program Files. Now Windows asks for permission once and it installs there. Your Windows user is allowed to change that one folder, so updates don't ask again. Comes with the next version of each installer.
- **Fold away Plex's results:** wherever your own music is listed with Tidal's or YouTube Music's, it now has an **On Plex** heading you can tap to fold it away, just like theirs. That's the library's search, the search window beside other pages, **Browse Library** in Add tracks, artist pages and a party's search. It starts open, still says how many results there are when it's folded, and stays how you left it: one choice for searches and one for artist pages. Reload the app to see it. Remembering it across all your devices needs a server restart; until then each device remembers its own.
- **Every song's music video shows on servers that can't see the videos folder:** on a Linux server with no folders set up, or with Plex on another computer, the TV icon and **Only Songs With Videos** left out artists until you'd opened their page or played them. StormAmp now asks Plex about every artist instead. The same goes for videos kept alongside the music. After a restart it can take a minute or so to find them all. Needs a server restart.
- **Music videos work again:** since the evening of 30 December, downloading a music video from Tidal gave an error and nothing was downloaded, the Music Videos window couldn't look for or move videos or write their .nfo files, and Plex wasn't asked to take in videos you'd added by hand. The server's log said "'Mover' object is not callable". Move StormAmp, added that day, had taken a name the music videos were using. Videos already downloading were still moved, and YouTube Music's weren't affected. If a Tidal video failed in that time, download it again. Needs a server restart.

## 30 December 2026

- **Installers say which StormAmp they mean:** the server's Setup now says **StormAmp Server** is still open and asks to close it, and the Windows app's installer says **StormAmp Player** all the way through. The file you download for the app is now called StormAmpPlayerSetup.exe.
- **Windows app 1.0.41:** Rip CD's **Find** and **Find All**, which name a track from its sound (see 29 December), now work in the Windows app. Before, it said the app needed updating. **Samsung TV App** (Settings › Devices) now signs and installs from the Windows app with your own certificates, as it was meant to since 1.0.33: the app never passed it on to the page. Certificates you saved on the server aren't copied over: choose their folder once in the app. Comes as an update to the app.
- **Linux app 1.0.8:** the window asking for your server's address fits its words (no scrollbar) and its Connect button is StormAmp's amber, and Rip CD says when it isn't allowed to read the CD drive, and which group to join, rather than "No disc in the drive". Tried on Linux Mint and Manjaro. Comes as an update to the app.
- **Move StormAmp:** StormAmp can now move to another folder or to a new computer, in Settings › Server › **Move StormAmp**. On the same computer it copies its data to the new folder while you keep listening, restarts to finish, and goes back by itself if anything goes wrong. For a new computer it makes one file, locked with a passphrase you choose, holding your settings, people, sign-ins, playlist links and backups. Open that file on the new StormAmp's first page with **Bring StormAmp From Another Computer**. It works between Windows and Linux too. The old StormAmp goes to sleep so the two don't both sync your playlists, and **Use This One Again** wakes it. On the new computer you get a list of any folders and sign-ins that need putting right, with a button beside each. On Windows the installer can do both: it finds where StormAmp and its data are now, and if you choose another folder for either, it asks and moves it. Your music is never moved. Needs a server restart.
- **Small icons at the top of pages (phones):** the buttons under a name are small square icons again, on every page, in one or two rows instead of four or five, so more of the list shows. Play and Shuffle keep their words, and so does anything that shows a number or a choice, such as **Download Missing (12)**. Not sure what an icon does? Hold your finger on it and its name comes up, without doing anything. Favourite, Follow and Pin To Top fill in with your accent colour when they're on. Computers keep the buttons with words. Reload the app to see it.
- **Keep the top of a page on screen, or let it scroll away (phones):** every page with a list now has a small button to the right of its search bar, like Freeze Panes in Excel. Off, the picture and buttons scroll away and only the search bar and that button stay; tap it and the whole top stays put while the list scrolls under it. It's one choice for every page and your phone remembers it. Before, playlists always kept their top and artist pages never did. Pages that had no search box, such as albums, books and mixes, have **Find on this page** there. With the phone on its side the top always scrolls away, as there isn't room for both. Reload the app to see it.
- **The same layout on the rest of the pages:** books and series, Following, Made for You, Recently Downloaded, On This Phone, a playlist's sync page in Services and the playlist editor now have the same top as artists, albums and playlists: the picture beside the name, then the buttons in even rows. In the editor, the small icons are now buttons with words: **Edit Mode**, **Pin To Top**, **Poster & Blurb**, **Export**, **Delete Playlist…** and **Open In Plex Web ↗**.
- **⋮ menus in one order:** a song's, album's or artist's ⋮ menu now lists things in the same order with the same names in your library, on Tidal and on YouTube Music. Nothing has been taken out; a few names changed to match, such as **Go to Album** and **Open On Tidal ↗**.
- **Playlist pages match too:** a playlist's page, yours or one from Tidal, YouTube Music or Spotify, now has the same layout as the artist and album pages: the picture beside the name, then Play, Shuffle and the rest, then the other buttons in even rows. The small icons beside the name are now buttons that say what they do: **Add Songs**, **Edit Mode**, **Favourite**, **Pin To Top** and **Share…**, with Favourite and Pinned To Top in your accent colour when they're on. **⇱ Plex** is now **Open In Plex Web ↗**, and **⇱ Tidal** is **Open On Tidal ↗** (YouTube Music and Spotify likewise). Made for You's mixes, your year in music and the On This Phone pages have the same layout. Reload the app to see it.
- **A spare Google account for YouTube Music downloads:** when YouTube refuses to answer without a sign-in (its "not a bot" check, or an age-restricted song), StormAmp can now use a spare account's. Add one in Settings › YouTube Music Downloads › **Spare Google Account**, or on the **YouTube Music** page under Services; both have the steps. It's only used when YouTube refuses, and it's kept encrypted. Don't use your main account, as an account used this way can be banned: the one your playlists sync with isn't accepted. YouTube can still refuse, even with it. Reload the app to see it.
- **YouTube Music downloads say plainly why they failed:** when YouTube refuses a song or music video, you now get the reason and what to do in everyday words, instead of yt-dlp's own message about cookies. That covers YouTube's "not a bot" check (it's refusing the server's internet connection for now, so leave it a few hours and try again), asking too often, members-only and private videos, and ones not offered in your country. This doesn't lift the refusal itself, which is YouTube's.
- **Album pages match too:** an album's page in your library, on Tidal and on YouTube Music now has the same layout as the new artist pages: the cover beside the title, then Play, then the other buttons in even rows, in the same order on all three. On Tidal's and YouTube Music's, **✓ Open In Library** is now **Open In Plex**, and Tidal's has gained **Open On Tidal ↗**, as YouTube Music's already had. On your library's, **⇱ Plex** is now **Open In Plex Web ↗**. Reload the app to see it.
- **Tidier artist pages:** an artist's picture now sits beside their name, with the buttons below it in even rows, all the same size, instead of squeezed in beside the picture. The page in your library, Tidal's and YouTube Music's all look alike, with the buttons in the same order. On an artist's page in your library, **⇱ Plex** is now called **Open In Plex Web ↗**, as it opens Plex's own site; **Open In Plex** on a Tidal or YouTube Music page opens the artist in your library here. Reload the app to see it.
- **Only Songs With Videos:** a new tick box above the library and on every playlist shows only the songs that have a music video. It works on artists, albums, search results, an artist's Top Tracks, Made for You and Recently Downloaded, and stays ticked as you move between them until you untick it or reopen the app. While it's ticked, **Play**, **Shuffle**, **Add to Queue** and **Add to Playlist** use only those songs, and pressing play turns their videos on in Now Playing. Downloading an album or playlist still downloads all of it. The box shows once StormAmp knows of a song with a video. Needs a server restart.
- **Open In Plex button on Tidal and YouTube Music artist pages:** when the artist is in your Plex library, their Tidal or YouTube Music page now has an **Open In Plex** button, first in the row with Follow and Download All Videos…, that opens their page in your library. It used to be a small "✓ Open In Library" link that was easy to miss. Reload the app to see it.
- **Download All Videos on Tidal and YouTube Music artist pages:** an artist's page from Tidal or YouTube Music now has the same **Download All Videos…** button as their page in your library, so you can see every music video of theirs, tick what you want and download it without going to the Plex page first. If they're in your library it's the very same list; if not, it's Tidal's and YouTube Music's videos of that artist. To jump to their Plex page, use **✓ Open In Library** on the same page: it's there whenever your library has them. Needs a server restart.

## 29 December 2026

- **See which music videos have no .nfo file:** Services › Tidarr › Music Videos… now lists them by name under the .nfo files count (artist, title and the file), with the ones whose .nfo has no album in a list of their own. Each has its own **Write** button, so you can write just that one; **Write Them** still does them all.
- **Rip CD's Find no longer stops with Shazam errors after a couple of tracks, and knows sped-up songs:** Shazam answers about 3 asks a minute, and StormAmp asked faster than that. It keeps to that now, counts down to the next turn and carries on by itself, so **Find All** on a 19-track disc takes about 6 to 13 minutes. Songs played faster or slower than the record, as on many mixtapes, were thrown away as doubtful: now they're named when two parts of the track agree, and otherwise offered for you to check. Identify Song says how many seconds to wait too. Needs a server restart.
- **Rip CD's Find works out what a track is by itself:** press **Find** beside a track and it's analysed straight away: 12 seconds are read from the disc and named by their sound, with nothing to type. The separate Listen button is gone, and **Listen To All** is now **Find All**. The search by title or artist is still there under the track, for when its sound can't be named. A name you've typed is never replaced: what was found is offered under it. An older app says it needs updating, with **Update App** there.
- **Your Year Is Ready shows up once, in December only:** the box telling you your year in music is ready now comes once a year per person, not on every new phone, browser or sign-in: once it's been shown on any of your devices, it's done for the year, whether you press Take a Look or Later. It only appears in December, by the server's date, so it won't turn up in January or February. Your year is still in Library › Made for You whenever you want it. Needs a server restart.

## 28 December 2026

- **CleanFrame's StormAmp mark is the speaker:** in place of the plain S, the logo's speaker in white with the S and bolt cut out, like CleanFrame's other marks. Copy `tizen/cleanframe/` to the machine CleanFrame is built on, run `add-stormamp-icon.py` there again (it swaps the old S out), then package and install CleanFrame as usual.
- **Rip CD can name tracks by their sound:** **Listen** beside a track reads 12 seconds of it from the disc and has Shazam name it, as Identify Song does; only a fingerprint of the sound goes to Shazam. **Listen To All** does every track with no name yet, one after another, about 10 to 30 seconds each so Shazam isn't asked too often, and can be stopped. A name you've typed is never replaced: what was heard is offered under it. Songs mixed into each other, sped up or slowed down often can't be named. Needs the Windows app 1.0.39 or the Linux app 1.0.7, and a server restart.
- **Rip CD, mixtapes and compilations:** each track now has a **Find** button, which looks for that one track on MusicBrainz by its title, its artist or both. Matches are listed closest first, with their lengths beside your track's and an album each is on; choose one to use its title and artist. Misspellings are fine. It goes by names, so it can't tell what a track is from its sound. Needs a server restart.
- **The Android app's icon fits your phone:** the radio now sits on its own dark background, so the launcher cuts it to whatever shape your phone uses (circle, squircle, rounded square) instead of shrinking it onto a white plate, and with themed icons turned on (Android 13 and later) it takes your colours like other apps. The watch's icon fills its round face the same way. Needs the Android app 1.261229.1314 (and the watch app of the same number).
- **Rip CD remembers your discs:** put in a CD you've ripped before and it says **Ripped Already**, with where the files are and when, as long as they're still there; closing StormAmp doesn't make it forget. It goes by the disc itself, so it works for discs MusicBrainz doesn't know and whatever you called the album. The names you used come back by themselves, with no waiting for a lookup, and if only some tracks were ripped, just the missing ones are ticked. Library rips are remembered by the server, so any of your computers knows them; rips to a folder are remembered by the computer that made them. Counts discs ripped from now on. Needs a server restart, and for rips to a folder the Windows app 1.0.38 or the Linux app 1.0.6.
- **Rip CD, a disc you've ripped before:** if its tracks are already where you're saving them, you're asked first: **Replace Files**, or **Save In Another Folder**, which puts the new rip beside the old one in a folder ending -1 (then -2, and so on). An old file only goes once its new one is finished. In the library, replacing is for the owner only. Needs the Windows app 1.0.37 or the Linux app 1.0.5, and a server restart.
- **Rip CD, better with damaged discs:** a new **Reading** choice, **Thorough**, tries each bad spot up to 40 times with the drive slowed down (if it listens), and a scratch no longer costs the good sound either side of it, in Careful too. **Skip This Track** leaves a stuck track and carries on with the rest. After a rip, **Rip Bad Tracks Again** goes back over only the tracks with possible errors or skipped, and swaps a file only when the new read is better. Each doubtful track now says the times to listen at, and **Past Rips** keeps how your last 30 rips went, with **Copy Report**. Needs the Windows app 1.0.37 or the Linux app 1.0.5, and a server restart for tracks ripped to the library.
- **Rip CD: skip the lookup, or search for close matches:** **Skip Lookup** goes straight to ripping when you know a disc isn't on MusicBrainz, and unticking **Look Discs Up Automatically** never waits for it at all. It now says plainly how the lookup went: Found 3 Releases, Not Found, Lookup Skipped or Couldn't Look It Up, with **Search Again** beside it. **Find Close Matches** lists releases like the artist or album you type, closest first, with each one's tracks, year, country, label and format, as MusicBrainz Picard does; misspellings are fine. Choose one to use its names. Needs a server restart.
- **Rip CD finds your disc on MusicBrainz:** looking a disc up by its ID never worked, because StormAmp asked for details MusicBrainz won't give that way; it does now. When MusicBrainz is slow or busy ("The handshake operation timed out"), StormAmp keeps trying for over a minute, says so in plain words and offers **Search Again**; **Skip Lookup** skips the wait. Needs a server restart.
- **Rip CD, more ways to rip:** a disc nobody knows can be ripped with nothing typed: it's saved as Unknown Artist, Unknown Album with the date and time, so two of them never share a folder. **Choose Picture** puts your own cover in the files and the album's folder. Every CD drive is listed with its make and what's in it. Your own cover, and the make of an empty drive, need the Windows app 1.0.36 or the Linux app 1.0.4 (each offers the update itself) as well as a server restart.
- **An accent colour per app, if you like:** your accent colour is still one colour for all your apps, but **Settings › Look › Accent colour** now has **Use It On**: **Same On All Apps** (as before), **Only This App**, or only the Android app, iPhone and iPad, the Windows app, the Linux app, web browsers or TVs. Apps given their own colour are listed under **Apps With Their Own Colour**, each with **Match All Apps** to go back to the one for all. A colour changed on one device now shows on your others when you come back to them, and on the TV within five minutes. Your colour stays as it is until you change it. Needs a server restart.
- **Linux app 1.0.3 starts for everyone:** the .deb and Arch packages of 1.0.1 and 1.0.2 installed the app's folder so that only the administrator could open it, so StormAmp wouldn't start from the apps menu (and couldn't update itself). 1.0.3 puts that right, including on a computer that already has the older one. If you installed 1.0.1 or 1.0.2 that way, install 1.0.3 by hand from **Settings › Devices › Linux App**. The AppImage wasn't affected.
- **Play/pause on the TV in full screen:** in the full-screen visualiser and music videos on the Samsung and Android TV apps, **OK** (the remote's centre button) now brings up a player bar with **Play/Pause** chosen, plus Previous, Back 10 s, Forward 10 s, Next and how far through the song is, so remotes with no play/pause button can pause without leaving full screen. ◀ ▶ move along it, OK presses, and it goes after a few seconds; Back puts it away, and Back again leaves full screen. (OK used to show the song on the visualiser and pause a video straight away.) The TV picks it up the next time StormAmp opens on it.
- **Clearer small icons:** in the tray, the taskbar and a window's title bar, StormAmp's icon is now just its speaker, the dark circle with the S, on white (amber for the server's tray icon). In the Windows app 1.0.35 and the Linux app 1.0.2, which offer the update themselves.

## 27 December 2026

- **Get the Linux App, with a choice:** on a Linux computer's browser, **Get the Linux App** (offered once a month) and **Settings › Devices › Linux App** now show the AppImage, the .deb and the Arch package for x64 or arm64, with the one for your distro ticked where the browser says which (otherwise the AppImage, which runs anywhere), and how to install the one you pick (each command with a **Copy** button), again once it's downloading. Not offered on phones, TVs or inside the apps. Shows once the page is reloaded.
- **Android TV App page:** its button now says **Manage…** (like the Samsung TV App's), and the page has a step-by-step guide to turning on developer mode and debugging on Google TV, Android TV (NVIDIA Shield, Mi Box and other boxes) and Fire TV, and finding the TV's address. Shows once the app or page is reloaded.
- **TV home screen shows your playlists again:** since 26 December the TV app's home screen came up with no playlists (the new Select User screen's code took the home screen's place). Fixed; the TV picks it up the next time StormAmp opens on it.
- **Back to Settings:** **Samsung TV App**, **Android TV App**, **Get the Watch App** and **Get the Windows App** now have **‹ Settings** at the top, like the other pages opened from Settings, and pages that open again (People after Check Again, Information Providers after Forget, Set Up a TV after a wrong code, Install on Watch) keep it. Shows once the app or page is reloaded.
- **New apps with the new logo:** the Android app and watch app (1.261227.2355), the Windows app 1.0.34, the Linux app 1.0.1 and the tray icon on the server's computer have the radio logo (the server's on amber), and so does the Android TV banner. The Windows app 1.0.33 can also put StormAmp on your own Samsung TVs (Settings › Devices › Samsung TV App). The apps offer the update themselves. The Samsung TV app 1.0.8 has the new icon once it's installed on the TV.
- **StormAmp for Linux, first release (1.0.0):** your StormAmp in a window of its own on a Linux PC, as an AppImage, a .deb (Debian, Ubuntu, Mint) or an Arch package, for x64 and arm64. Open StormAmp in a browser on the Linux PC and go to **Settings › Devices › Linux App**.
- **StormAmp has its own logo:** the bolt S is now the speaker of a radio, with three tuning slots beside it (the tiniest icons are just the speaker, the dark circle and S on white, amber for the server), and the server's own icon (in the tray and its installer) is the same radio on an amber square, so it isn't mistaken for the player, so StormAmp looks like the music player of the Storm apps (as StormLight has its cinema screen). It's in the header, the sign-in and loading screens, the TV player and the pictures in the guide, and the bolt still takes your accent colour. The home-screen, launcher and Windows icons change with the next app updates. (A first try with two tallboy speakers, out for a few hours, was too busy at small sizes.) Shows once the app or page is reloaded.
- **Your own Samsung TVs, from the StormAmp app:** in the StormAmp app for Windows or Linux, **Settings › Devices › Samsung TV App** is done by the app on your computer, so your Samsung certificates and their passwords stay there and never reach the server. The server's owner can let other people use it for their own TVs (**Settings › People › Samsung TV App**), and anyone allowed can make an API key (**Updates the Samsung TV App Only**) that starts an update through their app while it's open. Needs a server restart and the new Windows or Linux app.
- **Samsung TVs from StormAmp:** the server's owner can now put StormAmp on their Samsung TVs and keep it up to date from any StormAmp page: **Settings › Devices › Samsung TV App › Manage…**. Point it at your Samsung certificates (it finds them if they're on the server) and type their passwords once: they're kept encrypted. Add your TVs (or **Look on the Network**), then **Update All TVs**. **Update the TVs by Themselves** installs each new TV app on the TVs that are on, never while one is playing. If the server hasn't got Samsung's Tizen tools, **Get Tizen CLI** fetches them. An API key can start an update too (**Updates the Samsung TV App Only**, the owner's). Needs a server restart.
- **Settings sorted better:** the tabs are no longer A to Z. Everyday ones come first (Playback, Streaming and Downloads, Look, New Releases, a new **Devices** tab with Play On, Set Up a TV and the apps for Windows, Linux, watches and Android TV, then Account and About), and the owner's come after a small **Server** divider: **Library** (Plex server, music libraries, folders, duplicates, deleted songs, genres), **Services** (Tidal, YouTube Music, Tidarr, self-hosted services, AI Helper, push notifications), **People** (people, playlist backups, year videos) and **Server** (dashboard, updates, restart). Report to Plex moved to Playback. Search finds everything as before.
- **Music videos alongside your music:** **Settings › Folders › Music Videos** now chooses where downloaded and Tidarr music videos go: **Separate Folder** (Plex's music videos folder, as before, and still the usual) or **Alongside The Music**, where each goes beside its song in your music library, named the way Plex links a video to its song, with its .nfo beside it. A video of a song you haven't got goes in the artist's folder. Videos already in place stay where they are. Needs a server restart.
- **StormAmp Server Setup 1.0.6 (Linux, out 30 December with StormAmp 1.0.3):** the Folders page asks where music videos go (Separate Folder, Alongside The Music, or Choose In StormAmp), and can add a folder Tidarr saves its videos in when that isn't the music folder, and a folder for yt-dlp's video downloads.
- **Install on Android TV from StormAmp:** the server's owner can put the Android app on an Android TV box from any StormAmp page, with no computer or typing commands: **Settings › Devices › Android TV App › Install…**. Turn on Network debugging on the box, pick it (or type its address), choose **Install**, and allow it on the TV. If the server hasn't got Google's adb, **Get ADB** fetches it. Needs a server restart.
- **AI Helper keeps an eye on its model:** **Model** is now a list of what the service offers, and StormAmp checks once a day that yours is still there. When it's being retired, StormAmp tells you, or changes it for you if you pick **Switch For Me**. **Test Connection** now checks that the model can really see a picture. Needs a server restart.
- **AI Helper uses current models:** OpenAI and Google retired the ones it used, so ChatGPT is now asked with **gpt-6-luna** and Gemini with **gemini-3.5-flash-lite**. If you keep the usual model, a StormAmp update moves you on when a service retires it. Needs a server restart.
- **Windows app 1.0.32:** links a folder of your pictures for Thunderstorm (**Your Pictures › From My PC**) and shares them with your other devices straight over your home network. The app offers the update itself, or press **Check Now** in its Settings.
- **AI Helper in Services too:** the server's owner has an **AI Helper** tab in Services, after StormLight, with the same settings as Settings › Server › AI Helper. Shows once the app or page is reloaded.
- **The Samsung TV app's first screen takes your accent colour too:** the TV app's own launch screen, shown for a second or so before StormAmp's, now uses the colour of whoever listened last on that TV, as the rest of the TV does. Needs a server restart and the new TV app (1.0.7) on the TV.
- **A StormAmp app for Linux (not out yet):** the Windows app's Linux twin is built: tray, media keys, downloads, Music on This Computer, notifications, YouTube Music uploads and Rip CD, as an AppImage, a .deb or an Arch package. Once it's published, a Linux computer's browser offers it, and **Settings › Account › Linux App** gets it. Needs a server restart.
- **The TV's starting screen takes your accent colour too:** the glow, the bar and the logo on the screen while StormAmp starts on the TV are in the colour of whoever listened last on that TV. Shows once the TV app is opened again.
- **The TV takes your accent colour too:** the TV player's buttons, the highlight that moves with the remote, progress bars and logo are now in the accent colour of whoever's listening, as on their phone and computer (the splash while it starts stays orange). Shows once the TV app is opened again.
- **YouTube Music artists have their own page:** searching the library lists YouTube Music's artists too. Tap one, or an artist's name on a YouTube Music song, for their popular songs, albums, singles and videos, with Preview, Download, Add to Playlist, Follow and Find On Tidal, as Tidal's artist pages have. Two artists with the same name each get their own page. Needs a server restart.
- **Search one artist:** every artist's page now has a **Search only…** box that looks through just that artist's music: in your library (with more of theirs from Tidal and YouTube Music under it), on Tidal, on YouTube Music and On This Phone. Clear it to have the page back. Needs a server restart.
- **Search one artist on the TV too:** an artist's page in the TV app has the same box, for the music in your library. Press ↑ to reach it and OK to type, then ↓ for what's found; Back shows all their music again. Shows once the app is reopened.
- **The logo takes your accent colour:** pick an accent colour in Settings › Look and the StormAmp logo's bolt and "Amp" change to it straight away, as StormLight's logo does: in the header, the sign-in page and the loading screen, and on the TV. Amber, or a grey close to the text colour, keeps them orange. The app icons on your home screen can't change, so they stay orange. Shows once the app or page is reloaded.

## 26 December 2026

- **Pictures in the guide:** the Guide page now shows the screenshots that were only on GitHub, and StormAmp Server Setup (Linux) has a step-by-step guide with pictures. Needs a server restart.
- **Your own pictures in Thunderstorm:** Thunderstorm's settings have **Your Pictures**. The server's owner can add pictures for everyone (under **Custom**): the server makes them smaller and leaves out details like where a photo was taken. Anyone can add pictures kept on just their own device (**On This Device**). With the Windows app, link a folder of pictures and your other devices get them straight from the PC over your home network (**From My PC**). A Custom picture gets a guess at where the lightning lands on its skyline; your own start with **Plain Bolts**, top to bottom. **Edit Strike Points** sets or moves the places on any of them. Linking a folder needs Windows app 1.0.32. Needs a server restart.
- **AI Helper:** Settings › Server › AI Helper links ChatGPT, Claude, Gemini or Ollama to your server, with your own key (kept encrypted, never shown again). For now it can place a Custom picture's strike points (**Ask AI**). Needs a server restart.
- **Neon Slice keeps to the beat, with more cubes:** a cube now comes in on every beat (Calm: every other beat; Busy: an extra one on the half beat when it's loud), and the cuts still land on the beat when a beat or two isn't heard. The arms move like a player's: they reach for each cube, wind up and swing through, and never quite keep still between cuts (with Reduce Motion on, they do). The floor is one tidy track in the blades' colours, and the lasers point up into the dark instead of across the floor. Shows once the app or page is reloaded.
- **StormLight can sign in more often from home:** up to 30 times in 15 minutes from your home network (10 from outside, as before), so a family switching who's watching doesn't get held up. Needs a server restart.
- **Plex Home users, managed ones too:** if your Plex account is in a Plex Home, signing in now shows **Select User** with everyone in it, as in the Plex app. Pick who's listening; anyone with a Home PIN is asked for it. Tick **Always use this account** to skip the question on that device next time. Once in, **Switch User** in Activity's Quick Settings (on a TV, **Switch User…** on Who's listening) changes to someone else in the Home straight away. Needs a server restart.
- **A new visualiser, Neon Slice:** a dark neon stage running away from you, with glowing cubes flying in on the beat. A warm light blade on the left and a cool one on the right cut each cube of their colour as it arrives, the halves tumble away with sparks, and the lights, lasers and the floor's glow follow the music. It learns the song's tempo, so the cuts land on the beat. Three stages: **Light Tunnel**, **Pillar Hall** and **Open Arena**, or Take Turns (a new one every four minutes and with the next-shape button); also in the visualiser menu. In its settings: the blades' colours (a theme's while one is on, or one of four pairs), how many cubes, their speed and how much the lights follow the music. The lights only swell softly, never a flash. Shows once the app or page is reloaded.
- **A new visualiser, Bouncing Logo:** the old DVD player screensaver. A logo drifts across a black screen, bounces off the edges and changes colour every time it touches one, and when it goes right into a corner its colour glides through the rainbow with soft rings and sparks. Pick the **DVD Video** logo (the usual), **DVD Audio**, **Blu-ray Disc**, **Compact Disc**, **Windows 95**, **98** or **XP** (the flag on its own or With Name), **Enron**, **Apple** or **StormAmp**, or Take Turns; the next-shape button goes on to the next logo. Louder music speeds it up a little. Shows once the app or page is reloaded.
- **StormAmp Server Setup (Linux) updates itself, with no terminal:** when there's a newer Setup, an **Update Setup** button appears: it downloads it, checks it, installs it and offers to restart Setup. Or choose **Install It For Me** at the bottom of its Server page and it keeps itself up to date, even when it's closed. StormAmp keeps running either way. In Setup 1.0.5; to get it from an earlier one, run the install command once more.
- **The Linux guides are up to date, and say what's been tested:** StormAmp is developed on Windows first, and on Linux it has been tested on Debian only, so please [report any problems](https://github.com/Link1565v2/StormAmp-Public/issues). They also say how to update a server put in by StormAmp Server Setup, and where to get the phone, watch and Windows apps for a Linux server, and how to run StormAmp beside a Plex installed on the same machine, how to use StormAmp on Windows with Plex on Linux or the other way round, where Dolby Atmos originals go in each setup, and what to know about Docker on Windows (the Windows installer is the better choice there).
- **A lionfish and a butterflyfish in Aquarium:** the lionfish drifts slowly with its striped fins spread, and the butterflyfish trails two streamers. Turquoise Reef starts with both, and they can turn up in the other reefs with Fish at Some or Lots. Shows once the app or page is reloaded.
- **Two more reefs for Aquarium:** Deep Blue Reef, with a rock arch the fish swim behind and show through, and Turquoise Reef, with a dark cave, a purple sea fan and bright clams. Each starts with its own fish. Pick one under Scene in Aquarium's settings or in the visualiser menu; Take Turns goes through all four scenes. Shows once the app or page is reloaded.
- **Aquarium has a second scene, Sunken City:** an art deco city on the sea floor, seen through a window. The life is far off: schools of little fish turning as one, an octopus drifting past, and a whale, a shark and others crossing in the murk behind the buildings. Pick it, or Take Turns (the next scene every three minutes), under Scene in Aquarium's settings, or in the visualiser menu. In the reef, the fish now mostly pass behind the coral, not in front of it. Shows once the app or page is reloaded.
- **A new visualiser, Aquarium:** a reef tank seen through the glass, after the old reef-tank screensavers. Coral and rock heaped either side, open water in the middle and pale gravel along the front, with solid 3D fish: they swim near the glass and far back, turn towards you and away, sway gently and pass behind the coral. Three to start with, and a pair of clownfish at the anemone, with a dense column of bubbles rising from the rock. On a device that can't draw 3D (no WebGL), StormAmp works the same fish out itself. With the music, the fish swim a little quicker, one or two dart ahead on a beat, and the bubbles come faster, never with a flash. In its settings: how many fish, their speed, how much it follows the music, the bubbles, Light Rays and Themes (a holiday's or song's theme over the tank), the last two off to start with. The next-shape button brings a new set of fish. The tank and fish pictures were made for StormAmp. Shows once the app or page is reloaded.
- **On Linux, Plex's data folder is used once you've chosen your Plex server.** With Plex on the same machine and its data folder given to StormAmp, repeats of a song that Plex hides in a playlist are listed, as they are on Windows. It was ignored before. A folder from a different Plex isn't used. Needs a server restart.
- **Dismiss a new release:** each row in New Releases has a ✕ that takes it off for good. It only dismisses that service's copy: dismiss YouTube Music's and Tidal's is listed in its place, and the other way round, until you dismiss that too or have the release in Plex. Needs a server restart.
- **YouTube Music releases in New Releases work the same as Tidal's:** tap one to see its songs under it (each with Preview, Download and Add to Playlist), and its ⋮ has Go to Album Page, Add to Playlist…, Download Album, Go to (the artist), Follow and Open in YouTube Music. On a PC, Tidal's rows are full width again, as YouTube Music's. Shows once the app or page is reloaded.
- **Fixed: New Releases showed another artist of the same name.** Tidal had filed a Korean artist's singles under Glare, the shoegaze band, so the Korean GLaRe's new single came up for the band. Now an artist's own YouTube Music page decides whose a release is, whatever Tidal says, and that one goes at the next check. Needs a server restart.
- **StormAmp Server Setup (Linux) can look for updates, and run StormAmp as a system service:** once a day it can tell you about a new StormAmp, or install it at a time you choose. If the new one doesn't start, the one before is put back. After the first Save And Start it offers to install StormAmp as a service, which stops it cleanly at shutdown and shows it in systemctl. Both are under Updates And Service on its Server page. In Setup 1.0.4.
- **One command installs StormAmp Server Setup on Linux:** on Debian, Ubuntu and Arch, one line in a terminal downloads Setup, checks it, installs it with what it needs and opens it. Use it if double-clicking the package and choosing Install does nothing, which happens on remote and virtual desktops that can't ask for your password. The line is in the [Linux setup guide](linux-installer/README.md). If another install or update is running, Setup and the command now wait for it, and say what it is if it doesn't finish. Setup finds Plex's data folder for you when Plex is on the same machine, and its folder switches say what they add. Arch has a ready-made package too now.
- **StormAmp Server Setup (Linux) asks for your password itself when the desktop can't:** many remote and virtual Linux desktops have nothing running that can show the system's password box, so Setup's window stopped with "Permission wasn't given" without ever asking. Now its own box asks. The password goes to sudo, is forgotten when that job is done, and is never saved or logged. In Setup 1.0.1.
- **YouTube Music releases in New Releases have a Download button,** as Tidal's do (⬇ Single, ⬇ EP or ⬇ Album). It downloads the whole release with yt-dlp, as Download Album on its page does. Shows once the app or page is reloaded.

## 24 December 2026

- **Fixed: Keep Plex Running could leave two copies of Plex running.** The service started Plex before you signed in, with no Plex icon, so opening Plex (or Plex's own start at sign-in) made a second one. Now the tray icon keeps Plex running while you're signed in, the normal Plex with its icon, and the service only does it while nobody is. At sign-in the service closes its copy and the normal one takes over, so Plex is off for up to about a minute. Needs the service reinstalled (StormAmp Service Mode). Not yet tried with a real restart.
- **New Releases leaves out what's already in Plex:** Tidal's releases now go once Plex has them, as YouTube Music's did, in Library › Following, Activity and the notifications. They stayed listed with a tick before. An album you only have some of stays until you have it all. A music library you've unticked in StormAmp counts too. Needs a server restart.
- **Choose which Plex music libraries StormAmp uses:** if your Plex server has more than one, Settings › Plex › Music Libraries (for the server's owner) lists them with a tick each. Untick one and its songs leave the Library, search, Made for You and New Releases. Nothing is deleted, and playlists that have its songs keep them. Someone you share with now needs only the ticked libraries, and if ticking one would sign somebody out, it says who first. Tested with a made-up Plex server, not yet a real one with several music libraries. Needs a server restart.
- **An artist in two music libraries is shown once**, with the albums from both on one page, instead of twice in the list. Two different artists who share a name stay apart where Plex knows they're different. Needs a server restart.
- **StormAmp Server Setup, an app that installs the server on Linux:** for Debian, Ubuntu and Arch. It installs Docker, asks for your music, music video and other folders (network shares too, which it mounts for you), and starts the server. Later it changes the folders, updates StormAmp and shows its log. There's a window and a command line. On Linux, StormAmp has been tested on Debian only.
- **On YouTube Music on an artist's page is really theirs:** it's read from the artist's own page on YouTube Music, told from others of the name by the songs and albums you have, instead of a search for the name. It also has all their albums and many more of their songs (the first 30 albums, then the rest on a tap). When no artist there clearly matches yours, it searches as before and says so. Needs a server restart.
- **Fixed: New Releases showing another artist of the same name from YouTube Music** (a different Rocket's single, for one). StormAmp now finds each followed artist's own page there, by the releases Tidal or your library has for them, and reads it at every check, so it also finds new releases a search for a common name never showed. A release YouTube Music gives no artist for is left out only when others share the name and neither Tidal nor its songs say it's theirs. Needs a server restart.
- **Find your music folder without a command line:** when Plex's music is on another computer or a NAS and StormAmp can't see it, **Find My Music Folder** (on the message that says so, and in Settings › Folders) looks for the computers sharing folders at home, signs in to the one you pick, and finds the folder your songs are in. StormAmp changes nothing there until you turn on **Let StormAmp Change Files**. The password is kept encrypted. On Windows everything that changes files then works; on a Linux server, making Dolby Atmos songs stereo does, and the rest is still to come. Needs a server restart.
- **Fixed: making a Dolby Atmos song stereo asked Plex to look in the wrong place** when Plex and StormAmp know the music folder by different paths, so the new song showed only after Plex's next scan. A folder pointed somewhere by hand in Settings › Folders now also covers the songs in it. Needs a server restart.
- **Messages that name a setting now open it:** when StormAmp says something needs changing in Settings › Folders (or Information Providers, People or Deleted Songs), there's a button beside it that goes straight there. Folders opens at the folder StormAmp can't see, and the message goes once that's put right.
- **Push notifications can be set up in StormAmp:** Settings › Services › Push Notifications (for the server's owner) shows the steps for a Firebase project of your own; you choose its two files there instead of copying them into the server's private folder, see whether it's ready, check Google accepts the key, or turn it off. Choosing the files there works straight away, with no restart.
- **Switching servers keeps job notifications working:** when the phone app moves to a StormAmp server with its own Firebase project (Saved Servers or Change Server), it now starts Google's push again with that server's project, and the last server stops sending to it. Before, notifications from the new server didn't arrive until the app was closed and opened again. In the phone app's next version. Not yet tried on a real phone with two servers.
- **More works when StormAmp can't see your music folder**, as in Docker or with Plex on another machine: the TV visualiser's sound, Apple Lossless on iPhones, songs in year videos, and lyrics timed to music videos. StormAmp borrows each song from Plex, so there's nothing to set up. Making Dolby Atmos songs stereo, downloads, moving videos and deleting songs still need the folder, and now say why. Needs a server restart.
- **Marquee VR is now called StormLight**, so StormAmp calls it that everywhere: its page is **Services › StormLight**. Anyone already signed in from it stays signed in, and a copy of the app from before the new name still works. Needs a server restart.
- **The visualiser menu can show in StormLight too:** StormLight's own StormAmp screen can list the same visualisers, shapes, scenes, colours and themes as StormAmp's menu. What you pick there stays in StormLight, and Reset All there goes back to your own StormAmp settings. StormLight's side of it is still being built.
- **The visualisers can fill StormLight's big screen:** StormAmp has a page that's only the visualiser, with your own settings and themes, for StormLight's own StormAmp screen to show while its player plays the song. StormLight's side of it is still being built.
- **Every music video in one go, for StormLight's own StormAmp screen:** the server can now hand over the whole list of music videos at once (with each one's artist), from what it already keeps, so it never has to ask Plex for each artist. StormLight is building a screen of its own for StormAmp, and uses it for its list of videos to play on the cinema screen. Nothing changes in StormAmp's own pages. Needs a server restart.
- **FFmpeg 9.1 in the Windows server's next installer** (it was 8.1.1), with the security fixes made since. Year videos are made in a way that works with it as well as older ones. Its source code now goes on each release beside the installer, as its licence asks. A server gets it with its next version; nothing changes until then.

## 23 December 2026

- **Cleaner logo and icons:** the StormAmp S and bolt had jagged edges in places. It's been redrawn with smooth ones, and the bottom of the S is now the same height on both sides of the bolt. The web app, dashboard and guide have it now; the phone, watch, TV and Windows apps get theirs with their next versions. Not yet looked at on a real phone or TV.
- **Tidarr has its own tab under Services** (for the server's owner only), beside StormLight, instead of a window from Settings. **Find On Network** looks for Tidarr on your home network and fills in its address with **Use This** (needs a server restart).
- **Text boxes never lose what you typed:** when something you typed won't do, or saving it fails, the box keeps it and says why next to it, so you can fix it. Pressing Enter in those boxes now does OK, not Cancel.
- **Fixed: the Tidarr boxes emptied themselves.** With a sync going, leaving StormAmp to copy Tidarr's key and coming back drew the page again, empty. What you've typed there now stays until you save it, and the boxes on the Tidal, YouTube Music and Spotify pages keep theirs through a sync too.
- **The port has its own box** after every server address, and the text beside it says the service's usual one (Tidarr 8484, Plex 32400, Audiobookshelf 13378, read-along 9300, the Libation helper 9310, StormAmp 8765). Leave it empty for an address that has none, like https://music.example.com. Paste a whole address and its port moves into the box. In the phone app from 1.261224.0007 and the Windows app from 1.0.30; the Samsung TV app gets it with its next version.
- **http:// and https:// are a drop-down** in front of every address box (Tidarr, the Plex server, Audiobookshelf, read-along, the Libation helper, Self-Hosted Services, and the Android, Windows and Samsung TV apps' server address), so you don't type them. Paste a whole address and its http:// or https:// moves into the drop-down. In the phone app from 1.261224.0007 and the Windows app from 1.0.30; the Samsung TV app gets it with its next version.
- **Switch between StormAmp servers:** the Android and Windows apps remember the servers they've used. Settings › This App › StormAmp Server has a **Saved Servers** drop-down to pick from. On a TV, choose your name at the top right, then **Change Server…**. In the phone app from 1.261224.0007 and the Windows app from 1.0.30; the Samsung TV app gets it with its next version.
- **Copying your YouTube Music sign-in from a browser is easier:** the steps now say exactly which row to use (type **browse** in the Network tab's filter, then click Library), and you paste everything **Copy as cURL** gives you (Brave, Chrome, Edge and Firefox all have it). With several Google accounts in that browser, the one YouTube Music is showing is used, not always the first. StormAmp finds the sign-in in it and leaves the rest, so there's no cookie line to hunt for. Tested with made-up sign-ins, not yet with a real one. The account part needs a server restart.
- **Settings tabs sorted out:** the StormAmp tab is now **Server**, and only the server's owner sees it. The App tab is now **This App**: what belongs to this phone or PC. **Guide** and **What's New** moved to **About**.
- **Clearer names for the two servers in Settings:** the StormAmp server an app connects to is now **StormAmp Server** (Settings › This App, in the phone and Windows apps; it was Server Address), and the Plex server is **Plex Server** (Settings › Plex; it was Server).
- **StormAmp's server can run on Linux, in Docker:** for people whose Plex server is on Linux or a NAS. See Linux and Docker in the guide. Pay Back on Tidal still needs a Windows server. Needs a server restart.
- **Dolby Atmos originals can be put back:** on a drive without a Recycle Bin, the original of a song made stereo is kept for 30 days. Settings › Tidarr › Dolby Atmos now lists them, each with a **Put Back** button. Needs a server restart.
- **Flow pairs shapes again now and then:** 16 of the round abstract shapes (Halo, Rosette, Yin Yang, Celtic Seal, Meridian Globe and others) can have a scope line come in over them, as the older round shapes do. With so many new abstract shapes, a second shape had become rare. Not yet tried on a real phone or TV.
- **New releases are checked on both Tidal and YouTube Music:** when one service has a new release, StormAmp now looks for it on the other too and shows both copies, even if the other had it months earlier (FADE by Alesso & Pendulum now shows as on Tidal too). Needs a server restart.
- **New releases leave out other artists with the same name:** YouTube Music finds artists by name, so a different Pendulum's "Arc no. 8" showed up for Pendulum. Now, when Tidal says a release belongs to someone else of that name, it's left out, and ones already shown are taken off. Needs a server restart.
- **New releases from Tidal now include collaborations where your artist isn't named first,** like Alesso & Pendulum's FADE, which only came from YouTube Music before. A release YouTube Music already told you of is told again once as Now on Tidal. Needs a server restart.
- **Share and party links on Android open their page first:** tap **Open in App** there to go into the app. The phone app no longer has your server's address built into it. Phone app 1.261223.0202.

## 22 December 2026

- **Your purple ute in Thunderstorm:** parked by the river under the storm, with the main pictures like Night (not in Real World Locations), and a summer Christmas version (a wreath on the grille, lights on the gum trees, no snow). Not yet tried on a real phone or TV.
- **Four more Australian cities in Thunderstorm:** Perth over the Swan River, Adelaide over the Torrens, Sydney Harbour and Melbourne over the Yarra, with the Australia theme's pictures under Real World Locations. Each has a Christmas version, a summer one like Brisbane's: Christmas lights, bows, wreaths and small trees, no snow. Not yet tried on a real phone or TV.
- **The purple ute in Sunset Drive has a new number plate:** it now reads 000-PLX.
- **StormAmp on the big screen in StormLight.** StormLight, a Plex cinema for VR headsets and PCs, can now sign in to StormAmp with the Plex sign-in it already has, after asking once in the headset, so StormAmp and its visualisers can show on its screen. Nobody's let in who couldn't sign in with Plex anyway. It's off until you turn it on on its own page, **Services › StormLight** (the last tab along the top of Services), where you'll also find each StormLight that's connected, with Disconnect (which keeps that person out of StormLight until you choose Allow Again). Needs a server restart. Tested with stand-ins for Plex; not yet tried with a real headset.
- **36 more abstract shapes in Flow**, from going back over all five hours of G-Force recordings a picture every 2 seconds instead of every 20: Inner Commas, Pleated Fold, Yin Yang, Scope Grid, Slot Star, Celtic Seal, Gothic Arches, Threaded Hoop, Hooked Cross, Barbell Wave, Star of Dials, Book Pages, Trefoil Sectors, Cube Cluster, Lens Cross, Meridian Globe, Tumbling Squares, Tangent Circles, Rounding Triangles, Tri Scope, Overlapping Squares, Viewfinder Corners, Truncated Cube, Wave Packet, Bitten Ring, Trumpet Bells, Trapezoid Chain, Ornate Frame, Coil Ring, Hatched Cross, Key Petals, Notched Rings, Wave Cross, Triangle Wheel, Feather Propeller and Open Arcs. Flow now has 513 shapes, so the visualiser menu's ticked lists now hold up to 1,000 instead of 500. Facing Lines now runs lengthways on an upright screen. Reload to get them. Tested on a PC with made-up music; not yet seen on a phone or TV.
- **Ten more abstract shapes in Flow**, from a fifth hour of watching G-Force: Lightning Rays, Pinwheel, Square Chain, Hatched Wave, Star Polygon, Spine, Zigzag Fans, Tendrils, Zigzag Brackets and Spoked Wheel. Two of yesterday's new ones are renamed so no two shapes share a name: Triskele is now Three Spirals and Turbine is now Blade Ring. Reload to get them. Tested on a PC with made-up music; not yet seen on a phone or TV.

## 21 December 2026

- **Twelve more abstract shapes in Flow**, from a fourth hour of watching G-Force: Three Spirals, Gear, Blade Ring, Double Spiral, Field Lines, Ringed Planet, Breaking Wave, Swept Line, Cusped Star, Spinning Pyramid, Stacked Lines and Quatrefoil. Reload to get them. Tested on a PC with made-up music; not yet seen on a phone or TV.
- **Seven more abstract shapes in Flow**, from a third hour of watching G-Force: Zigzag Cross, Ring Of Five, Wave Chain, Hooks, Triangle Fan, Twin Boxes and Target Spots. Reload to get them. Tested on a PC with made-up music; not yet seen on a phone or TV.
- **Nine more abstract shapes in Flow**, also from watching G-Force: Hex Ring, Ring Stack, Teardrop, Diamond In A Ring, Slashes, Streamers, Pinched Frame, Horizon Rays and Bubble Trail. Reload to get them. Tested on a PC with made-up music; not yet seen on a phone or TV.
- **200 new shapes in Waves, after watching WhiteCap:** Peak Ring, Floating Sheet, Curved Curtain, Ring Trail, Nested Domes, Ribbon Fold, Triplets, Triple Helix, Twisters, Chevron, Horizon, Sound Drum, Billow, Drumhead, Spiral Ribbon, Crossed Sheets, Arcade, Annulus, Ridge, Echo Planes, Wavy Field, Flared Field, Swing Field, Hand Drawn, Block Steps, Mirror Field, Veil, Ramp, Time Cone, Ring Burst, Whirlpool, Quarter Pools, Ring Modes, Hex Tunnel, Amphitheatre, Sound Column, Half Pipe, Crest, Rotating Arcs, Twin Circles, Four Into One, Twisted Sheet, Figure Eight, Molten River, Trefoil Rings, Echo Valley, Five Petals, Zigzag Field, Crossed Rings, Corridor Walls, Sine Lattice, Leaning Rings, Spire, Edge Disc, Wavy Hoop, Pleats, Steps Back, Peak Field, Saddle Ring, Banded Globe, Corkscrew, Infinity Loop, Lens, Blade Fan, Tri Tunnel, Octagon Burst, Bar Field, Orbit Rings, Star Rings, Ring Funnel, Ribbed Dome, Floor And Ceiling, Diamond Field, Spiral Arms, Arched Field, Tilting Field, Cross Field, Meridians, Cascade, Ring Ladder, Pebble Drop, Twin Hills, Wedge, Fan Field, Corner Walls, Tent, Dish, Ellipse Spin, Turning Squares, Pentagon Tunnel, Rose Rings, Sawtooth Rings, Wavy Cone, Twin Spiral, Ring Ridge, Open Rings, Square Tower, Tri Column, Accordion, Fanned Planes, Twin Discs, Leaning Stack, Interference, Swirl, Rope Ring, Log Spiral, Egg Crate, Ripple Wall, Spiral Ripples, Ring Tiers, Spiky Crown, Spiked Band, Three Cups, Open Box, Puff, Bead String, Leaning Tube, Scalloped Bowl, Spike Star, Pinched Column, Double Cone, Ripple Tube, Starfish, Nested Squares, Canopy, Pinwheel, Tile Field, Orbiting Discs, Lissajous, Pringle, Sheet Fall, Half Cylinder, Bowl Stack, Fluted Column, Wave Bowl, Petal Cup, Spun Column, Ring Chain, Bent Field, Sound Ring Wall, Quarter Dome, W Wall, Twin Bulb, Pointed Oval, Crossed Ovals, Stacked Arcs, Sawtooth Field, Cardioid Rings, Bell Ridge, Twisted Band, Spindle, Plus Column, Heptagon Tunnel, Ripple Cone, Terrace Rings, Square Spiral, Folded Sheet, Tilted Rings, Spiral Ramp, Arc Fan, Star Tunnel, Ridge Disc, Twisting Ribbon, Twin Walls, Bulging Column, Cone Field, Wavy Column, Arch Row, Diamond Tunnel, Crescent, Torn Globe, Dimpled Globe, Twisted Blade, Square Frames, Nested Triangles, Spike Ball, Ruff, Space Curve, Frilled Wall, Crossed Bars, Ray Burst, Fringed Ring, Side Cone, Astroid, Torn Tube, Pointed Bulb, Mirror Bars, Bent Ribbon, Twin Globes, Flared Tube, Rising Veil, Hex Rings, Cushion, Pillar Ring, Soft Cube, Bow Tie, Floating Tiles, Drape, Lobed Ring and Twin Fans. Waves now has 290 shapes of its own. Each new one is drawn from the music, the kinds of sound fields, rings, tunnels and ribbons WhiteCap is full of. Some float small and off to one side, and some come in two or three copies, each a moment behind the last. They're in the usual mix and in the visualiser menu. Reload to get them. Tested on a PC with made-up music; not yet seen on a phone or TV.
- **Waves' Eclipse background no longer has a hard straight line on the left.** Its glow now runs smoothly all the way round, the bass at the bottom and the treble at the top.
- **Waves changes at a calmer, WhiteCap-like pace, with fewer objects.** After an hour and a half of watching WhiteCap, each part of Waves (the shape, the colours and the scene behind) now holds for about 30 seconds and then glides into the next over 6 seconds, one part at a time, instead of switching in a second or two. A new setting, Settings › Visualisers › Waves › **Real-World Objects**, sets how often shapes like the biplane, lighthouse or cactus turn up: As Often As The Rest, Less Often, Rarely or Never. It starts on **Rarely**, so Waves is mostly waves, rings and surfaces drawn from the music. Every shape is still there, a theme's own shapes aren't affected, and anything you pick or tick still shows. Your own Change Every and Timing settings still win. Reload to get it. Tested on a PC with made-up music; not yet seen on a phone or TV.
- **Seven more abstract shapes in Flow**, from another hour of watching G-Force: Funnel Coil, Four Circles, Bow Ties, Trefoil Weave, Capsule Wave, Crescents and Split Ring. Reload to get them. Tested on a PC with made-up music; not yet seen on a phone or TV.
- **Flow moves more smoothly, and has mirrored looks and bead shapes.** The older shapes (Scope, Ring, Flower, Arcs, Corona and others) no longer jitter with every flicker of the music, and Strange Attractor's dots no longer hop about. Rose and Lissajous change their petals and loops gradually, Ripple Pool, Voice Print and Round Spectrogram fade their rings in and out instead of popping, and the Sand motion streams instead of fizzing. Flash On The Beat › Strong keeps the old punchier feel. New motions **Four-Way Mirror** and **Top And Bottom Mirror** reflect the picture like G-Force does (never over a theme's own shapes or logos), and new shapes Bead Rows, Bead Spiral, Four-Way Arcs and Mirrored Loops join in. Reload to get it. Tested on a PC with made-up music; not yet seen on a phone or TV.
- **Flow has 20 more shapes, three more motions and six more colour sets, after watching G-Force itself.** New shapes include rings of small rings, square waves, zigzags, a shaking frame, star outlines, rings turning in space, drifting arcs, wings, a helix, petal bursts, a lattice and wipers. Each is drawn from the music and leaves its own trail. The new motions are **Drift**, **Turning Rings** and **Orbit Pull**. The new colour sets are Toxic, Ultraviolet, Teal and Gold, Magma, and two banded ones, Copper Bands and Ocean Bands, which leave rings of colour as a trail fades. Every older shape is still there, and your Real-World Objects setting works as before. Reload to get them. Tested on a PC with made-up music; not yet seen on a phone or TV.

## 20 December 2026

- **Flow has more lines and motion, and you choose how often objects turn up.** Flow has 22 new abstract shapes, drawn from the music as fine lines that leave long, slow trails and melt from one into the next, and seven new ways for the picture to move. Every older shape is still there. In Settings › Visualisers › Flow, **Real-World Objects** (a kite, a piano, a planet) and **Patterns And Solids** (cubes, fractals, diagrams) each come up As Often As The Rest, Less Often, Rarely or Never. Objects start on **Rarely**. With both on Never, Flow is all sound and motion. They don't touch a theme's own shapes, like Christmas trees or KISS faces: those have their own setting, **Theme Shapes In Flow**. Anything you pick or tick yourself still shows.
- **Song numbers in Up Next stay put.** Each song keeps its number from the list you started, whichever Repeat mode is on. With Shuffle on, the numbers follow the shuffled order. Songs you add yourself, and the ones Keep Playing adds, have no number.
- **Flow no longer pulses.** Some mixes of Flow's effects made the whole picture swell and sink with the beat, or turned it into a blob of jagged, scribbled lines. The worst was the Fractal motion: it's now slow, curling streams. The kaleidoscopes keep an even light where the whole screen used to flash, a theme's colours glide there and back instead of racing round with a hard edge, and brightness, line thickness and the Breathing motion follow the song rather than every kick. A few crowded or blinking shapes (Chevrons, Crosshatch, Moiré rings, Frost tree) are calmer too. Prefer it punchier? **Flash On The Beat** › Strong brings the beat back. If something still looks wrong, Flow's Control Panel (the visualiser menu › Flow › Control Panel › Open As Window) has **Copy What's Showing**: it copies the names of the effects on screen, ready to paste. Reload to get it. Tested on a PC with made-up music; not yet seen on a phone or TV.
- **Proper full screen in the Windows app.** A full-screen visualiser or music video now covers the whole monitor, with no title bar, borders or taskbar. Before, it only filled the app's own window. You can also put all of StormAmp in full screen: press **F11**, or the new **Full Screen** button beside Refresh at the top. Esc, F11 or the button brings the window back exactly as it was; if a menu or window is open, Esc closes that first. It uses whichever monitor StormAmp is on. Your screen also sleeps as usual now when StormAmp is minimised or in the tray with a visualiser left on. Needs Windows app 1.0.29: Settings › Check For Updates gets it.
- **Visualiser controls beside the picture.** On a computer or other wide screen, Now Playing's visualiser and music video buttons now sit on the left, above the picture they change, instead of at the far right. Phones are unchanged.
- **Repeat One sticks to its song.** With Repeat One on, Next and Previous start the song again instead of moving to another. The rest of your queue stays in the list, greyed out, and carries on as it was when you change Repeat. The lock screen, car and watch buttons do the same once the Android app is updated.
- **No more repeated songs in Up Next.** A short list, or one song, on Repeat All still filled the queue with copies of what had already played. Each song now shows once, with the one just played greyed out above the one playing, also when you're looking at another device's queue.
- **Shared playlists only sync out of Plex.** A playlist someone shares with you can be copied from Plex to your own Tidal, YouTube Music or Spotify, but no longer synced the other way: only its owner can use **To Plex** or **Both Ways** on it, as a sync of yours could change their playlist. Nothing changes for your own playlists, shared or not, and with edit rights you can still add and remove songs yourself. If you already had such a sync it's paused, not deleted: its row says why, and you choose **Switch To Plex → Tidal** (it shows first which songs would go on and come off) or **Turn Off**. Copies of shared playlists are also read from their owner's Plex now, as they should be. Needs a server restart. Not yet tried with real Tidal, YouTube Music, Spotify or Plex accounts.
- **Your Plays Lately scrolls properly.** In Settings › Music Services › Pay Back on Tidal, the list jumped back to the top every 5 seconds, even while you dragged its scroll bar. It now stays where you left it, also when a new play comes in. The What Tidal's Page Sent list is fixed the same way.

## 19 December 2026

- **Tap to clear a full-screen music video too.** On a phone or touch screen, a tap on a full-screen music video now hides its controls, and the next tap brings them back. It used to pause the video; the Pause button among the controls does that. A mouse click still pauses or plays, and so does a tap on the small video in Now Playing, or on the bigger one on an iPhone, where the controls aren't over the video. Reload to get it. Not yet tried on a real phone.
- **Tap to clear the full-screen visualiser.** A tap (or a click) on the picture now hides everything over it at once: the buttons, the playback controls, the song and the names. The next tap brings it all back. Before, a tap only ever showed things, and with Song Info In Full Screen on Always Show the song could never be put away. It works for every visualiser, and it stays hidden through new songs (Show At Start Of New Song still shows each new one). With a mouse, moving it shows the buttons for a moment, and a click brings the song back too. If Adjust Picture or the Control Panel is open, the first tap closes that. The buttons still go by themselves when left alone, and swipes and long presses work as before. Reload to get it. Not yet tried on a real phone.
- **Star Gazer, a new visualiser.** A starry night sky like a timelapse filmed overnight: the sky turns slowly over a landscape that stays still, the Milky Way drifts over and small shooting stars cross now and then. Pick it like any other, on the web, phones, computers and TVs. Its settings (the visualiser menu, or Settings › Visualisers) have the Southern or Northern Sky, looking east as the stars rise, west as they set, or toward the pole they turn round, hills and a gum tree, mountains or no landscape, Dusk To Dawn, a still camera or one that slowly pans, how often shooting stars come (or none), speed, twinkle and how much it follows the music, always softly. Themes' effects, like the Christmas snow, stay off it. Not yet seen on a real TV or phone.
- **Starfield on TVs: the remote's up and down** no longer trip over an error (Starfield has no shapes to step through).
- **Starfield is much lighter on TVs.** It used to draw hundreds of separate lines, one at a time, which a TV's graphics chip struggles with. Now the TVs draw all the stars in one go, with the same look, speed and colours, so it can be sharper as well. On a stand-in for a slow TV chip a frame went from about 17 ms to under 1. Page change only: close and reopen StormAmp on the TV. Not yet seen on a real TV.
- **Settings for the device you're controlling.** While you control another player with **Play on…**, Settings starts with a tab named after it, like *On Living Room TV*, with its own settings: name, volume, music videos, visualiser and Picture Quality. A browser or the Windows app also has crossfade, loudness levelling, streaming quality and a few more. They change there straight away. Needs a server restart for the playback ones (crossfade to mobile data), and the other device reloaded; the rest work with a page reload. Not yet tried with a real TV or phone.
- **Sharper, steadier visualisers on every device.** Each one now finds how finely your device can draw it while staying smooth, and remembers it. On a PC and good phones, Flow, Waves, Pipes and the others go up to the screen's own pixels (they stopped at 1080 or 1920 across before); Waves' lines stay as bold as they were, and its scenes are many times quicker to draw. On TVs and older phones Waves, Vaporwave, Psalms and Flow are drawn by quicker ways that look the same, so there's room for a sharper picture at an even 30 frames a second on a TV. There's a new setting, **Settings › Visualisers › Picture Quality**: Auto (the usual), Battery Saver, Balanced or Sharpest, for each device by itself, and for a TV under **On a TV**. It's in the visualiser menu on Now Playing too, under Theme, where it changes the TV or computer you're controlling. Page change only. Not yet seen on a real TV, TV box or phone.
- **Deleting songs is quicker to show.** A deleted song leaves the page as soon as its file has gone, instead of staying there while your playlists are tidied up (up to 40 seconds). It says **Deleted** right then, and what it's still doing. You can also delete another song straight away: it waits its turn instead of being refused. Needs a server restart.
- **Dropped by Plex works again.** Since 11 December, Activity › Dropped by Plex wasn't listing songs Plex had taken out of playlists: every check threw away what it found. It's put right, and its first check, about 5 minutes after the server restarts, also finds what was dropped since then. Needs a server restart.
- **Delete a whole album from the library** (the server's owner only). An album's page has **Delete Album…**, and its ⋮ in the library has **Delete Album From Library…**. It asks first with every song listed, and works just like deleting songs: 30 days in the trash, Undo, and off your synced playlists. In Deleted Songs the album is one row, so **Put Back** brings it all back together. Needs a server restart for the one row.
- **Delete songs from the library.** Only the server's owner can. A song's ⋮ menu has **Delete From Library…**, and so does the bar when you've ticked several. It first shows exactly what would go: each song, how many files and how big, which of your playlists it's in, and which synced playlists it would come off; nothing happens until you press Delete. The files aren't destroyed: they go to StormAmp's trash for 30 days, and **Settings › StormAmp › Deleted Songs** can put them back, in their places in your playlists, change how long they're kept, or remove them for good at once. The message afterwards has **Undo**. The song also comes off your own synced playlists on Tidal, YouTube Music and Spotify at their next sync (never anyone else's), and Find Missing Songs won't download it again by itself. If another copy of the song is in your library, that one can take its place in your playlists. Needs a server restart.

## 18 December 2026

- **Fixes from the 18 December check of the whole app.** Server ones need a server restart; the Windows and Android ones need the next app versions.
  - **Rip CD into the library works** (and to a folder as MP3, AAC, ALAC, Opus or WAV): in the Windows app every track was refused by the server. Tell Plex Now now tells Plex as each track arrives, so it's told even when the last track fails or the rip is cancelled. Quitting or updating while a CD is ripping asks first, half-made files are cleared at the next start, two uploads of one track no longer clash, a refused track says why, a cover that couldn't be fetched is tried again, and PNG covers are saved as cover.png.
  - **The YouTube Music uploads check** no longer points a song at another artist's upload of the same title, changes nothing when only the newest uploads could be read, and a song whose upload was made again no longer counts toward "this sync would take songs off". A greyed-out upload is taken off and put back at most three times, a restart doesn't try again that day, and a put-back that fails isn't shown as on the playlist.
  - **Find Missing Songs:** a song missing from two playlists can be downloaded from either and isn't looked up again every night; after a sync that couldn't read a playlist it no longer works from an older reading of it.
  - **Edit Mode's Sync section:** changing two services in one go can't end half done (stops before starts; while one service has a last sync to do, the other's Both Ways or To Plex waits and says why), and its wording matches the button: "at Apply".
  - **Multi-select:** a phone or PC song ticked in search stays ticked through new searches and is done once; YouTube Music video rows can't be ticked as songs.
  - **★ Favourite while controlling another player** really turns Repeat on there (TV, phone or computer), and no longer turns Repeat All on for the device in your hand.
  - **TV visualiser:** a sharper size that only runs at 20 frames a second isn't kept; it steps back to the one that runs at 30.
  - **Visualiser menu:** it no longer slows Now Playing every couple of seconds while it's shut, and opens faster. Reset All also resets the Control Panel page's choices and Theme Shapes. Hold and Hold All in Flow's Control Panel no longer keep Command & Conquer's crosshairs on every song, and the Control Panel closes with Now Playing or when the visualiser is turned off.
  - **Delete on both sides** checks every ticked service first, so nothing is deleted when one of them can't do it. A Plex answer with no playlist in it counts as "couldn't read", not "deleted", so a sync isn't stopped by it.
  - **YouTube Music video lists** and Download All Videos open much faster for artists with many videos. At most 1,000 downloads wait per person, and waiting ones are never lost at a restart.
  - **Smaller ones:** New Releases doesn't show a release twice after a service is switched off and on; Top Tracks keeps an artist's Tidal list when the weekly refresh can't reach Tidal; "Loading playlist…" goes away by itself again; Rip CD, the dashboard and the Carry On bar show a plain tile, not a broken picture, when a cover can't load; names like CON, NUL and AUX save properly; the library search reads Ŋ, Ǣ, Ǽ and Ǿ as the filters do; On This PC search no longer fails on a damaged tag.

- **The computer layout holds up in a narrow window or with display scaling.** With the Windows app's window made narrow, or Windows set to 125–200% scaling, the track numbers (2390…) ran into the covers, the player bar's buttons went off the right edge and its seek bar shrank to nothing, and Carry On floated over the list. Now the list of playlists gets narrower, the table drops Plays and then Album (shown after the artist instead), the seek bar moves under the player's buttons when there's no room beside them, and Carry On is a strip above the player bar instead of covering the songs. The number column is always wide enough for its numbers, on the phone layout with a mouse too. Reload the page. Not yet tried in the Windows app itself.
- **Every filter and find box spells like the library search.** Filter Up Next, Find in a playlist (and in the Editor), Filter playlists, the Add to Playlists find, Settings search, My Books, Find a genre, Duplicate Songs, a service's Find a song and playlist filters, and On This Phone / On This PC now all ignore accents, apostrophes and punctuation the same way: "lolo" finds LØLØ, "acdc" or "ac dc" AC/DC, "pink" P!nk, "kesha" Ke$ha, "dont" Don’t (curly or straight), "guns and roses" Guns & Roses. Reload the page; the phone's and PC's own search need the Android and Windows apps updated. Not yet tried on a phone, an iPhone or in the apps.
- **Selected songs stay selected when you filter.** Typing in Find or Up Next's filter, clearing it, searching again or sorting no longer loses or leaves out songs you ticked: they come back ticked when they show again. The bar counts every ticked song and says how many the filter hides (**5 Selected (2 Hidden)**), and the actions do them all. **Only Showing** in the bar does just the ones you can see. Shift-click ticks a run as the list shows now. Not yet tried on a phone, an iPhone or in the apps.
- **Swapping songs for your own uploads no longer stops the sync.** When Upload Missing points greyed-out YouTube Music songs at your own uploads, the next sync takes the greyed ones off and puts your uploads in their places. It used to count those as songs being taken off and hold the sync back until Sync Anyway (21 of 51 in Lo-Fi - Retro). Now a swap for your upload of the same Plex song isn't counted, so it just goes through. Songs really being taken off are still held back as before. Needs a server restart.
- **An artist's page lists their collaborations on Tidal too, and YouTube Music's are newest first.** On Tidal used to list only releases naming the artist first, so a single like "Dogfight" (Carrie Okay, salem ilese, Alna, LØLØ) showed under YouTube Music but not Tidal. It now lists any release crediting them, and Download Releases offers those too. On YouTube Music's albums now go newest first, like On Tidal. Needs a server restart. Not yet tried with real Tidal.
- **Rip CD checks each track with AccurateRip.** As each track is read it's compared with other people's rips of the same CD: **Accurate (12 agree)**, **Not Accurate**, or **Not in AccurateRip**, and the panel says before you start whether the disc is there. Your drive's **Read Offset** is filled in from AccurateRip's list of drives (or what you used last time) and can be changed. If the tracks only match when shifted, it offers **Use +N For This Drive**. **Check With AccurateRip** turns it off. Needs a server restart and the Windows app updated. Not yet tried with a real CD.
- **Rip CDs in the Windows app.** Activity › Quick Settings › **Rip CD**, only in the StormAmp app for Windows. Put an audio CD in the PC's drive and it's looked up on MusicBrainz (or gnudb, or search by name), with its cover. Pick the right release and fix any names, then choose **Library** (one of your Plex music folders, named like Tidarr's downloads, and Plex told to look) or **Folder** (a folder of your choosing on that PC), and FLAC, ALAC, MP3 320 or V0, AAC, Opus or WAV. Each track is read carefully (twice and compared, re-read where they differ) and says how its reading went. It warns if your library has that album already and never replaces a file that's there. Cancel, Eject When Done and Open Folder are there. In Settings › People › CDs you choose who may: **Rip CDs**, then **Rip To Library** and/or **Rip To Folder**. Needs a server restart and the Windows app updated. Not yet tried with a real CD.
- **A playlist's picture can be zoomed right out when you crop it.** In Poster & Blurb the Zoom slider, the mouse wheel and two fingers now go out past the whole picture, to half the square's width, so even a picture Plex hands over already square can be shrunk. The space round it is filled with a blurred, darker copy of the picture, and you can drag the picture anywhere inside the square. What's saved is exactly what the square shows. Artists' pictures and Adjust Current Picture now fetch the whole picture from Plex (they could come back already cut to a square, so there was nothing to zoom out to). Needs a server restart for that part. Not yet tried with your real Plex, on a real phone or in the Windows app.
- **Find missing songs for a playlist synced into Plex.** A playlist brought back to Plex from Spotify, Tidal or YouTube Music, or synced both ways, now has **Find Missing Songs** on its page, for people allowed to download. Turn it on and choose *Tidal, Then YouTube Music*, *Tidal* or *YouTube Music*. After each sync, songs your library hasn't got are looked for. Only a playlist's own songs from its own service download by themselves (a Tidal playlist's songs from Tidal, a YouTube Music playlist's from YouTube Music). Anything found somewhere else, which is every Spotify song, is listed under **Songs Looked For** with the version it found and a **Download** button, and nothing is downloaded until you press it. Songs to review are never looked for, songs only maybe found are listed for you to check, and nothing is downloaded twice. Once Plex has a song, it goes into the playlist in its place. The page and Activity say what was found, downloaded and added, and not found. **Find Now** looks straight away. Needs a server restart. Not yet tried with real Spotify, Tidal, YouTube Music or real downloads.
- **Discord no longer shows a running clock while you're paused.** Pausing left the song on your Discord profile with Discord's own green timer counting up from when the status first went up (so it read 21:09 on a short song). Now, a couple of seconds after you pause, the status comes off your profile, and playing again puts it back with the progress bar at the right place and length. Needs the Windows app updated. Not yet tried with the real Discord.
- **Delete a playlist on both sides.** Delete Playlist in Edit Mode now has *Also delete it on:* with a tick box for each service the playlist syncs with. Ticked ones have their copy deleted on Tidal, YouTube Music or Spotify (on Spotify it's taken out of your library) and stop syncing; if one can't, the Plex playlist isn't deleted and you're told why. Not for YouTube Music through the app on your own computer, which never deletes. Needs a server restart. Not yet tried with real Tidal, YouTube Music or Spotify.
- **Deleting on both sides says what happened.** It now runs on the server by itself and shows each step (*Deleting on Spotify…*), so a slow service can't end in "the server's out of reach". If a service can't delete its copy, or hasn't answered within a minute, you're told its own reason and the Plex playlist is kept. Each step is in the server's log. Needs a server restart.
- **Deleting on Spotify works with Spotify's newer rules.** Spotify refused the old way of taking a playlist out of your library ("403 Forbidden"), so StormAmp now uses the way Spotify replaced it with in 2026. Needs a server restart. Not yet tried with real Spotify.
- **Deleted on one side, it stops syncing.** Delete a synced playlist in Plex, or its copy on Tidal, YouTube Music or Spotify, and the sync stops by itself, leaving the other side as it is. It used to make the deleted one again, or wait for you to choose. Deleting in StormAmp without ticking a service does the same for that service. A playlist that's only missing from a service's list for a moment is never taken as deleted. Needs a server restart.
- **Uploads that went grey on YouTube Music are put right.** Each sync now checks the songs you set to your uploads against your uploads as they are now. One pointing at an upload that's since been replaced (uploaded again, say) is switched to the one that's there, so it plays in the playlist again. Needs a server restart. Not yet tried with real YouTube Music.
- **Greyed-out uploads are put back in.** After syncing a playlist to YouTube Music, StormAmp now reads which songs YouTube Music marks as won't play, and the playlist's privacy, and writes both to the server's log. Your own uploads among them are taken out and put back in, at most once a day, which is the reported fix for YouTube Music greying out playlist songs. They land at the end and go back to their places at the next sync. Needs a server restart. Not yet tried with real YouTube Music.
- **Songs YouTube Music greys out can be uploaded.** A song that's in a synced YouTube Music playlist but greyed out there (YouTube Music won't play its version) now shows on the playlist's page as won't play here, with Find Another, and Upload Missing offers to upload your own file of it. Before, StormAmp only noticed songs YouTube Music refused when they were first added. Needs a server restart.
- **Sync and Cancel in Edit Mode.** A playlist's page in Edit Mode has a small folded **Sync** section: its links to Tidal, YouTube Music and Spotify (only the ones you can use), each with its direction, last sync and how it went, a switch to turn it on or off, the direction to change (To Plex, To Tidal and so on, or Both Ways), Sync Now, Add Link To… and Open Full Sync Settings. Sync changes wait for Apply to Plex like song changes do. **Revert is now Cancel**: on a new playlist it throws it away without making anything in Plex, and on a saved one it takes back everything not applied yet, sync changes too. It asks first if there's something to lose, and so does leaving Edit Mode or the page. Shows once the app or page is reloaded. Tried only on a stand-in server, not yet with real Tidal, YouTube Music, Spotify or on the phones.
- **Find On YouTube Music and Find On Tidal.** A Tidal album's or artist's page now has Find On YouTube Music, and a YouTube Music album's page has Find On Tidal. It searches for that album or artist and jumps to the other service's results, opening that section if it was hidden. Shows once the app or page is reloaded. Not yet tried with real Tidal or YouTube Music.
- **Choose which services tell you about new releases, and which comes first.** Settings › New Releases has a switch each for Tidal and YouTube Music, and *Tell Me First From*. It starts as Tidal first, both on. A release is still told only once from each service, so no double ups, but if YouTube Music told you first, you're told once more when it's on Tidal ("Now on Tidal"), and Following shows the Tidal copy with a link to the YouTube Music one. If Tidal told you first, YouTube Music's copy isn't mentioned. A service switched off never tells you anything. Needs a server restart. The Android and Windows apps say "Now on Tidal" once they're updated; until then they say it's a new release on Tidal. Not yet tried with real Tidal or YouTube Music.

## 17 December 2026

- **TV: Shuffle Settings changed elsewhere count straight away.** The TV read your ★ Favourite and each playlist's Shuffle Settings only when it started, and a TV app runs for days, so a change made on your phone or computer (like taking a Favourite Song off) didn't count on the TV until it was restarted. It now reads them again just before each shuffle and ★, when you come back to the app, and every few minutes, so each time round a repeating queue goes by them too. A queue already shuffled isn't changed. Shows once the TV app or page is reloaded. Not yet tried on the real TV box.
- **Turn music videos on or off on the player you're controlling.** While you control another player with Play on… (a browser, the Windows app or the TV), Now Playing's film button now works that player's music videos: it shows when the song there has a video, lit when videos are on there, and a tap turns them on or off there, kept there as its own film button is. Turning them on opens that player's Now Playing if it was closed, so the video shows. Not for the Android app's own player or a Chromecast. Needs a server restart, and the other player reloaded. Not yet tried on the real TV box or the phones.

## 16 December 2026

- **TV: the player bar is a press away from the top.** On the TV, pressing up from the tabs along the top now goes round to the player bar, and pressing down from the player bar goes back round to the tabs, so you no longer have to step down through everything on the page to reach it. Up from the player bar still goes into the page. Shows once the TV app or page is reloaded. Not yet tried on the real TV box.

- **Follow Artist in the ⋮ menus.** A song's, album's or artist's ⋮ menu now has **Follow Artist** (or **Unfollow Artist** if you already follow them): in the library, search, Now Playing, Up Next, and Tidal's and YouTube Music's rows. It follows the main artist, the same way as the Follow button on their page. Artist rows in the library and in Tidal's search have a ⋮ now too, with Play, Shuffle and the queue for library artists.
- **Visualiser menu no longer cut off on an open Fold.** On a touch screen the visualiser menu now always fits above the taskbar, fits again when the screen changes (unfolding, turning, the taskbar appearing), and its list scrolls all the way to the bottom, inside the › pages too, even while something in it is changing. Not yet tried on the real Fold.
- **Download music videos from YouTube Music.** The search's On YouTube Music now has a Videos list with Download Video, a song's ⋮ menu has Find Music Video, and an artist's page has **Download All Videos…**, which lists every music video YouTube Music has for them, with a count, the ones you haven't got ticked. They go into Plex's music videos folder as "Artist - Title" like Tidal's, and Activity shows how it's going. Videos you have (the same song and version, "(Official Video)" and "[4K]" aside) or that are already on their way are skipped. They're H.264 up to 1080p by default so every TV plays them, the 2019 Samsung too; Settings › YouTube Music Downloads › Music Videos has 720p and up-to-4K choices. Needs a server restart. Not yet tried with real YouTube or a real download.
- **Tidal's and YouTube Music's videos in one list.** Download All Videos… on an artist's page now shows Tidal's videos and YouTube Music's together (it replaces Find More on Tidal there), and a song's ⋮ menu has one Find Music Video… for both. Where both have a song's video, Tidal's copy is ticked and YouTube Music's is left unticked as a second copy; one already on its way or that you have isn't ticked from either. One Download sends Tidal's to Tidarr and YouTube Music's to yt-dlp. Needs a server restart. Not yet tried with real Tidal or YouTube.
- **Download All Videos is stricter about the artist.** Where Tidal or YouTube Music has more than one artist with the same name (like Rocket), it picks the one that shares songs or albums with your library, or says it couldn't tell rather than guessing. YouTube Music videos credited to the artist that aren't official, don't name them and aren't one of their songs are left out. Needs a server restart.
- **Untick Live Videos.** The music video lists mark live videos, and a new Untick Live Videos box leaves them all unticked. Each device remembers it.
- **Top Tracks is stricter about the artist.** An artist page's Top Tracks no longer shows songs by other artists with the same or a similar name. It only uses Tidal's list when the Tidal artist has the same name and shares albums or songs with yours, and it only shows songs that credit them and, for songs you haven't got, that are on one of their own releases (Tidal had put a Polish band's songs on Meter's list). When that isn't clear, the list comes from your library instead. The artist page's Tidal releases and Share's Tidal link use the same match. Needs a server restart. Not yet tried with real Tidal.
- **Top Tracks loads straight away.** The server now finds every artist's Tidal Top Tracks ahead of time and keeps them through restarts. It's a weekly job, Monday at 2 am, that goes through your whole library with the artists you play most first, one artist every 20 seconds or so. An artist it hasn't got to yet shows your library's list at once, and Tidal's songs appear a few seconds later. The first run takes several hours. Needs a server restart. Not yet tried with real Tidal.

## 15 December 2026

- **Following no longer shows YouTube Music releases you already have.** New Releases now leaves out a YouTube Music album, EP or single that is already in your library, even when YouTube Music names it a little differently ("- Single", "(Official Audio)", a deluxe or remaster tag, an "Artist - Topic" channel, other punctuation). A single counts as yours when its song is on one of your albums. Live, remix and acoustic versions, and ones with another artist on them, still show. Needs a server restart. Not yet tried with real YouTube Music.
- **Follow is at the top of an artist's page.** The Follow button now sits beside the artist's name at the top of their page in the library, instead of down on the On Tidal heading below all their albums.

## 14 December 2026

- **Pay Back on Tidal: songs no longer cut off seconds in.** Some songs (five Offspring songs today) were paused on Tidal a few seconds after they started and marked finished, with no warning. Most likely, Tidal's page named the song late or changed its name, and the Tidal player took that for Tidal moving on to another song. A name that changes now isn't taken for another song. And a song that stops on Tidal well before its end is now caught: Settings and the log say "Tidal stopped the song early", and it's tried once more. Needs the latest StormAmp Server installed. Not yet tried with real Tidal.
- **Every pop-up message can be put away.** Messages that pop up at the bottom (Added to Playlist, Undo, new releases, selections and the rest) now have a ✕, and go with a swipe sideways or down, a tap on Escape, or, if they have no button of their own, a tap anywhere on them. A tap on the words of one with Undo or Show no longer risks anything: only the button itself does its thing. On phones they now sit just above the player instead of over its top row, and the "Back to…" pill after a jump in a song has its own ✕. On the TV the next remote button puts one away.
- **Waves' lines are never black.** Every part of a shape that's showing now stays at least softly lit, keeping its own colour, in quiet passages, far back and in dark colours alike. Hidden sides of solid shapes still stay hidden, and the Black Hole's middle stays dark.
- **Maze things stay the right way up.** When the Maze turns upside down, the pickups, Doom's demons and the floating shapes turn over with it, so they still show the right way up (the ones that stand on the floor standing on what then shows as the floor).
- **Waves doesn't flicker.** The music now slides smoothly back across the waves instead of stepping back a row every other frame, which made every line jump in brightness and height, and a beat flash the front edge. Changing between two shapes that each have their own camera (Bobsleigh to Barrel Wave, say) no longer jumps halfway through. It also no longer dims and brightens all over, like a faulty light, when the device misses a frame: each frame's lines now make up for how much the last one faded, so the glow stays even (and the same at 30, 60 or 144 frames a second).
- **Up Next shows a short list once.** On Repeat All, a playlist (or album, mix and so on) shorter than Queue Size now shows each of its songs once in Up Next, instead of the list over and over to fill 500. One song on repeat shows just that song. It still goes round again as it plays, never running out, and Shuffle still makes a new order each time round. The Android app does the same once it's updated.
- **The ute's number plate is sharp.** In Sunset Drive the purple ute's plate is now drawn at the screen's full sharpness, so 000-PLX reads clearly instead of being a blur.

## 13 December 2026

- **Shuffle plays on the player you're controlling.** Pressing Shuffle on a playlist (and ★ Favourite) while controlling another player now starts it on that player, shuffled with the playlist's Shuffle Settings, instead of here. Also fixed: a playlist started from its page with Play or a song, with Shuffle and Repeat All on, now uses its Shuffle Settings each time it goes round.
- **The TV's visualiser stays up.** If a song with a music video takes over from the TV's visualiser, the visualiser comes back for the next song without one, or when you put the video away. And if you press Stop from your phone and then send the TV something new within two minutes, the visualiser comes back too.
- **Sharper visualisers on the TVs.** On the TVs the visualisers used to be drawn small and stretched to fill the screen, which made Flow and Waves look jagged and blurry. Now each one draws sharper while the TV keeps up, up to the screen's full 4K sharpness on a TV fast enough, and drops back when it can't. Each TV remembers the best setting for each visualiser. The Android TV box now keeps an even frame rate too, instead of a jerky one. The song's details in the corner also sit further in from the edges, so a TV that crops the edges of the picture doesn't cut them off.

## 12 December 2026

- **A purple ute in Sunset Drive.** Vaporwave's Sunset Drive now has your purple ute (plate 000-PLX) driving up the road ahead, seen from behind, its tail lights glowing. The old plain car is still there: Vaporwave's settings › Car › Classic. A theme's own still takes the car's place (Link's horse, the tank, Mario's kart, and the sleigh while Christmas is on).
- **Pick any car for Sunset Drive.** The ute is now the car on every theme that hasn't got one of its own, Doom's included. Vaporwave's settings › Car also offers the themes' cars: Link's Horse, the Mammoth Tank, Mario's Kart and Santa's Sleigh. Theme Cars First (on to start) lets a theme with its own car still drive that; turn it off to always see the one you picked. The ute is now lit to match the scene: it drives towards the sunset, so the back you see is in its own shadow, tinted by the dusk, with only a faint glow from the neon road and its tail lights bright.
- **Doom and Zelda pickups in the Maze.** With the Doom theme on, the Maze's floating things become Doom's pickups (weapons, ammo, health, armour, powerups and keys) lying on the floor, the animated ones flashing as in the game. With Zelda on, they're Zelda's (sword, shield, fairy, hearts, potions, rupees and more), floating. With both on, you get some of each.
- **Maze's Doom extras when mixed.** The Maze now shows Doom's status bar, pistol and demons whenever Doom is one of the themes on, not only when it leads, for example ticked after another theme. The other theme's colours still take their turn.
- **Lyrics no longer show a Plex error.** When Plex lists a song's lyrics but can't find the lyrics file any more (for example, it was moved after Plex last looked), StormAmp now tries any other lyrics Plex has. Failing that, it just says there are none, so Find Lyrics Online is still there. Needs a server restart.
- **Play buttons on song lists.** An album's songs, Top Tracks and For You show a ▶ for each song to the left of its number on a phone, instead of under it. On a computer the number still turns into ▶ when you point at it. Top Tracks' TV mark (a song with a video) now sits level with the song's length.
- **Add to Playlist on an album's songs.** An album's songs, on its page or opened under its row, now have an Add to Playlist button, just left of the ⋮. The ⋮ is always the furthest right on a song's row. Album rows (on an artist's page and in search) have one too, for the whole album.
- **Add to Playlist on the player.** Now Playing and the small player bar both have an Add to Playlist button, left of the queue button, for the song that's playing. The buttons are now in the same order in both: Add to Playlist, Queue, Play On.
- **Top Tracks on artist pages.** An artist's page now starts with their most popular songs: Tidal's popular list first, then by Plex's popularity and your own plays. Songs you haven't got are marked Tidal, to preview or download. Shows 10, with Show More. On the TV too. Needs a server restart.
- **As many shapes as G-Force and WhiteCap.** Flow now has 200 everyday shapes (105 new, from a Dragon curve and Newton's cradle to a Ferris wheel and a Game of life) and Waves 90 (41 new solid 3D ones, such as Biplane, Bobsleigh, Klein Bottle, Pagoda and Hot Air Balloon). Needs a server restart for ticked lists of more than 300 shapes.

## 11 December 2026

- **Waves gets a Control Panel too.** Waves' page of the visualiser menu has a Control Panel page and window like Flow's: Shape, Colour Scheme, Palette, Base Colour, Style, Scene Behind and Lines, each Any, None or one of its own.
- **Each part changes on its own clock.** Settings › Flow and Waves › Timing sets how often the shape, motion, colours, particles and scene change, each on its own. A part you pick by hand now comes in quickly instead of slowly.
- **Saved Looks In Turn.** Flow and Waves can show each look kept in Saved Lists in turn, for 1 to 10 minutes each (Settings › Flow or Waves › Timing).
- **Flow's In The Club mood.** Quick shapes, strobing colours and laser lights.
- **Sound Sensitivity, names and your own words.** Settings › Visualisers › General has Sound Sensitivity (how strongly the visualisers react), Show Names As They Change (each part named for a moment) and Words Over The Visualiser, such as Happy Birthday, on the TV too.
- **Save A Picture.** The visualiser menu saves a picture of the visualiser as it is now.
- **Flow's Control Panel in the menu too.** Flow's page of the visualiser menu now has a Control Panel page with the same choices as the window: Second Shape, Motion, Two Motions, Colours, Colour Bend, Particles, Light Layer, Background and Mood, each with Any, None where it can be turned off, and its choices A to Z. Open As Window at its top still opens the window.
- **Theme Shapes is one setting now.** Whether a theme uses only its own shapes, mixes them with the usual ones, or leaves the usual ones is now a single choice for Flow and Waves together, in Settings › Themes and above the theme list on the Theme page in the visualiser menu. Whatever you'd picked in Flow's settings carries over.
- **Waves: shapes change by morphing, no more spinning or beat flicker.** When Waves moves to a shape with its own view (the masks, logos, tunnels and models), the shape now turns to face you while its points flow into it, instead of the whole picture swinging round to a new camera angle. The camera's own drift is slower and no longer twists on each beat, the tunnels sway instead of rolling round and round, and the music reaches the mesh eased, so a beat no longer lights the whole front edge for a frame.
- **Flow Control Panel, and no more washed-out screens.** Flow's page of the visualiser menu ends in Control Panel: a small window over the picture (full screen too) with a row for each part (shape, second shape, motion, Two Motions, colours, colour bend, particles, light layer, background, mood) to pick one, step through them, or Hold the one showing. Settings › Flow has matching Which… rows. The moving crosshairs are Command & Conquer's only now, and when a kaleidoscope over a big shape starts filling the screen near white, Flow fades and dims it back down. Not yet tried on a real phone or TV.
- **Visualisers start somewhere new.** Flow now opens on a random shape, motion and colours instead of always the same ring; Waves' camera starts from a random angle; and Vaporwave, Psalms and Thunderstorm, when taking turns, start on a random scene or picture (from your ticked ones, if any) rather than always the first. Not yet tried on a real phone or TV.
- **Calmer Flow and Waves.** Flow's jolt on each beat, which shook a screen full of pattern, now eases in and is a third as strong (Flash On The Beat's Off takes it away). Waves' scenes behind no longer blink on every beat: they swell with the music, the colours swing less on a beat, and Window Panes and Synapses no longer flicker. Waves no longer spins everything round many times when it changes shape after it's been playing a while. Flow's Radar and Crosshairs now come up only with the Command & Conquer theme, and the Windmill only with Zelda's. Not yet tried on a real phone or TV.
- **Fixes from the 11 December check: playlists.** A playlist brought in from one service can no longer be ticked To Plex again once another service keeps that Plex playlist in step; the two undid each other's songs. One like that already set up is skipped each night with a note saying which service to change. Changing a playlist from an out-of-date page is refused with "reload it" rather than going ahead unchecked. Needs a server restart.
- **Fixes: matching songs.** Importing and syncing no longer take a different song for a sure match when titles are in Japanese, Cyrillic or other non-Latin letters, and songs with such titles are now found at all. "Alone With You" is no longer taken for "Alone": a "with" only counts as a guest when it names someone. Part 1 is no longer taken for Part 2, nor one guest's version for another's when your library knows that guest. An imported line with no artist and no length is shown for review instead of being matched on its title alone. Find Duplicates no longer groups two songs with the same title on different albums whose lengths are far apart. Checked against the whole library: no song matches worse than before. Needs a server restart.
- **Fixes: selecting songs.** Ticks stay on the same songs when the playlist changes under them (Undo, a sync, another device). Ticks stay on the right copy when a song is in a playlist twice, and queue ticks survive earlier songs being trimmed. Songs ticked but then hidden by Find are no longer acted on: the bar says how many are hidden, and Remove says they stay in. On Android, Back while selecting ends the selection instead of leaving the page.
- **Fixes: downloads.** A YouTube Music download never replaces a song already in your library whose name differs only in capital letters, keeps going if its progress file can't be saved for a moment, and a stuck one is really stopped after 15 minutes. Download Releases no longer fetches an album again when you have both the album and its single, and a release that failed every try says "Failed in Tidarr", not "Downloaded before". Adding a Tidal or YouTube Music song that has to download first shows it under "Waiting for Download" straight away. Needs a server restart.
- **Fixes: Pay Back on Tidal.** A song Tidal starts late, after it was given up on, is paused straight away, and Tidal never goes on playing songs by itself after StormAmp stops. When your phone loses signal for a minute mid-song, Tidal carries on from where it paused instead of starting the song again. If Tidal's page couldn't be reached when the PC started, it's opened again for the next song. Signing in to Tidal in its window is no longer interrupted when a song starts. The player starts itself again if its browser stops or it gets stuck, picking the song up where you are, and leaves the keyboard's media keys alone. The server part needs a restart; the rest comes with the next server installer.
- **Fixes: Identify Song.** It opens faster (each song's library copy is remembered), allows at most 6 songs a minute each, says so when Shazam is turning StormAmp away, and takes 25 seconds at most. Closing it while the microphone question is showing turns the microphone off at once, and the Android app can use the microphone when the server address was typed with :443. Needs a server restart; the Android part needs the next app.
- **Fixes: year videos.** On 1 December they wait for the library after a restart, try again anyone whose video failed (up to the 3rd), and Make Everyone's Now no longer stops the 1 December run. A new video is no longer lost when the old one is open on another device. The video stops playing when its window is closed, and "Your video is ready" is no longer missed when another window was open. Needs a server restart.
- **Settings › Genres: Put Back.** Each removal is recorded, and Put Back puts the last removed genre back on its albums and artists (anything Plex wouldn't take can be tried again). Their Artists Too now only takes a genre off an artist when none of their albums keeps it, and says how many kept it. Needs a server restart.
- **Fixes: the visualisers.** The visualiser menu no longer re-reads the whole Visualiser Settings page every 2 seconds while Now Playing is open, so phones don't hitch. Flow's and Waves' saved looks are kept properly across two devices, and Back to the Defaults keeps them. Waves' moving scenes and title are drawn more smoothly on older phones and TVs. Waves' Light Backgrounds switch works. Reset All in the menu also puts back each visualiser's drop-downs (Mood, Background, Lines and the rest). The plain colours show on the older Samsung TV instead of black.
- **Fixes: the TV and Chromecast.** Previous works on the first press under a music video; a song that won't play no longer also skips the next one; a video that fails part way carries on from where it got to; opening the visualiser from your phone over a video closes the video first; Stop from your phone closes the visualiser; Back from Now Playing returns to the list you were in; songs play again sooner after the TV has slept a long time; a video stuck at its end moves on. On a Chromecast, sending a new queue while songs were being added no longer stops it being topped up.
- **Fixes: privacy and safety.** When someone's access to the Plex server ends, what they were allowed to do goes too, so sharing the library again doesn't give it back by itself. Party guests are sent only the song and whether it's playing. A shared playlist lowered from Edit to Read can't come back if the shares file is lost. A very long library search (a pasted paragraph) answers in a second or two instead of holding the server up. Needs a server restart.
- **Fixes: books, read-along, music videos, Dolby Atmos.** One book you can no longer see doesn't stop My Books opening; "marked finished" goes with a sign-out. A damaged EPUB isn't downloaded again every time, and read-along keeps going after a save problem. Music videos by artists whose names aren't in Latin letters go into their own folder, a hand-picked move waits while the file is still being written, and a move cut short is finished next time. If a drive's Recycle Bin is off or too small, the Atmos original is kept 30 days in .atmos-originals, and an album still arriving waits until all of it is there. Needs a server restart.
- **Fixes: import and backups.** Playlist files saved as UTF-16 ("Unicode" in Notepad) import properly. A backup whose song title starts with a quote mark no longer hides the songs after it. One playlist that can't be backed up no longer stops that person's others; it's named in Settings › Playlist Backups. A settings file saved with a byte order mark is read instead of being set aside as damaged. Needs a server restart.
- **Fixes: the apps.** The watch fetches a long song again when its download breaks off, instead of keeping it cut short. Phone Playlists started from Android Auto or the watch no longer play the wrong songs after a change of Plex server. Shuffle Settings treat a tag with a stray invisible character the same on every player. Home Assistant forgets a browser tab's player a day after the tab is closed. Shutting Windows down stops the StormAmp service cleanly, and the Windows app reads a busy playlists file again rather than taking it as empty. These come with the next phone, watch, Windows app and server installer.
- **Menu labels in Title Case:** Open In Your Library, Download This Song, Download the Album, Go to the Album, Remove From This Playlist, Get Info, Start Radio, Mark Finished, Find Song On…, Play Your Library's Copy, Play Tidal's Version.

## 10 December 2026

- **Every other G-Force and WhiteCap idea, with no double-ups.** Flow has 34 more usual shapes (Bearings, Round Spectrogram, Snake, Circle Dance, Clashing Sticks, Corona, Crosshairs, Crosshatch, Frost Tree, Dot Grid, Flower Of Life, Jacob's Ladder, Lattice, Pyramid, Two Tetrahedra, Sun And Moon, Morphing Polygon, Orbiting Rods, String Of Pearls, Planets, Paint Splats, Popping Circles, Punch Card, Rays Of Light, Cherry Blossom, Sea Surface, Sliding Squares, Stepped Waves, Spring Ball, Square Wheel, Stairway, Triskele, Brick Road, Pillars). Waves has 10 more (The Wall, Three Blades, Octagon Shield, Eye, Pyramid, Spiral Staircase, Raindrop, Hourglass, Goblet, Spinning Top) and 14 more scenes (Armillary Rings, Floating Boxes, Wire Mountains, Neutrons, Paisley, Window Panes, Spark Shower, Spider Legs, Hanging Strands, Synapses, Twisting Bands, Heat Haze, Clouds, Seaweed). Shapes that were too like ones already there were swapped: Waves' Hexagon Tunnel (Linkin Park has one), Drum, Ripple Pool, Hurricane, Star Prism and Cinquefoil Knot are now Comet, Crater, Fission, Spotlight, Pendulum and Bottle; Flow's Flames (too like Doom's Hellfire) is now Peacock, and Crosses is now Turning X's. Not yet tried on a real phone or TV.
- **Many more Flow and Waves shapes, and more Waves scenes.** After a deeper look at G-Force's and WhiteCap's shapes and scenes (our own drawings, nothing copied): Flow has 21 more usual shapes (Cube, Octahedron, Icosahedron, Wire Donut, Vesica Piscis, Tri-Lobe, Jellyfish, Ripple Pool, Butterfly, Harmonograph, Sunflower, Morphing Flower, String Art, Arcs, Crosses, Sierpinski Triangle, Flames, Crown, Star Polygons, Wind Tunnel, Moiré Rings). Waves has 12 more (Cube, Hexagon Tunnel, Jellyfish, Ripple Pool, Drum, Tri-Lobe, Seashell, Flame, Hurricane, Star Prism, Crown, Cinquefoil Knot) and 12 more scenes behind (Gears, Starfield, City At Night, Reeds, Threads, Tie-Dye, Hypno Spiral, Eclipse, Scanlines, Spots, Energy Lines, Falling Petals). Not yet tried on a real phone or TV.
- **Clearer colour names.** In Settings and the visualiser menu, Waves' Colours is now Colour Scheme and Flow's Colours is now Colour Mode, so neither is mixed up with the Colour (palette) row.
- **Visualiser Settings inside each visualiser's page, and no Thunderstorm pictures in Flow or Waves.** A visualiser's drop-downs (Style, Scene, Lines, Mood, Background...) are now listed straight in its own page of the visualiser menu, after its shapes or scenes, each opening its choices; Bars gets a page for its own. Thunderstorm's pictures no longer drift through Flow or show behind Waves, and those two settings are gone.
- **Flow: gentler beat flash, and backgrounds that aren't always black.** Each beat used to brighten the whole picture in one frame, sometimes like a strobe. Now it eases in, never more than three times a second, and the colours no longer whip round on big beats. The new Flash On The Beat setting has Off, Gentle and Strong. Two Motions At Once no longer flicks between the two motions; it slowly swaps. The new Background setting, after G-Force's colour maps that start on a colour, has Glow, Deep Colour, Sky, Black, or Any, which changes with the colours. Both are in the visualiser menu's Settings too. Not yet tried on a real phone or TV.
- **Visualiser settings in the visualiser menu.** The menu now has a Settings row for the visualiser showing, with its drop-down choices from Settings › Visualisers (for Waves: Colours, Base Colour, Style, Scene, Lines and the rest; for Flow: Motion, Mood, Title Size and so on), each a page of its choices, ticked where it's set. They're the same lists as Settings', so the two always match. Its shape, picture or scene and its Colour stay as their own rows above. Not yet tried on a real phone or TV.
- **Waves: moving scenes, twelve new shapes, flying cameras and more.** Ideas taken from WhiteCap, all StormAmp's own. Behind the waves there's now a moving scene that changes now and then: a floor grid, spectrum bars, a ring of bars, curtains, stained glass, rings, tiles, plasma, warp speed, rain, an aurora, turning sectors, bubbles, embers, or one of your Thunderstorm pictures (Settings › Visualisers › Waves › Scene Behind). Twelve new shapes: Race Track, Canyon, Ripples, Dome, Smoke Rings, Double Helix, Wormhole, Lotus, Trefoil Knot, Square Tunnel, Radar and Spikes; on the race track the camera rides round, and it flies down the canyon, the wormhole and the square tunnel. Now and then the camera swoops in closer and rolls (Flying Cameras). The mesh can be drawn as fewer lines, across or along only, dots, or dots and lines, and its lines get thicker where the music's loud. Seven new colour schemes: Ember Trail, White Peaks, Bands, Old Monitor, Pastels, Two Colours and Ink On Paper (dark lines on a light background, with Light Backgrounds on). Styles (Fire, Club, Lava Lamp, Race Track, Under The Sea) lean the colours, scenes and shapes one way for a minute or two. The song's title and cover now come in on Waves too, once each play, with one of six effects. Music Speed sets how fast the music travels back through the mesh. And Saved Lists in the visualiser menu keep a Waves look (its colours, scene, lines and style), as they do Flow's. Not yet tried on a real phone or TV.
- **Identify Song in the car.** On Android it was listening through the car's (or a Bluetooth headset's) hands-free microphone when one was connected, which is made for calls and takes the music out, so nothing was named. It now uses the phone's own microphone, as Shazam's app does, and if it ever can't, a song it couldn't name says which microphone it heard through. Not yet tried in the car.
- **Android: music no longer stopped by the car after Identify Song.** After Identify Song had used the microphone, the Android app could keep asking for the car's Bluetooth phone-call link. From then on, each time it played, the car took it for a call and stopped the music within half a second, in Android Auto and on the phone, until the phone was restarted (closing the app didn't help). The app now gives that link up each time it plays. Needs the new Android app. Not yet tried in the car.
- **Flow's scenes aren't always in the middle.** With each new motion, Flow now often puts its middle somewhere else: to one side, above or below, in a corner, or wandering slowly, and the usual shapes go there with it. About two scenes in five stay in the middle. A theme's own shapes (KISS faces, logos and the rest) still keep to the middle. Turn it off with Off-Centre Scenes in Settings › Visualisers › Flow. Shows once the app or page is reloaded. Not yet tried on a real phone, the TV or the Windows app.
- **Flow takes in the rest of G-Force.** Three more title effects (Square Shatter, Beam and Flare); seven more ways a second motion can share the picture (boxes, diamonds, a donut, a strip, a cone, and flicking on and off all over or in rings); light layers now and then (beams sweeping in, lightning, a starfield, dots over a turning sphere); sixteen more particles (an explosion, paint splatters, popping circles, snakes, spinners, a typhoon, a sea, planets lining up, a moon and sun, a dot grid, crosshairs and more); twelve more shapes (Spectrum Bars, Round Spectrum, Corridor, Disco Ball, Voice Print, Turning Bars, Hourglass, Cylinder, Eye, Windmill, Ellipses, Interlace); fourteen more palettes, among them four light ones with dark lines and three with dark gaps; and two more Moods, Infernal and Voltage. Your Thunderstorm pictures can drift through as the cover does (Pictures Drift Through). New settings in Settings › Visualisers › Flow: Light Layers, Light Backgrounds, How Often Two Motions, Particles Stay, Line Thickness and Title Size. In the visualiser menu, Flow's Saved Lists now keep a look: **Save This Look As…** keeps the shapes ticked with the motion and colours showing and the Mood, and picking it shows that look again. Shows once the app or page is reloaded. Not yet tried on a real phone, the TV or the Windows app.
- **Flow gets more like G-Force.** Flow now has twelve new kinds of motion (tiles, mosaic rings, a fractal, stepped rings, sand, a floor, a sphere, a waterfall and fountain, splitting, a many-sliced kaleidoscope and crossed swirls), and the usual ones come up a little different each time. Now and then a second motion runs in part of the picture, small particles come and go (meteors, fireflies, raindrops, spinning solids, a comet, a fern, birds and more), the colours bend a different way through the picture, and the song's cover drifts faintly through the trails once its title has gone. There are nine new usual shapes (Gears, Spirograph, Spectrum Walls, Record, Aurora Curtains, Radar, Tornado, Dodecahedron and Metatron's Cube) and four new title effects (Shatter, Fold, Swell and Unfurl). Settings › Visualisers › Flow has a new **Mood** (Any, Calm, Intense, Kaleidoscope, Fractal or Space) and a switch for each of the new parts. KISS faces and theme shapes are still never bent or mirrored. Shows once the app or page is reloaded. Not yet tried on a real phone, the TV or the Windows app.
- **The Control / Bring Here strip stays while you play.** The strip above the player that says what's playing on another of your devices, with **Control** and **Bring Here**, used to vanish as soon as you pressed Play on this one, though the other kept playing. It now stays, so the other device is still a tap away, and a new **✕** at its end puts it away until that device stops or another one starts. Shows once the app or page is reloaded. Not yet tried on a real phone.
- **Maze stays the right way up with the Doom theme.** Walking into the pair of arrows turns the maze upside down, which looked wrong behind the Doom status bar and pistol. While the Doom bar shows there are no arrows and no flips, and a maze that was already upside down turns back. Without the Doom theme, Upside-Down Flips works as before. Shows once the app or page is reloaded.
- **Guide and What's New stay in the app too.** On phones, the iPhone web app and the Android app, Settings' Guide and What's New used to leave StormAmp the way the Dashboard did, and coming back started the app again. They now open as a full-screen panel over the app (and over Settings, when opened from there), with **Close** (or Esc, or Android's Back) taking you back to where you were; links between the guide's pages open in the same panel. On a computer they still open in a tab of their own. Not yet tried on a real phone.
- **A Select All box in the playlist's header.** On a computer, the tick box at the top of a playlist's song list ticks every song in it at once (only the ones showing, if you've filtered it); a dash shows when only some are ticked, and clicking it when they all are unticks them. Reload to get it. Not yet tried in the Windows app.
- **Song numbers fit on phones.** In a big playlist on a phone, the song numbers were cut off at the list's edge, so 1390 showed as 390. The number column now widens to fit the playlist's longest number. Computers are unchanged. Not yet tried on a real phone.
- **Identify Song names more songs.** It was turning away right answers that Shazam was a little less sure of, saying "Couldn't name that one" when the Shazam app could. Those are now asked about again with the first and last parts of the recording, and kept when both agree. It also listens for 12 seconds now (Shazam's own length) instead of 10. Tested with songs from your library played with added room noise; not yet tried with a real microphone.
- **Dashboard no longer restarts the app.** On phones, the iPhone web app and the Android app, the Dashboard (Activity › Quick Settings, or Settings) used to leave StormAmp for a page of its own, and coming back opened the app again from the start: your place, and on an iPhone or in a browser what was playing, were lost. It now opens as a full-screen panel over the app, with **Close** (or Android's Back) to return to just where you were. On a computer it still opens in a tab of its own. Not yet tried on a real phone.
- **Mine or Everyone in Activity.** As the server's owner you can switch Activity between **Mine** (only what's yours: your playing, syncs, downloads and so on) and **Everyone** (as before, with whose each is). The button's count follows it, and each device remembers your choice. Everyone else only ever sees their own, as before. Not yet tried on a real phone.
- **A tidier header.** The top row now keeps just the search, **Activity** and Settings, on phones and computers alike. The favourite playlist (now **Play** and its name), What's This Song? (now called **Identify Song**) and Party have moved into a **Quick Settings** section at the top of the Activity menu, with what's going on listed under it. The owner also gets a **Dashboard** button in Quick Settings. On phones Settings is a little gear at the right of the Quick Settings heading, so their top row is just the search and Activity. Not yet tried on a real phone.

## 9 December 2026

- **What's This Song?** A new microphone button in the header listens for about 10 seconds and names the song playing nearby, using Shazam through your StormAmp server. Then you can play it or add it to a playlist if it's in your library, or Search Everywhere to find it On Tidal (Get From Tidal) or On YouTube Music. Each person turns it on for themselves, and what they find goes in their own Recognised list, which they can clear. The recording isn't kept anywhere; only a fingerprint of it goes to Shazam. It's not an official Shazam service, so it may stop working for a while if Shazam changes things. Works in browsers on the secure address (iPhone included), the Windows app and the Android app (once it's updated: it asks for the microphone the first time you tap Listen); not on the TV. Not yet tried with a real microphone or real songs.
- **Follow covers YouTube Music too.** Following an artist now tells you about their new releases on YouTube Music as well as Tidal, in Library › Following, Activity and the Android app's notifications. Tidal comes first: a release on both shows as Tidal's, and one YouTube Music had first switches to Tidal's once Tidal has it. An artist Tidal hasn't got can now be followed (by their name, on YouTube Music), and anyone allowed YouTube Music but not Tidal gets Follow on On YouTube Music's heading. YouTube Music gives only a release's year, so it's news when it first turns up and is from this year (or last year, early in a year). Needs a server restart. Not yet tried with real YouTube Music or Tidal, or on a real phone.
- **Follow is back on artist pages.** Since On Tidal on a library artist's page started folded (4 December), its Follow button only showed once On Tidal was opened, so it looked gone. Follow now sits on the On Tidal heading while it's folded too: an artist you already follow shows ★ Following, and pressing Follow looks them up on Tidal then (On Tidal stays folded). Not yet tried on a real phone or with real Tidal.
- **Add to Playlist: Download Anyway.** Adding a Tidal or YouTube Music song (or an album or artist) to a playlist that already has your library's copy of it used to just say it's already there, with no way to get the service's version (an album's song you only have as its single, say). The message now has **Download Anyway** (or **Download N Anyway**), which downloads them as the usual Download does, asking first about any downloaded before. Songs whose copy is from that same album aren't offered, so you don't get a second copy. Not yet tried with real Tidal or YouTube Music.
- **Incomplete albums on an artist's page.** On Tidal and On YouTube Music on a library artist's page now also list, under Incomplete in Plex, the albums and EPs you have only some of the songs of, saying "you have 4 of 5" (a deluxe edition's extra songs don't count against the standard one you have). Download Releases now takes an album you have only part of as one to download (it took half as enough). Needs a server restart. Not yet tried with real Tidal or YouTube Music.
- **Download Releases gets the album, not the single.** Having a song's single no longer counts as having the album it's on (the album was left out when it shared the single's name): an album counts as yours only if you have at least half its songs. And a single or EP whose songs are all on an album you're getting or already have is now left out ("On <album>"), so you get the album's version once instead of a double up. Remixes, live and acoustic versions still count as their own. Needs a server restart. Not yet tried with real Tidal.
- **Download Releases shows it's working.** After Download, nothing showed for the few seconds it takes to queue everything, so pressing it again could start a second one, which then said "Nothing to download" as an error. Now "Queuing… in Tidarr" shows straight away and the button says Queuing… until it's done, and a second try for the same artist is told the releases are already in Tidarr. Needs a server restart. Not yet tried with real Tidarr.
- **Download Releases' window holds still.** Ticking a choice used to blank the list while Tidal was asked again, so the window shrank and jumped under your finger, and the list scrolled inside a window that scrolled too. The list now stays (greyed) until the new one is ready, the window keeps its size, only the list scrolls, and quick ticks ask Tidal once. Not yet tried on a real phone or with real Tidal.

## 8 December 2026

- **The services page's playlists in groups.** The Playlists list on the Tidal, YouTube Music and Spotify pages is now split into On Plex, On Tidal (or YouTube Music, or Spotify), Plex Smart Playlists, and Synced With Another Service, the synced ones first in each. The filter box still searches them all. Not yet tried on a real phone or the Windows app.
- **The services page keeps its place when you change how a playlist syncs.** Choosing To Tidal, To Plex, Both Ways or Not Synced in the Playlists list used to jump the page back to the top and clear the filter box. The list now stays on screen while it updates, then stays on the playlists you were looking at, with your filter still in place. Not yet tried on a real phone or the Windows app.
- **Copy a Plex playlist to more than one service.** Any Plex playlist can now be copied **To** Tidal, YouTube Music and Spotify at once, each copy kept in step on its own, including one that's Both Ways with another service or brought in from one (it used to be greyed out under Synced With Another Service). Those still sit under Synced With Another Service, now offering just Not Synced and To the service: only one service can bring songs into a Plex playlist (To Plex or Both Ways), as two would undo each other. Needs a server restart. Not yet tried with your real Tidal, YouTube Music or Spotify.
- **Crop a playlist's picture, or use one of its artists'.** In Poster & Blurb (Edit Mode, or the playlist's picture beside its name), a picture you choose now opens in a square first, as Plex shows playlist posters: drag it to move it, and zoom with the slider, the mouse wheel or two fingers (the slider goes from the whole picture, with black either side, to 8 times closer), then **Use This Crop**; Save sends the cropped picture. **Adjust Current Picture** does the same with the playlist's picture now in Plex (or, once you've chosen one, that one again from the start, where you left it). Under the buttons are the pictures Plex has of the playlist's artists, the ones with the most songs first: tap one to crop it and use it. Needs a server restart. Not yet tried on a real phone or the Windows app, or with your real Plex.
- **Search in a window beside the page, on a computer.** Typing in the search box at the top while on a playlist, the Playlists page, Books or Services now shows the library's results in a window on the right, leaving the page as it is (it used to jump to the Library tab). Clearing the box or its ✕ closes it; the Library tab still shows its search on its own page, and phones are as before. The window, and Edit Mode's Add tracks window, have **Open Full Page** at the top: it opens the Library page with the same search (or the artist or album the window was on); the tab you were on still brings back its page. Not yet tried in the Windows app or with real Tidal or YouTube Music results.
- **Add a whole artist to a playlist.** An artist's page in your library now has **Add to Playlist…**: all their songs from their own releases (not Appears On), each once, in the usual window. Tidal's artist page and the On Tidal part of a library artist's page have one too: it asks which releases first (Albums, EPs & Singles, Other Releases; Dolby Atmos editions are left out), then adds every song on them in order, each once: the ones you have straight away, the rest downloaded with Tidarr first. The On YouTube Music part of a library artist's page has one for what it shows there, downloaded with yt-dlp. Not yet tried with real Tidal, Tidarr or YouTube Music, or on a real phone.
- **Tick boxes on every song, on a computer.** With a mouse, each song's row in playlists, albums, search and the queue now has a little tick box at its start, always shown, as Windows Explorer's can: click one to tick it and start selecting several songs, Shift-click another to tick the ones between. On a phone a long press still starts it. Not yet tried in the Windows app.
- **Select several songs at once.** On a phone, press and hold a song; on a computer, Ctrl-click or Shift-click it, or use **Select** on a playlist's page or in any song's ⋮. Then tap more songs (Shift-click for a run of them, **Select All** for every one shown). A bar at the bottom says how many and does them all at once: Play Next, Add to Queue, Add/Remove From Playlist, Remove From This Playlist (asked first, with Undo), Download to the device (in the apps), Get From Tidal and Get From YouTube Music. In the queue it's Play Next, Remove From Queue and Add/Remove From Playlist. It works on playlists, albums, search (your library, Tidal and YouTube Music), Made for You, On This Phone and the queue. When some of the songs can't have something done to them (a Tidal song you haven't got can't play here, say), the rest are done and it says how many were left out. Not on the TVs. Not yet tried on a real phone, the Android app, the Windows app or an iPhone, nor with real Tidal, Tidarr or YouTube Music downloads.
- **Your library's albums show their songs in place too.** Tapping an album in the library, on an artist's page or in search now shows its songs right under it, as Tidal's and YouTube Music's do: play from any of them (on through the album) or use their ⋮, and tap the album again to hide them. Its page is **Go to Album Page**, first in the album's ⋮. In Edit Mode, tapping an album still opens it. Not yet tried on a real phone or the Windows app.
- **Tidal and YouTube Music albums: their songs in place, their own page, and a ⋮.** In the search, on Tidal's pages and on a library artist's page, tapping a Tidal or YouTube Music album now shows its songs right there under it (tap again to hide them; Tidal's used to open a page instead). Each has a **⋮**: Go to Album Page, Show Songs Here, Add to Playlist…, Download Album, Open in Tidal or YouTube Music, and for Tidal Play, Shuffle and Go to the artist. YouTube Music albums now have a page of their own too, with Add to Playlist…, ⬇ Download Album and Open in YouTube Music. YouTube Music's download buttons now match Tidal's (⬇ Album on a row), and its songs have a ⋮ too. **Add to Playlist…** works for YouTube Music albums the same way as Tidal's: the songs you have go straight in, the rest download with yt-dlp first, in the album's order. Not yet tried with real Tidal, Tidarr or YouTube Music, or on a real phone.
- **Add a Tidal album to a playlist.** A Tidal album's page now has **Add to Playlist…** beside its details, the same window as a Tidal song's. Every song goes in, in the album's order: the ones you have go straight in, and the rest are downloaded with Tidarr first and wait on the playlist's page until they're in your library, as a single Tidal song does. Songs already in the playlist stay where they are. If you have the whole album, it's the usual window for your own copies. Not yet tried with real Tidal or Tidarr, or on a real phone.
- **Pay Back on Tidal: the album's next song.** When Tidal went on to the next song on an album by itself, and that was the song you played next, it could fail with "The song didn't start on Tidal", most likely because the Tidal player was watching the wrong one of the page's two players. It now watches the one that's playing, or the one that played last. When a song still doesn't start, the message now says what Tidal's page was doing (the song it was on, stopped or playing, and where), so the cause can be found. Needs the latest StormAmp Server installed. Not yet tried with real Tidal.
- **Add an album to a playlist from its ⋮.** An album's ⋮ menu in the library, on an artist's page and in search now has Add/Remove From Playlist… (Add to Playlist… while offline), the same window as a song's, with all the album's songs in track order. Songs already in a playlist are skipped, as with songs. Not yet tried on a real phone or the Windows app.

## 7 December 2026

- **Pay Back on Tidal: the same song played again, and a quicker Show Tidal Window.** Playing a song again straight after it played (going back to it, say) failed on Tidal with "no play button", as Tidal's page shows no play button for the song it's on: it now plays it again from the start. Show Tidal Window now opens the window at once, even while a song is starting on Tidal (it could take half a minute). Needs the latest StormAmp Server installed. Not yet tried with real Tidal.
- **Pay Back on Tidal plays along more reliably.** A song ending on Tidal just as the next began was taken for you playing Tidal on another device, which stopped Pay Back on Tidal for 2 hours (most of today's plays were missed that way). Tidal now has to stay stopped for about 8 seconds before it counts, and the next song only counts as started once Tidal is really playing it. When Tidal's page doesn't show a song's play button, the player now loads the song's page afresh and tries once more, instead of giving up. Needs the latest StormAmp Server installed. Not yet tried with real Tidal.
- **Tidal and YouTube Music under your albums on an artist's page.** On a library artist's page, On Tidal and On YouTube Music now come after the artist's albums in your library instead of above them. Each starts folded, and then stays the way you left it: open one and it's open on every artist's page, fold it and it stays folded (each device remembers its own). Not yet tried on a real phone or the Windows app.
- **Everyone's year video on 1 December.** Each year on 1 December, StormAmp makes the year so far as a video for everyone who's played at least 20 songs that year through Plex or StormAmp, one at a time from midnight, and at 9 am tells each person theirs is ready (phones and the Windows app with Year videos switched on). Theirs is kept in Library › Made for You › the year › Share as a Video. If the server's off on the 1st, it does it when it's back, up to the 3rd. The owner can switch it off, see how it went, or Make Everyone's Now in Settings › StormAmp › Year Videos For Everyone. Needs a server restart. Not yet tried with real phones.
- **No Top Genres in year videos.** Your year's video no longer has a Top Genres slide, and your year's page no longer shows Top Genres. Videos made with it show as out of date: Make a New One gives you one without it. Settings › StormAmp › Genres stays, for taking a genre off albums in Plex. Needs a server restart.
- **Take a genre off albums.** Settings › StormAmp › Genres (the owner only) lists every genre Plex has on your albums, with how many albums each. Tap one to see its albums, untick any that should keep it, and Remove takes that genre off the rest in Plex (and off their artists too, if you leave Their Artists Too ticked). Their other genres stay, and each album's genres are locked so Plex doesn't put it back when it refreshes them. Needs a server restart. Not yet tried on your real Plex.
- **Top Genres in your year, and a shorter opening.** Your year's video now has a Top Genres slide (your five most-played genres, from the genres your albums have in Plex), and its opening slide is 7 seconds instead of 10. Your year's page shows Top Genres too, once a video has read the genres from Plex (read again at most once a day). Videos made before show as out of date: Make a New One gives you the new one. Needs a server restart.
- **The StormAmp logo in year videos.** Your year's video now opens and closes with StormAmp's own logo, centred at the top of the first and last slides, instead of the word STORMAMP appearing at the end. Videos made before show as out of date: Make a New One gives you one with the logo. Needs a server restart.
- **Year videos: 10 seconds a slide, and Make a New One.** Each slide of your year's video now stays on screen for 10 seconds (about a minute and a half in all; it takes a minute or so to make). The video you made is kept and shown each time you open Share as a Video, with when it was made. Once your numbers have changed it says so, and **Make a New One** makes it again with today's numbers (the one you have stays until the new one's ready). Videos made before today show as out of date, so you can remake them with the longer slides. Needs a server restart.
- **Year videos are made in the background.** You can close the box while your year's video is being made: StormAmp tells you when it's ready. The page shows a note with Show (even after a reload), and phones and the Windows app get a notification, with Year videos as their own switch in Settings › Notifications. The notification on phones needs the next Android app update, and in the Windows app the next Windows app update. Needs a server restart. Not yet tried on a real phone or the Windows app.
- **Share your year as a video.** On your year's page (Library › Made for You › a year), **Share as a Video** sits next to Share as a Picture. The StormAmp server makes a half-minute, story-shaped video of your year: your minutes counting up, your top artist and songs, your top album, your biggest month and busiest day, your first song of the year and a summary at the end, with a piece of your top song playing under it. It's an MP4, which phones and apps take. Everyone gets their own, from their own plays, for any year, so far for this one. It takes about half a minute to make. Then Share… opens the share sheet (iPhone and browsers that can) and Save Video downloads it. In the Android app, Share… and Save Video (to Movies/StormAmp) need the next app update. Needs a server restart. Not yet tried on a real phone or the Windows app.
- **New-release alerts have a Dismiss button.** The note that pops up when artists you follow have new releases used to come back every time StormAmp opened until you looked at Following. It now has **Dismiss** next to Show: either one stops it popping up again for those releases, on all your devices (they still show as New in Library › Following). A release found later pops up once as before. Needs a server restart. Not yet tried on a real phone or the Windows app.
- **Download an artist's releases.** On an artist's Tidal page, and under On Tidal on their library page, **Download Releases** opens a box to download their releases with Tidarr: All Releases, or Studio Albums Only (never live albums; tick Include Singles, Include EPs or Include Compilations to take those too), and Skip Acoustic with either. A title that only starts or ends with "Live" (Live After Death, Long Live) is decided by its songs on Tidal. It lists what will be downloaded, and what's left out and why (already in your library, already in Tidarr, downloaded before), before you press Download. For anyone allowed to download with Tidarr. Needs a server restart. Not yet tried with a real Tidarr download.
- **Pay Back on Tidal: Check on Last.fm.** Link Last.fm in Tidal's own settings, then type your Last.fm username in Settings › Music Services › Pay Back on Tidal (with a Last.fm API key in Information Providers). Each play in Played on Tidal Lately then shows ✓ Seen on Last.fm, Not Seen, Too Short to Count or Waiting, with a count for the last 7 days, so you can see your plays really reached Tidal. StormAmp only reads your Last.fm; it never sends plays there. The list of plays now lasts over restarts (14 days). Needs a server restart. Not yet tried with a real Last.fm account.
- **Pay Back on Tidal: Live Check.** Every 10 seconds StormAmp now checks that Tidal's own player is really playing your song (its clock moving, on the right song). If it isn't, Settings shows Not Playing on Tidal and why, the song is tried once more, and then your phone is told (Tell Me When It Stops, on unless you turn it off; at most one every 10 minutes, and once a day for being signed out of Tidal). Your Plays Lately shows how long Tidal really played each song ("3:10 of 3:20 on Tidal"), Reported to Tidal when Tidal's page sent its play report, and the last 7 days' share. What Tidal's Page Sent lists only where it sent things and whether they went through, never what. Needs the latest StormAmp Server installed; the phone notification also needs the latest app. Not yet tried with real Tidal.
- **The Tidal window no longer pops up when the server restarts.** Pay Back on Tidal's window on the StormAmp PC now only shows when you press Show Tidal Window, and each server restart starts a fresh Tidal player (hidden). Needs the latest StormAmp Server installed.

## 5 December 2026

- **Play Favourite always at the top on phones.** The button that plays your favourite playlist, shuffled, is now in the top bar beside the search on every page, so it stays in view however far you scroll a list. On narrow phones it used to sit beside Filter playlists (and the Library's search) instead, and went with the page. Not yet tried on a real phone.
- **Searches and find boxes stay when you switch tabs.** Search the library, go to Services (or Playlists, or Books) and back to Library, and your search, its results and how far down you were are still there, even when you started the search from another tab. The Find box on a playlist (yours or a Tidal, YouTube Music or Spotify one) keeps what you typed too, and a refresh brings it back. Typing in the top search while the Playlists page fills the window now shows the results (they used to be drawn out of sight). Tapping the tab you're already on still clears it and goes to its front page.
- **Maze: demons and the status bar with the Doom theme.** While the Doom theme is on (with its Shapes switch on), the odd Cyberdemon, Mancubus and Cacodemon stand in the corridors, the same pictures Vaporwave uses, and the status bar and pistol sit over the bottom of the picture, the pistol bobbing a little with the walk. The face looks one way, then the other, every few seconds. Nothing else about Maze changes with themes. Shows once the app or page is reloaded. Not yet seen on a real phone or TV.
- **New visualiser: Maze.** Our own take on the old first-person 3D maze screensavers. The camera walks by itself through a random maze, turning at corners and dead ends until it finds the way out, then a new maze begins. Five looks drawn in code take turns (Brick, Hedge, Stone, Tile, Wood), or pick one under Maze in the visualiser menu. The light swells gently on the beat, the walk is a little quicker when the music is louder, and floating gems, stars, orbs, rings and notes pulse with the music. Walking into the pair of arrows turns the maze upside down. While a theme is on, one maze takes the theme's colours and the next keeps its own (Colours: Both, By The Theme, Own Colours or a palette). Its settings: Walls, Colours, Speed, Maze Size, Light On The Beat, Floating Objects, Upside-Down Flips and Overhead Map (a small map in the corner, off to start with). It works on TVs too. Shows once the app or page is reloaded. Not yet seen on a real phone or TV.
- **Remove Lyrics.** Wrong lyrics on a song? Under the lyrics in Now Playing there's now Remove Lyrics beside Find New Lyrics. It takes them off that song for everyone, and the same ones are never fetched again. Nothing in Plex or in the music file is changed. A song they were removed from shows Put Lyrics Back (the same ones return) and Look For Lyrics Again (looks online for different ones). Needs a server restart, then reload the page. Not yet tried on a phone, TV or the Windows app.
- **Pay Back on Tidal waits when you play Tidal elsewhere.** Tidal plays in one place at a time, so when you start Tidal on another device it now stays off Tidal, even for your next StormAmp songs, until the Resume After time you set there has passed (2 hours unless you change it; it then takes Tidal back with your next song) or you press Resume Now (in Settings › Music Services › Pay Back on Tidal, or Resume Pay Back on Tidal in the tray menu). Before, every new song took Tidal back from your other device. And listening in two places in StormAmp at once no longer swaps Tidal between them every few seconds: the one that started last keeps it. Needs the latest StormAmp Server installed. Not yet tried with real Tidal on another device.
- **Pay Back on Tidal keeps up when a player's play reports stop.** If a player keeps playing but stops sending its play reports (seen today in the Windows app), Tidal now follows that player's Play On status instead, so it doesn't stop after 40 seconds. Needs a server restart. Not yet seen working with a real stuck player.
- **Show Tidal Window in the tray menu.** On the StormAmp PC, right-click the tray icon and choose Show Tidal Window to bring up Pay Back on Tidal's player, as the button in Settings does. If Pay Back on Tidal is off it says so. Needs the latest StormAmp Server installed.
- **Pay Back on Tidal: Stand-Ins** (off unless you turn it on). A song Tidal hasn't got, or whose match is waiting in Review, can now play one of the same artist's songs on Tidal instead: one from the same album if Tidal has it, otherwise a different one of their popular songs each time. Only when Tidal has just one artist by that name, and never for a song you skipped on the Tidal page. Settings › Music Services › Pay Back on Tidal shows which song stood in. Needs a server restart. Not yet tried with real Tidal.
- **Pay Back on Tidal** (new; off unless you turn it on). Songs you downloaded with Tidarr don't count as Tidal streams, so the artist isn't paid when you play them. Turn this on in Settings › Music Services and, while you play a library song in StormAmp, the same song plays on Tidal at the same time, on your own Tidal account, in a hidden Tidal player on the StormAmp PC with the sound off. It pauses, skips and stops with you, never plays on past the song, and only plays songs matched to Tidal. Show Tidal Window opens it on the PC to sign in to Tidal once. Needs the latest StormAmp Server installed (it adds the player to the PC) and a server restart. Not yet tried with real Tidal.
- **Yu-Gi-Oh!, and more Thunderstorm pictures.** Yu-Gi-Oh! is a new theme under Anime, with gold and violet motes and a Duel Monsters card that rises and turns over on the beat, and seven pictures: Yugi and Slifer, Kaiba and Obelisk, Marik and Ra, Joey and Red-Eyes, Kaiba and the Blue-Eyes, Yugi and the Dark Magician, and Yugi and the Magician Trio. The 08th MS Team joins the Gundam pictures, and Akira's bike slide is a new picture of its own, listed under Anime in Thunderstorm's pictures (it has no theme). The three Blade Runner pictures are now listed under Movies the same way, and Singapore, Kowloon Walled City, New York City and the Eiffel Tower under Real World Locations. Three Death Note pictures (L Beneath the Storm, Light and Ryuk, and Ryuk at Sunset) are new under Anime too, with no theme, each with a Christmas version. And Luna joins the standard pictures twice: Luna by the Harbour, looking up at the storm over a harbour town at night, and Luna on the Garden Path, both with Christmas versions. Each has a Christmas version, and the theme flyers go behind what stands in each one's sky. Not yet tried on a real phone or TV.
- **Fixes from a second look at the latest changes.** A new song whose music video had to be converted by Plex could be left paused: it now plays. In the Windows app, downloads kept under an earlier server address are no longer deleted after the first download at a new one. In Download Missing, a song Tidarr finished days ago that still isn't in your library is no longer shown as on its way. Check Each Drive no longer counts a connection left over from an earlier drive as this drive's.
- **Play Phone Songs On Other Devices: tightened up.** Leave It On… now lets the other device carry on with the phone's songs until it stops (six hours at most, while the phone app is running) instead of cutting them off. Only Directly now works only to the StormAmp app on another Android phone or tablet: a browser or TV page could never fetch from the phone, so those songs failed; they're now left out and it says so. A phone song on a long list on repeat no longer stops working the fourth time it goes through the server. Songs are lent only to a device that has this update (one still open from before is left out until it's reloaded), and the server hides a lent song's name itself whatever a device reports. The app lends only real songs from the phone's music list or your chosen music folders.
- **A TV icon for songs with music videos.** In your playlists, the library's search, album pages, Up Next, Made for You's mixes, Recently Downloaded, parties and the Tidal and YouTube Music results (for songs you have), a song that has a music video now shows a small TV at the end of its title. It's only a sign: tapping the row does what it always did. Needs a server restart. Not on the TVs or in Android Auto, and not yet tried on a real phone or the Windows app.
- **A new song's music video starts cleanly.** Going on to a song that has a video (with videos showing in Now Playing), the song used to start, stop, and the video then jump in a moment late. The song now waits, silent, until the video is ready, and the video plays from its beginning. If the video isn't ready within 8 seconds the song plays and the video joins in when it can, as before. Not yet tried on a real phone, the Windows app or the Android app.
- **Whole Scene shows the whole picture on wide screens.** On a PC monitor or a TV, Thunderstorm's Whole Scene and Fill Screen used to give exactly the same picture, so the switch in Adjust Picture (the picture button by the visualiser's name, and in full screen) looked like it did nothing. Whole Scene now shows the entire picture there, top to bottom, with a blurred copy at its sides; Fill Screen fills the screen and crops the top and bottom as before. Where the screen is nearly the picture's shape, both still fill it. Whole Scene is the usual setting, so Thunderstorm on a wide screen now looks like this unless you pick Fill Screen. Pictures you had already moved or zoomed on a wide screen may sit differently: Reset in Adjust Picture puts one back.
- **Full screen stays for music videos.** In Now Playing, the full-screen button at the top used to vanish while a music video played in the cover's square. It now stays, and pressing it takes the video to full screen; leaving full screen (the same button, or Esc) brings you back to Now Playing. A tap on the video now pauses or plays it, small or full screen (on a phone in full screen, the first tap shows the controls and the next one pauses); it used to open a bigger view in between: that view is gone wherever there's real full screen, and is kept only where there isn't (an iPhone), with its ✕ to go back. Not yet tried on a real phone, the Windows app or a TV.
- **Tick a whole group in the Theme menu.** In the visualiser menu's Theme list, Anime, Bands, Books, Games, Holidays, Movies and Religion now have their own tick box too: tick Anime and every Anime theme is mixed in at once, untick it and they all go (a dash shows when only some are ticked). Tapping the name still opens it. Not yet tried on a real phone or TV.
- **Tick a whole sub-category in the visualiser menu.** Anime, Bands, Games, Standard and the other sub-categories under Flow, Waves and Thunderstorm now have their own tick box: tick Anime and every Anime picture or shape is ticked at once (a dash shows when only some are). Tapping the name still just opens it, and theme rows now work the same way: the name opens, the box ticks. Not yet tried on a real phone or TV.

- **Play Phone Songs On Other Devices** (new; off unless you turn it on). Songs stored on your Android phone can now play on your other StormAmp devices while the phone is playing there (Play On…). Settings › Local Music has three choices, each saying what goes where: Off; Only Directly (the sound goes straight from the phone over your home Wi-Fi, to StormAmp's Android apps); or Directly When Possible, Otherwise Through The Server (works everywhere: the phone uploads the song when the other device asks, and the server deletes its copy afterwards). The song's title, artist and album pass through the server either way. Needs a server restart and the next phone app version. Not yet tried on real devices.

## 4 December 2026

- **Fixes from the 4 December check of the whole app** (the list is in `audit-2026-12-04.md`). The server ones need a server restart; the phone and Windows ones come with the next app versions.
- **Phone songs stay on the phone.** With the phone playing on another device (Play On…), choosing On This Phone songs in the car or on the watch sent their names and file addresses to the server. They're now left out, and if nothing else is left the car says "Songs on this phone can't play on another device".
- **The visualiser works again on the 2019 Samsung TV.** Newer code had crept into the files the TV page loads; it's rewritten the old way, and the test now reads every file the TV loads.
- **Visualiser settings keep saving** however many Thunderstorm pictures you've framed (they stopped, silently, at the 61st), and a save StormAmp turns down now says so. Saved Lists and picture framings made on one device are no longer wiped by another device left open.
- **Sync: no second copy of a playlist.** When YouTube Music or Spotify lists your playlists short one night, a copy is no longer taken as deleted and made again: only the service saying so itself counts; otherwise that playlist is left until the next sync.
- **Sync: changing direction is safe through a restart.** A restart during "merge first" left the playlist syncing Both Ways for good with Sync Now stuck; it now goes back to the one-way sync it was and says why. No other sync can start partway through a direction change.
- **Downloads.** Download fetches again by itself only what the library surely hasn't got; when something of that name by that artist is there (perhaps yours under another name) it asks first. Download Missing sends every song, not just the first 200, and no longer counts Dolby Atmos songs it left out as on their way. Tidal being down no longer says "That's a Dolby Atmos edition".
- **Dolby Atmos made stereo.** An album still arriving waits until all of it has landed, so its one loudness is measured from the whole album. The "made from Atmos" tag no longer drops off after 300 more conversions.
- **"You have it" on Tidal albums** no longer counts a different album as yours because its name starts the same and ends with an edition in brackets ("Greatest Hits: Volume 2 (Deluxe Edition)" isn't "Greatest Hits").
- **Playing.** A song that can't play because Plex is away or the connection is lost now waits instead of skipping through the queue, and three songs in a row that won't play stop the player where it is. A player being controlled from a phone keeps sending its queue on long lists. Crossfade on an iPhone or iPad no longer cuts the end off each song (there's no fade there).
- **Add to Playlist.** Enter in "Find a playlist" no longer cancels your ticks; the open playlist refreshes after a Tidal or YouTube Music song is added; the message says what happened in each playlist. Undo after removing one of two copies of a song puts it back.
- **Settings saved during a blip** are no longer sent again later over newer ones (a pin undone at the next start).
- **Windows app: changing the server address no longer deletes your downloads.** They're left alone, and show again under the address they were kept with.
- **TV.** Android TV's Back closes the visualiser or a music video first. The last song's video no longer loops for ever with Repeat off. Driving a TV's visualiser from the menu doesn't pop a message or restart Flow or Waves at each tick. Repeat set from the phone goes round the list.
- **Visualiser.** With it left on, starting the app no longer builds Flow, Waves or Pipes before Now Playing is opened. Two things ticked with one hidden shows just the other. A Thunderstorm picture that failed to load is tried again, and its picture is freed when you leave for another visualiser. Esc in the visualiser window closes the dialog on top first.
- **Playlist watch.** Choosing another Plex server clears what was kept for the old one's playlists. Put Back is refused for a playlist brought back from a service (its sync would take the song out again).
- **Privacy and sign-in.** A playlist shared with you no longer shows its owner's play counts and ratings. Permissions set before someone's first sign-in can't be taken through a display name. Wrong PINs sent all at once can't get past the limit. Plex's own error text is shown to the owner only.
- **Phone app (next version).** Check Each Drive doesn't warn when Android Auto connected a moment before the car was noticed, or is connected now. The home address is used again after signing out and in (Windows app too). Settings no longer says "Installing…" after just leaving the app; one notification per update; the installed update's file is removed. The home-screen widget shows the cover on any home screen app.
- **Windows app (next version).** An update no longer sticks on "HTTP 416"; with Show On Discord off the app doesn't ask the server for a cover link for each song.
- **Album pages don't count a single's copy.** On a Tidal album's page, a song you had only on its single (Western Space Grunge's "Sad In Carolina", say) was ticked as yours, so the album's copy couldn't be downloaded. Now a song is ticked only when your copy is on that album; otherwise it shows Download and says where yours is. A song you have on a single of its own also says so under its name: "You have the single version", or "You also have the single version" when you have the album's copy as well. Needs a server restart.
- **Refresh comes back to where you were.** Refreshing StormAmp (the browser's reload, the app's Refresh button, or the reload after an update) used to land on the start page. It now reopens the page you were on: a playlist, an album or artist, a search and its results, Made for You, On This Phone, Books, a service's page or one of its playlists, and Settings on the tab you had open, scrolled to where you were. Each browser tab comes back to its own page. The Android, Windows and iPhone home-screen apps also come back to it when they restart, if you were in the app within the last ten minutes; later than that they open at the start page as before. If the page has gone since (a deleted playlist, say), or someone else is signed in, you get the start page. Not yet tried in the Android or Windows app or on an iPhone.
- **Tells you if a download came in Dolby Atmos.** The "Tidal downloads finished" notification now ends with "stereo" or "Dolby Atmos (12 songs, being made stereo)". And a fresh Atmos album is labelled Dolby Atmos on every song straight away, not just the one Plex looked at first. Needs a server restart.
- **Download Again for songs Tidarr still lists.** Pressing Download on something Tidarr had finished (and still lists, until its list is cleared) said "Already in Tidarr's queue" and did nothing, even when the files had since been deleted. It now says it was downloaded before and offers Download Again, and when you press Download it also looks in your library: if the song or album isn't there any more, it's just downloaded again without asking (unless it was downloaded under an hour ago, in case Plex hasn't read it in yet). Needs a server restart.
- **A tidier Tidarr page.** Settings › Tidarr is now in three sections that fold away (Connection, Music Videos, Dolby Atmos), each with one line on what it's for and the longer explanation under More, and Disconnect Tidarr set apart at the bottom. The songs made stereo from Atmos are a proper scrolling list: each song's name, artist and album, when, and how far it was raised; songs that couldn't be converted are listed apart with the reason. Both lists fold away (Made Stereo Lately starts folded), and scrolling carries on past them.
- **Settings in tabs.** Settings is now in tabs, one for each part, A to Z, instead of one long list; each device remembers the last one open. Search Settings finds single settings in every tab, the choices in their lists, and settings inside Visualisers, Themes and Notifications, with Go To to open that window at the setting. Check For Updates now stays at the bottom of Settings whatever tab is showing. Not yet tried in the Android or Windows app or on an iPhone.
- **Converted Atmos songs as loud as the rest.** Atmos music is mixed far quieter than stereo releases, so songs StormAmp made stereo from Atmos came out very quiet. Settings › Tidarr › Dolby Atmos now raises them: as loud as stereo releases (the default, with a gentle limiter on the few peaks that would go over), only as far as the peaks allow, or as they come. Each album gets one boost, so its songs keep their balance. Needs a server restart; songs already converted stay as they are.
- **Dolby Atmos downloads are a permission of their own.** Settings › People has a new Tidal tick, Download Dolby Atmos, off for everyone but you. Without it, a person can't download Tidal's Atmos-only editions: their Download buttons are hidden and the server refuses them. Releases that have stereo as well download in stereo for anyone. Needs a server restart.
- **YouTube Music on your artists' pages.** Under On Tidal, a library artist's page now has On YouTube Music: their songs and albums on YouTube Music that aren't in your Plex library, with how many you have, and the usual Preview, Playlist and Download buttons. It starts folded and YouTube Music isn't asked until you open it. Needs a server restart.
- **Atmos songs tagged.** Songs in your library that are Dolby Atmos files show a purple Dolby Atmos tag, and songs StormAmp made stereo from Atmos an outlined Atmos one, in song lists, on album pages and on the player. Needs a server restart; songs already there get it the next time the library is read from Plex.
- **Matriarchy: Queen Edition on artist pages.** On Tidal on an artist's page no longer lists an album you have just because Plex names it with a colon ("Matriarchy: Queen Edition"). A release you haven't got that has a Dolby Atmos edition now shows that edition in the Atmos section too. Needs a server restart.
- **Songs Plex drops from playlists.** When a song leaves your Plex library, Plex quietly takes it out of your playlists. StormAmp now keeps watch (every 2 hours) and lists those songs under Activity › Dropped by Plex, with a message when there are new ones. Once the library has the same song again (a re-download, say), Put Back puts it where it was. Songs you take out yourself aren't listed. Needs a server restart; the first check only takes a copy to compare with. Not yet tried with real drops.
- **Tidal and YouTube Music start folded.** In the library's search, On Tidal and On YouTube Music now start folded, and On Tidal on your artists' pages folds the same way. Tidal and YouTube Music aren't asked until you open one, and each device remembers what you opened.
- **Dolby Atmos editions on their own.** Wherever Tidal results are shown (search, Tidal artist pages, On Tidal on your artists' pages and Following's new releases), Tidal's separate Dolby Atmos editions and their songs are now in a Dolby Atmos section at the end, instead of mixed in with the rest. Following marks new releases this way from its next check. Releases in stereo that also have Atmos stay where they were, with their Dolby Atmos tag.
- **Albums Plex names with a colon count as yours.** An album Plex calls "Matriarchy: Queen Edition" now shows as yours when Tidal or YouTube Music lists it as "Matriarchy (Queen Edition)" or plain "Matriarchy". Before, it was shown as one you didn't have. Needs a server restart.
- **Add to Playlist waits for Done.** Ticking and unticking playlists in the Add/Remove From Playlist list no longer changes them straight away: Done makes every change at once and Cancel leaves them all as they were. New playlists and the Tidal, YouTube Music, Spotify and phone playlists you pick there are also only added on Done. Not yet tried on a real phone.
- **Add to Playlist has an icon.** The Add to Playlist buttons on album pages, mixes, On This Phone and the song rows in search (+ Playlist) now show a playlist-with-a-plus icon; on a phone the song rows show just the icon. Not yet seen on a real phone.
- **One Add to Playlist list for every song.** A Tidal or YouTube Music song you don't have yet now opens the same tick list as your own songs, instead of a separate drop-down. Pressing Download and then adding the same song never downloads it twice: it waits for the download already going, and the message now says that in plain words. Needs a server restart. Not yet tried on a real phone.
- **New Gundam pictures.** Char and the Red Zaku and Amuro and the Gundam now stand out under the open sky instead of in the hangar, each with a Christmas version, and the theme's flyers and lightning follow the new skylines. Not yet tried on a real phone or TV.
- **Planes and dragons across Thunderstorm's sky.** With a theme on, Top Gun's jets, the Silversun Pickups plane, Halloween's bats and Fourth Wing's dragons now fly across each picture's open sky and pass behind its mountains, buildings and towers, the way they do on Vaporwave, instead of over the whole picture. Each picture's sky was traced by hand; on pictures with little sky they keep to the strip there is. Fourth Wing's dragons now also pass behind Vaporwave's skylines. Not yet tried on a real phone or TV.
- **Anime themes.** A new Anime group in the theme menus and Settings › Themes holds Dragon Ball Z (moved from Movies) and two new themes: Code Geass, with red and violet motes and the Geass sigil flaring on the beat, and Gundam, with twinkling motes and a pink beam shot streaking across on the beat. Code Geass shows Damocles, Guren vs Lancelot and two new pictures, Gawain and Zero on the Gawain (each with a Christmas version); Gundam shows two new pictures, Char and the Red Zaku and Amuro and the Gundam. New Christmas versions of Guren vs Lancelot and Blade Runner 2. Not yet tried on a real phone or TV.

## 3 December 2026

- **Seven more Thunderstorm pictures.** Two more Freddy vs Jason pictures (with the Freddy vs Jason theme and Halloween), three Blade Runner cities, and Code Geass's Damocles Fortress and Guren vs Lancelot, each with a Christmas version. Not yet tried on a real phone or TV.
- **Shuffle while taking turns.** Thunderstorm's pictures and Vaporwave's and Psalms' scenes now take turns in a random order instead of the same order every time. Each one comes up once before any comes again, and never the same one twice in a row. It's on unless you turn it off: in the visualiser menu under Take Turns › Shuffle, or in Settings › Visualisers. In the menu's window, clicking a row's arrow now just opens it, so you can get to Shuffle without picking Take Turns and losing your ticks. Not yet tried on a real phone or TV.

- **The visualiser menu as a window, in columns.** On a computer, an open Fold or a tablet, Open As Window at the bottom of the visualiser menu shows it as a big window with every level in a column side by side, opened at the visualiser that's showing, so ticking pictures, scenes and shapes is easier. Clicking a name opens its column; only the tick box ticks. It stays open while you change things, and opens that way next time until you pick Small Menu. On a touch screen its rows are bigger, for a finger. Not yet tried in the Windows app or on a real Fold or tablet.

- **A Freddy vs Jason theme, and four cities in Thunderstorm.** Freddy vs Jason is a new theme under Movies: embers rising and Freddy's claw slashing across on the beat, with two Freddy vs Jason pictures in Thunderstorm, which also show with Halloween. Kowloon Walled City, Bangkok, New York City and the Eiffel Tower join the Thunderstorm pictures. Each new picture has a Christmas version. Not yet tried on a real phone or TV.
- **Visualiser themes for audiobooks.** A book playing in Books now brings its theme just like a song: by its title, its series or its author, so a Harry Potter book brings Harry Potter, and any book of The Empyrean series brings Fourth Wing. The visualiser menu's theme picks work while a book plays too. This shows wherever the visualiser shows books (a computer's browser, the Windows app, the Android app); the iPhone and the TVs still have no visualiser for books. Needs a server restart for the series matching. Not yet tried with a real book.
- **A Fourth Wing theme, and Singapore in Thunderstorm.** Fourth Wing is a new theme in its own group, Books: dragons gliding across the sky and violet lightning on the beat, with its dragons as its Thunderstorm picture, and on while music named for the books plays. Singapore (Marina Bay at night) is a new Thunderstorm picture. Both pictures have Christmas versions. Not yet tried on a real phone or TV.
- **Scene Duration for Vaporwave and Psalms.** Like Thunderstorm's Picture Duration, Settings › Visualisers › Vaporwave and Psalms each have a Scene Duration, from 30 seconds to 30 minutes (3 minutes unless you change it), for when their scenes take turns. Not yet tried on a real phone or TV.

- **Choose how long each Thunderstorm picture shows.** Settings › Visualisers › Thunderstorm has a new Picture Duration setting, from 30 seconds to 30 minutes (3 minutes, as before, unless you change it), for when the pictures take turns. Not yet tried on a real phone or TV.

- **Tap a scene's name to see it.** In the visualiser menu, tapping a shape's, picture's or scene's name now shows it straight away without ticking it. If it isn't ticked, it shows for one turn and then the ticked ones carry on. Tapping a ticked one's name brings it on now. The tick box itself is what adds or removes it from the ones taking turns. Not yet tried on a real phone or TV.

- **Share your year as a picture.** Library › Made for You › Your Year in Music has a Share as a Picture button: your minutes, top artist, top five artists and songs, and month by month, with the StormAmp logo, as a tall Story picture or a Square one, to share or save. It is drawn on your device; nothing is sent until you share it. In the Android app, Share… and Save Picture need the newest app version. Not yet tried on a real phone.
- **Six more Command & Conquer pictures in Thunderstorm.** Twin Juggernauts, Mammoth Mk. II, Apocalypse Tanks, Paratrooper Invasion, Kirov Airships and the Hand of Nod, each with a Christmas version, take turns with the other C&C pictures while that theme is on. Not yet tried on a real phone or TV.
- **Picture and scene names when arrowing.** Stepping through Thunderstorm's pictures or Vaporwave's and Psalms' scenes with the arrows now shows each one's name for a moment (with the look too, like "Neon City: Clock Town (Zelda)"), as Flow's and Waves' shapes already did. Not yet tried on a real phone or TV.

- **Thunderstorm's snow no longer pops in and out.** The number of flakes changes gently with the music, and flakes fade in and out instead of appearing and vanishing. The faint snow in the distance no longer jumps about when the wind gusts. Not yet tried on a real PC, phone or TV.

- **Select All in the visualiser menu.** Each visualiser's list has a Select All row that ticks every shape, picture or scene so they all take turns. Standard and each group (Bands, Games and so on) have their own Select All. Tap it again to untick them all. Not yet tried on a real phone or TV.

- **The iPhone app reloading itself.** Saving a long hi-res song ahead of time (228 MB) crashed Safari's storage, which then tried again every minute until the page reloaded. On an iPhone or iPad songs are now saved in small pieces as they download, so even big ones save without needing the whole song in memory; only songs over 400 MB stream instead, and a song whose saving fails isn't tried again until the app is reopened. Thunderstorm also lets go of pictures it's no longer showing, so taking turns doesn't build up memory.

- **Games and Movies apart.** The visualiser menu and Settings › Themes now have separate Games and Movies groups instead of Games and Films. Movies has Star Wars, Marvel, Harry Potter, Top Gun, Dragon Ball Z and Power Rangers, and Shooting Stars (a song) moved to Bands. Not yet tried on a real phone or TV.

- **Nine more Thunderstorm pictures, and a new Termina.** Stark Mansion (Marvel), Grove Street (Grand Theft Auto), Red Alert 2's Psychic Dominator, Weather Control Device and Nuclear Missile Silo and a Tiberium Field (Command & Conquer), each with a Christmas version, show with their themes; Whoville and Mount Crumpit join the Christmas scenes. Termina is now the one with the clock as in the game, and the old one, with the moon's face on the clock, is Termina (Variant) in the Zelda pictures. Not yet tried on a real phone or TV.
- **Clock Town garlands at Christmas.** In Vaporwave's Neon City, Clock Town now has evergreen garlands with twinkling fairy lights across the clock tower and the market shops and stalls, as well as the snow and lights on its rooftops. Not yet tried on a real phone or TV.

- **A Harry Potter theme.** Floating Great Hall candles with flickering flames, and gold sparks on the beat, in deep red and gold. It comes on with the films' and games' music. Thunderstorm's Hogwarts picture is now its own, in a Harry Potter page under Movies. Not yet tried on a real phone or TV.

- **Standard and Australia in the visualiser menu.** In Flow, Waves and Thunderstorm, the usual shapes and pictures are now in their own Standard page, next to the theme groups. Australia Day's shapes and pictures are in an Australia page under a new Real World Locations menu, no longer under Holidays. Not yet tried on a real phone or TV.

- **Stark Tower and four more Christmas pictures in Thunderstorm.** Stark Tower over a stormy New York is a new picture, shown with the Marvel theme (with a Christmas version too). Christmas Street, Christmas Market, Christmas Plaza and Christmas Rink are new Christmas scenes that take turns with the North Pole while the Christmas theme is on, or pick any of them any time. Not yet tried on a real phone or TV.

## 2 December 2026

- **A moving KISS Stage in Thunderstorm.** The KISS picture (and its Christmas version) is now the animated one: fireworks bursting over the castle and fire shooting up from the stage. Not yet tried on a real phone or TV.
- **A new Christmas Gold Coast in Thunderstorm.** The Gold Coast's Christmas version is the new animated one, its waves moving just as in the GIF. Not yet tried on a real phone or TV.
- **New Deftones and Three Days Grace stages in Thunderstorm.** Both pictures (and their Christmas versions) are the new ones, with the lightning striking the stage rigs, never the bands. Not yet tried on a real phone or TV.
- **A new Linkin Park Stage in Thunderstorm.** The Linkin Park picture (and its Christmas version) is the new one of the band playing under the lighting rig, with the lightning striking the rig's towers and floodlights. Not yet tried on a real phone or TV.
- **Future Trunks and a moving Gold Coast in Thunderstorm.** Future Trunks over his ruined city is a new Thunderstorm picture (with the Dragon Ball Z theme's, and a Christmas version), and the Gold Coast is the new animated picture, its waves rolling in on the beach. Not yet tried on a real phone or TV.
- **Tick more than one look of a Vaporwave scene.** Each scene's looks in the visualiser menu are tick boxes now: tick Clock Town and Power Rangers under Neon City and both take turns, the same as two scenes do, with the arrows going between them. Tapping a scene's name ticks it with its usual look, or unticks all its looks.
- **A Religion group for the Christian theme.** It's no longer under Games and Films: in the visualiser menu's Theme list, Flow's, Waves' and Thunderstorm's theme pages, and Settings › Themes it has its own Religion group, shown only with Christian Visualisers And Themes on.
- **The Grinch in Santa's sleigh on Sunset Drive.** At Christmas, the car you follow down the road is Santa's sleigh with the Grinch at the reins in Santa's hat and coat, seen from behind, with two reindeer galloping ahead (Mario's kart, Link's horse and the C&C tank stay in their looks). Not yet tried on a real phone or TV.
- **Great Ape Vegeta: right size on every device.** A device still holding his old picture drew him wrongly with the new one's measurements; he now comes out the same size with either.
- **Great Ape Vegeta: smoother, and his Santa hat fixed.** His picture is upscaled four times with a pixel-art smoother (xBR), so he looks cleaner on big screens in Neon City (Grid Mountains still draws him in its chunky pixel style). His Santa hat now sits on his head in every pose instead of over his face or floating above his hair.
- **Vaporwave at Christmas: no snow on the trees.** Sunset Drive's fir trees no longer have white tips.
- **Vaporwave at Christmas: hats fixed.** Shenron's Santa hat now sits on his head, and Goten's no longer grows when he and Trunks touch fingers.
- **Vaporwave at Christmas: fir trees on Sunset Drive.** Sunset Drive's palms become snowy fir trees with fairy lights and a star, and its skyline has snow on the roofs. The Santa hats are redrawn, and Pastel Sea's palms have a proper string of fairy lights wound round them. Not yet tried on a real phone or TV.
- **Christmas versions of Vaporwave's scenes.** At Christmas, Grid Mountains has snow on its peaks. Sunset Drive and Pastel Sea have a sleigh and reindeer crossing the sun now and then, and fairy lights on the palms (with baubles at the beach). Neon City has snow and fairy lights along its rooftops, Clock Town and the C&C bases included. Every character wears a Santa hat. It goes over whatever look is on, and follows Thunderstorm's Christmas Versions switch, which is now on Vaporwave's settings page too. Christmas is also a look you can pick for any scene in the visualiser menu. Not yet tried on a real phone or TV.
- **More Christmas shapes in Flow and Waves.** At Christmas, Flow and Waves now also show a stocking, a wreath, holly, mistletoe, a gingerbread man, a sleigh and a reindeer. Flow gets a ringing bell too, and Waves a Santa hat. In Waves they're solid, and the wreath is a full 3D ring. They're in the visualiser menu under Holidays › Christmas. Not yet tried on a real phone or TV.
- **Neon City's Windows setting: Like Bars is now called Audio Spectrum.** It works the same: the buildings' windows rise and fall with the music.
- **Visualisers in A to Z order, and Reset All in the visualiser menu.** The theme groups go A to Z too (Bands, Games and Films, Holidays), in the menu and in Settings › Themes, where the themes in each group are now alphabetical as well. The Colour, Palette, Shape, Scene and Picture lists in Settings › Visualisers, and its Edit Settings For list, go A to Z as well, like the menu's. The visualisers now go alphabetically (Bars, Fire, Flow and on to Waves) everywhere: the menu, Settings, tapping left or right on the picture, Next and Previous, and the TV's remote. Reset All, at the bottom of the menu, asks first, then puts only what that menu sets back to how it starts: the shapes, scenes and pictures picked or ticked, Vaporwave's looks, colours, and the theme back to Auto. Saved Lists and the rest of Settings › Visualisers stay as they are.
- **Tapping a visualiser's name in the menu starts it again.** Since the tick boxes came in earlier today, tapping the name did nothing; it now puts that visualiser up, and its arrow still opens its shapes or scenes.
- **Thunderstorm's theme pictures only under their theme.** In the visualiser menu, pictures like OoT Hyrule or the Command & Conquer bases were in Thunderstorm's main list as well as under their theme; now the main list has just its own pictures.
- **The visualiser menu's lists are in A to Z order.** Shapes, scenes, pictures, themes (and each theme's shapes), Vaporwave's looks, colours and Saved Lists now go alphabetically, with rows like Any Shape, Take Turns and By The Theme still at the top.
- **Tick shapes and scenes to take turns with them, and save the lists.** In the visualiser menu, Flow's and Waves' shapes, Thunderstorm's pictures and Vaporwave's and Psalms' scenes are now tick boxes. Tick one and it stays, as picking it did; tick more and the visualiser takes turns with just those, whatever theme is on, and the arrows go round them. A theme's row (KISS, Zelda and so on, and now Thunderstorm's theme pictures too) ticks all its shapes at once, and its arrow opens them to tick one by one. The one up now says Showing. Saved Lists, at the end of each visualiser's list, keeps what's ticked by a name, to tick again with one tap, save over or delete. This also fixes visualiser settings not being kept on the server since Thunderstorm's Adjust Picture came on 1 December, so they now reach your other devices again. Needs a server restart. Not yet tried on a real phone or TV.

## 1 December 2026

- **Flow and Waves: theme shapes in the visualiser menu.** Under Flow and Waves, after their usual shapes, are Holidays, Games and Films and Bands, each theme with a page of its own shapes (KISS's faces, Zelda's Triforce and so on). Pick one and it stays, whatever theme is on, as a usual shape does; the menu says which beside the visualiser, like "KISS: Demon". Waves can now hold one of its theme shapes too, and they're in Settings › Visualisers › Waves › Shape. Reload to get it. Not yet tried on a real phone or TV.

- **Swipe the visualiser menu down to close it.** On a phone, the visualiser menu follows your finger down and closes when you let go, from its top bar or from the list once that's scrolled to the top. A short, slow drag springs back. Reload to get it. Not yet tried on a real phone.

- **Tap the right of the visualiser for the next one, the left for the one before.** On Now Playing, a tap on the visualiser's right half goes on to the next visualiser, as every tap did before. A tap on its left half goes back to the one before, and to the cover from the first. Full screen is unchanged: a tap there still shows the song. Reload to get it. Not yet tried on a real phone.

- **In the visualiser menu on a phone, tapping a visualiser's name plays it.** To get to its scenes, shapes or pictures, tap the arrow on the right, which now has a line of its own. The same goes for a Vaporwave scene and its looks. Rows that only open a page, like Theme and Colour, open on any tap. Reload to get it. Not yet tried on a real phone.

- **A switch for the Christian visualisers and themes.** Settings › Visualisers has a new switch, Christian Visualisers And Themes, which is off unless turned on. While it's off, Psalms, the Christian theme, its Holy Light colours, Vaporwave's Christian look and Flow's Christian shapes don't show anywhere. It's each person's own setting, on for Josh. Reload the app (and the TV) to get it. Not yet tried on a real phone or TV.

- **The visualiser menu ticks the picture showing after the arrows.** After the arrows move Thunderstorm on to another picture (or Vaporwave or Psalms to another scene), the menu now ticks and names the one showing, not the one picked before. Picking one in the menu shows it, even the one picked before. Reload to get it. Not yet tried on a real phone.

- **A Grand Theft Auto theme.** On with the games' soundtracks and radio stations (Vice City, San Andreas, GTA V, Flash FM, Wave 103 and the like): Vice City's neon colours, pink and teal neon glowing up from the bottom, and the wanted level's five stars at the top right, one more lighting up on each strong beat and dropping off again in the quiet. Thunderstorm shows the Ocean View Hotel with it. It uses the usual Flow and Waves shapes for now. Reload to get it.

- **Blood Gulch in Thunderstorm.** A new Halo picture, with lightning on both bases' antennas, the canyon rims and the mesa, and a snowy Christmas version. It takes turns with the Halo Ring and Valhalla while the Halo theme is on.

- **Eight more Thunderstorm pictures.** Lake Hylia (the Zelda theme's), Isle Delfino (Mario's), Valhalla (Halo's), Brisbane and the Gold Coast (Australia's), the Ocean View Hotel and a seaside plaza (no theme of their own), and The Cross, shown only with Christian Visualisers And Themes on (it's the Christian theme's). Each has its own lightning spots and a Christmas version. Reload to get them.

- **Kakariko Graveyard in Thunderstorm.** A new picture, the graveyard's ivy-covered gate at night, with lightning striking the far trees, the cliff, the royal tombstone and the gate's top, and a snowy Christmas version with lights round the arch. It's the Zelda theme's too, with Ganon's Castle, the Hyrules and Termina. Reload to get it.

- **Ganon's Castle in Thunderstorm.** A new picture, Ganondorf's castle under a stormy purple sky, with lightning striking its spires, and a snowy Christmas version with a wreath on the gate. It's the Zelda theme's too, taking turns with OoT Hyrule, BotW Hyrule and Termina. Reload to get it.

- **Hogwarts in Thunderstorm.** A new picture, Hogwarts at night (no theme of its own, so pick it under Picture or let it take its turn), with lightning striking its spires, and a snowy Christmas version. Reload to get it.

- **New Cell Games Arena pictures in Thunderstorm.** Both the usual one and the Christmas one are redrawn, with the lightning striking the four spires' tips, the cliffs and the mountains. Reload to get them.

- **Thunderstorm's pictures fit phones better.** On the square cover and a phone held upright, each picture now shows the part it's of (the castle, the band, Vegeta, the haunted house) instead of just its middle, shrinking where it has to with a blurred copy round it, so the Cell Games Arena or a whole stage shows. Picture Fit in Thunderstorm's settings switches it to always fill the screen instead (Fill Screen), which crops the sides. While Thunderstorm shows, the picture button by the visualiser's name (and in full screen) opens Adjust Picture: Whole Scene or Fill Screen, and arrows and zoom to move the picture showing up, down, left and right and zoom in or out (hold a button to keep going). Each picture keeps its own, separately for upright, square and wide screens, so a phone's doesn't move the TV's; Reset puts that one back, and Reset All under Picture Adjustments in its settings puts every one back. Reload to get it. Not yet seen on a real phone.

- **Playback controls in the full-screen visualiser and big videos.** Tap the full-screen visualiser and, with its buttons, you now get the song's seek bar and Previous, Play / Pause and Next. A music video shown big has them under it, and in full screen they show over the video when you tap it, then fade away. Reload the app to get it. Not yet tried on a real phone, the Windows app or a real video.

- **The visualiser menu's tick follows the TV's arrows.** While you're controlling a TV or another browser, changing its visualiser with its own left and right arrows now moves the tick in your menu too, a second or two later. Reload the app and the TV to get it. Not yet tried on a real TV.

- **Phone updates go through Android's installer screen.** When a new version of the Android app is ready, Android asks "update this app?" and you tap Update (from the background, a notification opens that question), instead of StormAmp installing itself silently. Android Auto had been dropping StormAmp from the car after each silent update. It kept StormAmp in the car on the first drive after an update. If Android asks which app to use for the update, choose Package Installer: the update screens now say so. The TV still updates itself. If StormAmp ever turns an app away from its player, the server's log now says so.

- **Vaporwave's grid floor has no empty patches.** Grid Mountains' floor narrows to the horizon as it first did, and its squares now carry on out to both sides right up to the horizon, instead of leaving dark wedges crossed by flat lines. Sunset Drive's lines narrow to the horizon again too. Not yet seen on the real TV.

- **The visualiser menu drives the TV you're controlling.** While you're controlling a TV or another browser (Playing on …), the visualiser menu shows that one's visualiser, with "On" and its name at the top: picking a visualiser, scene, shape, picture, colour or theme changes it there, and Cover closes it. Changes in Settings › Visualisers are sent to it too. The menu also has a new Colour list for the visualiser showing, with By The Theme first. Not for the Android app's own player. Reload the app and the TV to get it. Not yet tried on a real TV, phone or the Windows app.

- **Fourteen more Thunderstorm pictures, and Christmas versions.** New pictures: Capsule Corp, Cell Games Arena, Namek and the Kai grasslands (with Vegeta, the Dragon Ball Z theme's, taking turns), Deftones Stage, Three Days Grace Stage, Halo Ring, Mushroom Kingdom, Green Hill Zone, Sims Suburb, the Power Rangers' Command Center, Uluru (Australia Day), a Haunted House (Halloween) and a Medieval Village (Age of Empires; no theme of its own). Each shows by itself while its theme is on, or pick it like the others. Twenty-six pictures (every one but the North Pole) also have a Christmas version, snowy with lights and Santa hats, shown instead while the Christmas theme is on, whether you picked it or a theme brought it (a KISS song at Christmas gets the festive KISS stage). Christmas Versions in Thunderstorm's settings turns them off. Reload to get it. Not yet seen on a real phone, the Windows app or the TVs.

- **Colours you pick for a visualiser stay, whatever theme is on.** Each visualiser's Colour (Flow's and Waves' Palette) now starts with By The Theme, the usual: the theme's colours while one's on, its own otherwise. Pick a colour and it stays through every theme, as picked shapes, scenes and pictures already do. Devices left on the usual colour move to By The Theme; a colour you'd picked before now stays put. Reload to get it. Not yet tried on a real phone, the Windows app or the TVs.

- **Pick any Thunderstorm picture while a theme is on.** A picture you pick for Thunderstorm now shows whatever theme is on, so you can have XP Bliss at Christmas. The usual is now By The Theme: the theme's own pictures (like the North Pole at Christmas) while it has some, otherwise the night mountains. Take Turns still goes round the theme's pictures while it has some. Devices left on the night mountains move to By The Theme. Reload to get it.

- **Vegeta for Thunderstorm, with the Dragon Ball Z theme.** A new picture, Vegeta under the storm clouds. Its lightning only flashes, lighting the clouds, with no bolts. Pick it like the others, or it shows by itself while the Dragon Ball Z theme is on (Theme Pictures turns that off).

- **The North Pole for Thunderstorm at Christmas.** A new picture, North Pole: Santa's toy workshop and village in the snow. While the Christmas theme is on, Thunderstorm shows it under the snowstorm; pick it like the others any time (then with rain and lightning, landing on the weathervane, the chimney, the roof and the trees). Theme Pictures turns the Christmas switch off.

- **A snowstorm on Thunderstorm at Christmas.** While the Christmas theme is on, Thunderstorm's rain turns to a snowstorm: snow blown sideways by the wind, heavier and windier as the music gets louder, with a white haze low down, and no lightning. Snow At Christmas in Thunderstorm's settings turns it back to rain.

- **Linkin Park on stage for Thunderstorm, with the Linkin Park theme; a newer KISS Stage picture.** A new picture, Linkin Park Stage: the band playing under fireworks, the lightning landing on the stage's towers, lights and banners. Pick it like the others, or it shows by itself while the Linkin Park theme is on (Theme Pictures turns that off). KISS Stage now uses the newer version of its picture.

- **KISS on stage for Thunderstorm, with the KISS theme.** A new picture, KISS Stage: the band playing under fireworks in front of the dark fortress, the lightning landing on the spires and the stage's towers and the tip of Ace's guitar. Pick it like the others, or it shows by itself while the KISS theme is on (Theme Pictures in Thunderstorm's settings turns that off).

- **A dark fortress for Thunderstorm, and the Doom theme uses it.** A new picture, Doom Fortress: a fortress of spires on a mountainside under storm clouds, with the lightning landing on its spire tips and the far peaks. Pick it like the others, or it shows by itself while the Doom theme is on (Theme Pictures in Thunderstorm's settings turns that off).

- **Thunderstorm follows the C&C and Zelda themes.** With the Command & Conquer theme on, Thunderstorm shows the three C&C bases in turn (Yuri, Allies, Soviet); with the Zelda theme on, OoT Hyrule, BotW Hyrule and Termina. The next-shape button goes round those three, and the picture you picked comes back when the theme ends. Turn it off with Theme Pictures in Thunderstorm's settings.

- **Turn the themes off from the visualiser menu.** Under Theme there's now No Theme, below Reset To Auto: it turns off the themes the songs and holidays have on, on that device, until Reset To Auto. Unticking the last ticked theme (Auto's too) does the same, instead of going back to Auto. Reload to get it. Not yet tried on a real phone or the Windows app.

- **Thunderstorm's lightning lands on the skyline on every picture.** A few bolts on the night mountains, OoT Hyrule, BotW Hyrule and Termina stopped a little above the mountains; they now land on the ridges and Death Mountain's rim, and two pairs of crossing bolts on the night mountains no longer cross. Reload to get it.

- **The theme menu shows what Auto has on.** On Auto, the themes the songs and holidays have on now are ticked in the visualiser menu and named beside Theme, like "Auto: Christmas". Ticking another one keeps those and adds it. Reload to get it.

- **Thunderstorm's lightning lands in the right places on the C&C pictures.** On the Yuri base most bolts stopped in the sky above the mountains; now they hit the peaks, the Psychic Tower, the grinder's spires and the antennas. On the Allies and Soviet bases the bolts onto the Prism Tower and the radar dome now come down from the clouds instead of starting inside the picture, and a few other landings were moved onto the mountains, a tower top and the statue. Reload to get it.

- **Mix themes from the visualiser menu.** Under Theme each theme now has a tick box, and the menu stays open so you can tick several. They're mixed: the first one ticked leads (Vaporwave's look and Flow's and Waves' own shapes), all their effects show together and their colours take turns a minute each. Reset To Auto at the top unticks them all and goes back to the songs and holidays. Ticked themes stay on that device only. Reload to get it. Not yet tried on a real phone or the Windows app.

- **Pick a Vaporwave scene's look from the visualiser menu.** Each Vaporwave scene now has its own level in the visualiser menu with every theme's look for it: Neon City as Clock Town or the C&C Soviet, Allies or Yuri base, Pastel Sea with the C&C carrier or dreadnought, Sunset Drive with the green or red Shenron, and the Doom, Mario, Power Rangers, Dragon Ball Z, Christian and Halo looks. The look shows in that scene only, whatever theme is on; the theme itself isn't changed. By The Theme goes back to the usual, and Plain shows no theme's look. Reload to get it. Not yet tried on a real phone, TV or the Windows app.

## 30 November 2026

- **Command & Conquer bases for Thunderstorm.** Three more pictures for the storm: Yuri's base, the Allied base and the Soviet base, picked the same way as the others (or in Take Turns). The lightning hits their mountains, the Psychic Tower, the Tesla coil, the statue, the Chronosphere and the Prism Tower. Reload to get it. Not yet tried on a real phone or TV.

- **More pictures for Thunderstorm.** The storm can now be over Hyrule Field with the castle and the ranch (OoT Hyrule), the Windows XP hill (XP Bliss), the ruined Hyrule (BotW Hyrule) or Termina, as well as the night mountains. Pick one under Thunderstorm in the visualiser menu or under Picture in its settings, or Take Turns for a new one every 3 minutes. The next and previous buttons, and the TV remote's up and down, step through them. The lightning lands on each picture's own mountains, castles and Clock Town's tower. Reload to get it. Not yet tried on a real phone or TV.

- **No Tiberium over Thunderstorm.** With the Command & Conquer theme on, Thunderstorm no longer has the green Tiberium crystals, their sparks or the laser over it; the other visualisers keep them. On the TVs too. Reload to get it.

- **Pick a visualiser's scene, or a theme, straight from the visualiser menu.** The drop-down beside the visualiser button is now a menu with levels. On a computer it opens sideways like the Windows Start menu (hover, or the arrow keys, Enter and Esc); on a phone it's a sheet with big rows, where a row with › slides in its own page, with Back at the top. Under Vaporwave and Psalms are their scenes, under Flow, Waves and the Oscilloscope their shapes, each with Take Turns or Any Shape to go back to changing. Under Theme are Auto and every theme, by Holidays, Games and Films, and Bands: one you pick stays on that device, over the song's and the holiday's, until you pick Auto. Themes you've set Off show greyed. Ticks show what's picked at every level. New scenes and themes appear in it by themselves. Reload to get it. Not yet tried on a real phone, iPhone or the Windows app.

- **Download the songs your library hasn't got, when a playlist comes into Plex from Tidal or YouTube Music.** The reverse of Upload Missing. On a playlist brought back to Plex, or synced Both Ways, songs marked ✗ (not in your library) have **Download**, and the page has **Download Missing**. YouTube Music's are downloaded from YouTube Music itself; Tidal's through Tidarr, as before. Once Plex has a song it goes into the playlist in its right place, and the line shows how many downloads are on the way. Songs already in your library, or marked ? to review, are never downloaded. It only happens when you press the button, and more than 25 at once asks you first. Only people already allowed to download can use it. Needs a server restart. Not yet tried with real downloads.

- **Vaporwave's grid floor narrows less.** The lines across Grid Mountains' floor and Sunset Drive's (and the road's dashes) now stay much more evenly spaced towards the horizon, only a little closer together far off. Reload to see it.

- **Vaporwave's neon grid is even on the TV.** Its lines across now sit on whole pixels, so none come out thicker or brighter than the rest when the TV stretches the picture to the screen (Grid Mountains and Sunset Drive, everywhere, not just the TV). Reload to see it. Not yet seen on the real TV.

- **On the TV, up and down change the visualiser's scene.** With the visualiser open, the remote's up and down buttons go to the next or previous scene (Vaporwave's scenes, Psalms, Flow's and Waves' shapes); left and right still change the visualiser. Reload the TV app to get it. Not yet tried on a real TV.

- **Vaporwave looks more of a piece.** In Grid Mountains the neon edge now sits right on the mountains' tops, on every screen size, the back range included. In Grid Mountains and Sunset Drive the themes' pictures (Bowser, the Megazord, Vegeta, Gotenks, Shenron, the Mammoth tank, Link and the rest) are lightly tinted to the sunset, hazier the further off they stand, with a soft rim of sunset above and pink grid below. The pictures themselves are unchanged. Reload to see it. Not yet seen on a real phone or TV.

- **An Android TV box is set up from your phone, like the Samsung TVs** (needs the next app version). On its first start it shows a code and a QR code: type the code in StormAmp on your phone, or scan it, and the box is signed in as you. No plex.tv/link code needed. The Samsung TVs' set-up screen also fits better on TVs that crop the edges of the picture.

- **StormAmp in the Car** (Android phone app, needs the next app version): Settings has an Android Auto section. If your car doesn't list StormAmp, **Show Me How…** gives the few steps in plain words, with a button that opens Android Auto's settings for you, and says to do them again if the car ever drops StormAmp.
- **StormAmp tells you when it's gone missing from the car** (Android phone app, needs the next app version). When your phone connects to Android Auto and StormAmp isn't picked up, a quiet notification says so, with **Open Instructions**, **Remind Me Later** and **Dismiss**. A new phone is told the first time too. It can't see Android Auto's settings, only whether StormAmp turned up, so it says Unknown sources "may" be off. It needs Android's **Nearby devices** permission, to hear the car connect. Turn it off with Settings › Android Auto › **Check Each Drive**. Not yet tried in a real car.

Fixes from the 30 November check of the parts the last one didn't reach. The server ones need a server restart; the phone, Windows and TV ones come with their next app versions.

- **Both Ways no longer takes a song off Tidal, YouTube Music or Spotify because its file was replaced.** When a song is re-ripped, upgraded or converted, Plex gives the new file a new number and drops the old one from the playlist; that was read as you removing it. Now the new file is found and put back in its place, and the service keeps its song. A song only in Plex whose new file hasn't been scanned yet is remembered and put back when it turns up.
- **Both Ways no longer loses songs to a short read.** If a service or Plex hands back a playlist with songs missing, it is read again and nothing is written unless the reads agree. Writing to the service now only ever removes songs the sync actually saw, so a song you add there while a sync is running is kept, and arrives in Plex at the next sync.
- **A song YouTube Music can't play any more stays in your Plex playlist**, as Spotify's already did. (One YouTube Music marks "Song deleted" still reads as removed: YouTube doesn't list those at all.)
- **A different artist's song is no longer taken as one you have** just because the title, album name and length agree, when your library knows that artist as someone else. Other names for the same act (The Cure and Cure, Kanye West and Ye) still count as the same.
- **"Alpha Featuring Bravo", "A + B", "A / B" and "A vs. B" are read as the artists they name**, so Tidal's "you have it" mark is right for them and adding one to a playlist doesn't download it again.
- **A Tidarr download that failed is tried again by itself**, three times at most, and the waiting song says so if it still doesn't arrive, with Download Again. Before, a failed one counted as done for 60 days and the song just never arrived.
- **A waiting song can only be removed by someone who can change that playlist, or the person who added it.** Before, anyone signed in who had seen its number could remove it.
- **Downloads of converted songs can no longer be kept cut short** (Android and Windows apps, with the server): the server now marks where a converted song really ends, so one cut off partway is fetched again.
- **Windows app: a download that stalls no longer hangs for good.** It gives up after two minutes of silence and tries again, and Change Folder works while downloads are waiting. Asking again for a song you just cancelled works too (Android as well).
- **Android Auto: search always answers**, with nothing found when it can't search (offline, or signed out), instead of spinning. Choosing something that can't be played now says why and leaves what's playing alone, and "play music" with no words carries on with your queue.
- **Android app updates: Settings says when Android is waiting for you to say yes**, with Install Now to bring its question back, instead of sitting on "Installing…".
- **Setting up a TV from a phone can't be hijacked by another device on your network** pretending to be StormAmp and passing messages along. The code is never sent, in whole or in part: both ends prove they have it, tied to the address the TV is really talking to. **A TV needs the new TV app to be set up from a phone**; with the old one it says so and asks for the server's address, which still works. TVs already set up carry on as they are.

Fixes from the 29 November check of the whole app. The server ones need a server restart; the phone one needs the next app version.

- **YouTube Music downloads always stay inside the music folder.** A download's year is only ever taken as a year now; before, a made-up one sent by someone allowed to download could have put the file somewhere else on that drive.
- **A YouTube Music song you downloaded once and later deleted downloads again** when you add it to a playlist, instead of waiting for a file that's gone. One whose file is still there has Plex asked to look at it again.
- **No half-made files in an album.** If tagging a download runs out of time, the unfinished file is removed (it used to stay, and Plex could add it as an extra song). Work folders left by a stopped download are cleared when StormAmp starts.
- **Download failures are said without the server's folders** in them; the server's log still has the whole reason.
- **Versions told apart again when a title has "core", "chop", "mash" or "intro" inside a word.** Since 27 November "Hardcore Superstar (8D)" could be taken as surely the same song as "Hardcore Superstar" (and "Chop Suey!" as "Chop Suey! (8D)") in Back to Plex and Both Ways. They're offered for review again, like any other version.
- **A song waiting for a playlist that's no longer shared with you** stays waiting and says why, where the playlist's owner can see and remove it, instead of quietly disappearing. It goes in if the playlist is shared with you again, and is let go only if the playlist is deleted.
- **Sync Now can't hold the nightly syncs off for good.** If one of its steps never finishes, it's let go after 6 hours and the nightly syncs run again.
- **Updates to the app download far less.** A new version used to fetch every file again (about 10 MB, mostly the visualiser themes' pictures) on every phone, TV and PC. Now only the files that changed are fetched; the rest are carried over from the copy already kept.
- **Vaporwave no longer piles up memory when the window is resized**, and a theme picture that didn't load (opened offline, say) is tried again after a while instead of staying missing until a reload.
- **Android: your player settings hold when Android Auto or the lock screen starts the app** with no screen open (streaming quality on mobile data, Keep Playing, Queue Size, Earlier Songs Kept). They used to go back to the defaults until the app was next opened.

## 28 November 2026

- **+ Playlist and Download on every search result**: songs in the library's search, On Tidal and On YouTube Music each have + Playlist on the row, and Tidal's songs have Download there too (both were only in the ⋮ menu). On a phone they're just + and ⬇.
- **Add YouTube Music songs to a playlist**: + Playlist on a YouTube Music result (Add to Playlist… on its preview screen) puts it in one of your playlists. A song you don't have is downloaded with yt-dlp, waits on the playlist's page under Waiting for Download, and goes in at its place once Plex has it, as Tidal songs do. Needs Download in Settings › People. Needs a server restart.
- **YouTube Music in the library's search**: searching the library now shows On YouTube Music after On Tidal, its songs and albums marked YT Music. ▶ Preview plays a song in YouTube's own player on a screen of its own (only while that screen is on show: not with the screen off, in the background or in the car; in the Android app it opens YouTube Music instead). Download (the owner, and those allowed in Settings › People) saves the song's audio into your music folder with yt-dlp, tagged with its cover, the way Tidarr's downloads land, and Plex adds it; Download Album does a whole album. Set it up in Settings › YouTube Music Downloads: install yt-dlp and Deno, keep the original format or convert to FLAC, and yt-dlp keeps itself up to date. Downloading from YouTube goes against YouTube's terms. Needs a server restart.
- **Fold away On Tidal and On YouTube Music**: tap either heading under the library's search to hide its results; a hidden one isn't searched until you open it again. Each device remembers.
- **Command & Conquer on Vaporwave**: with the Command & Conquer theme on, the Obelisk of Light stands on Grid Mountains' peak and now and then fires its red beam onto the floor, Tiberium fills the whole grid, green with some blue and the ion cannon strikes now and then. On Sunset Drive a Mammoth tank rolls up the road with a Kirov airship drifting over; Neon City becomes a Soviet base along the water under a Soviet dusk with the hammer and sickle for its sun, its Tesla coils arcing on the beat (Tesla reactor, cooling towers, industrial plant, monument, a domed factory, an ore refinery, the Iron Curtain, cloning vats, a sentry gun, nuke silos, a radar, the battle lab, the Iron Curtain switched on and more, with a naval shipyard out on the water); or, picked at random each time, the Allies' base (Prism Towers, Chronospheres and Weather Control Devices (one of each switched on), war factory, airforce command, a gap generator, the battle lab, the robot control center, a small pillbox and more, with their own shipyard on the water) under a blue dusk with the Allied eagle for its sun, its Prism Towers beaming on the beat; or Yuri's base (Psychic Towers, the Psychic Dominator, the grinder, cloning vats, his battle lab, a small Gatling cannon and more, with his sub pen on the water) under a purple dusk with his emblem in yellow for its sun, its Psychic Towers sending out purple arcs on the beat. All three bases are in crisp pixel art, made sharp at their size on screen; and out on Pastel Sea sits Red Alert 2's Allied aircraft carrier, a jet taking off from it now and then, or, picked at random each time, the Soviet dreadnought firing a missile up over the sea. The theme's Tiberium glow along the bottom stays off over these scenes. The base's reflection in the water sways gently instead of flickering (Clock Town's too), and the shipyard out on the water has its whole reflection under it. The reflections follow the base as it slides by (they had stuck). The base's buildings stand squarely on the quay, between its back edge and the kerb.
- **Zelda on Vaporwave**: with the Zelda theme on, the Triforce takes the sun's place on Grid Mountains and Sunset Drive, and Neon City becomes Clock Town: the clock tower, the town wall and its shops along the water, with the moon glaring down. In Sunset Drive, Link rides his horse up the road towards the castle, which stands where the skyline was, and on Pastel Sea he sails his boat across the water. The theme's Triforce burst no longer comes up over a scene that already shows the Triforce. Pastel Sea's clouds now drift in front of the sun, not behind it.
- **Halo's Flow shapes redrawn**: the ring world is now a deep band seen in perspective in front of its planet, its edges rippling with the music. The rising ring leaves the horizon wide and narrows as it climbs into the sky, as you see it standing on Halo. Both are just their outlines, with no lines across them.
- **Vaporwave's shooting stars** now pass behind everything in the scene (mountains, buildings, palms, clouds and the theme's pictures) instead of crossing in front of them.
- **Search Library on Now Playing**: on a computer, Now Playing has a Search Library box at the top left, beside the close arrow. Type and Now Playing closes into the library's search with your words, carrying on in the search box at the top; Escape clears it. Not on phones, tablets or the TV.
- **Halo on Vaporwave**: with the Halo theme on, every scene has the ring rising out of the horizon into the sky in place of the sun, coloured to suit each one (darker in Neon City's night) and reflected in the water on Pastel Sea and in Neon City.
- **A Christian theme**: worship and Christian songs (picked by the artist, or titles with words like Jesus, Hallelujah or Amazing Grace) get soft gold light rays and their own colours. Waves shows a solid cross, the dove, the fish, the crown of thorns, the Lamb, an open Bible and the empty tomb; Flow draws an upright cross, the dove, the fish, the crown of thorns, praying hands and the Chi-Rho. On Vaporwave, a cross stands on Grid Mountains' peak against the sun; a dove flies over Sunset Drive, and before its scene changes a beam of light comes down onto the road; neon crosses glow on Neon City's tallest buildings; Jesus walks out over Pastel Sea towards the sun; and now and then the stars make a cross.
- **Dragon Ball Z on Vaporwave**: with the theme on, Vegeta's Great Ape stands behind the mountains and the city's buildings, and now and then he rages. On Grid Mountains, Goten and Trunks do the fusion dance, flash into Gotenks, and he goes through his punches and kicks over and over. In Sunset Drive the green Shenron flashes in, in front of the sun. Before the scene changes, the screen flashes, he's gone, and the seven Dragon Balls scatter across the sky. Sometimes it's the red Shenron instead, with the Black Star Dragon Balls. Over Pastel Sea, two Saiyan pods now and then fly across the sky, trailing blue fire, and in between Goku flies by on the Flying Nimbus. Kame House sits out on the water there with no palms in the way, tinted to the dusk, and in Neon City Vegeta now towers over the rooftops.
- **Tidal songs in your playlists**: a Tidal song you don't have can now be added to a playlist (its ⋮ › Add to Playlist…). It's downloaded with Tidarr, shows on the playlist's page under Waiting for Download, and goes in at its place once Plex has it, usually within a few minutes. Syncs only see it once it's in Plex, so they never lose or repeat a song over it. Needs a server restart.
- **YouTube Music sign-in from an Android phone**: with no computer, you can now choose Kept by StormAmp on an Android phone and copy your YouTube sign-in from Firefox with the Cookie-Editor add-on, following the steps on the page. iPhones still need a computer (any browser, even a borrowed one) for the one sign-in.
- **Local Music in Settings**: the Search Music on This Phone switch has its own Local Music heading now, instead of sitting in the App section, and Settings search finds it by "local music". The Windows app's Music Folders and Search Music on This PC are under Local Music too.
- **Power Rangers in Waves and Flow**: Waves no longer shows the zords (just the logo and the Power Coins), and Flow's Power Coins are see-through outlines, the way Waves draws them, instead of solid pictures.
- **Power Rangers on Vaporwave**: with the theme on, the Megazord stands behind the mountains and the skyline (walking a few steps and raising the
  lightning-charged Power Sword), the
  Dragonzord rises out of the sea, and Goldar and the Dragonzord trade blows (wind-ups, hits, knockbacks) behind
  Neon City's buildings. Turn the theme's Shapes off to
  hide them. Reload the page.
- **The Morphin Grid**: with the Power Rangers theme on, Vaporwave's Grid Mountains floor (and Sunset Drive's grid) glows in the Rangers'
  colours, red, blue, yellow, pink and black, line by line. Turn the theme's Colours off for the usual grid. Reload the page.

## 27 November 2026

- **Mario on Vaporwave**: with the Mario theme on, Bowser stands behind the mountains, Goombas and a Koopa walk the grid,
  piranha plant pipes and fire flowers line the road instead of palms, a few Mario clouds drift over the sea (never overlapping, in front of the sun), a ? Block rises behind Neon City in place of the moon, and Mario drives his kart instead of the
  car. Turn the theme's Shapes off to hide them. Reload the page.
- **Planes and bats now fly along Vaporwave's skyline**, not high in the sky: at the height of the rooftops and mountains,
  in and out behind the taller ones, and just over the horizon at sea. Reload the page.
- **Doom's demons join the Vaporwave hellscape**: during Doom songs a Cyberdemon stands on the horizon by the sun (Grid
  Mountains, and behind the skyline in Sunset Drive) and Cacodemons float across every sky, behind the mountains
  and buildings. They follow the theme's Shapes switch. Reload the page.
- **Vaporwave turns into a hellscape for Doom**: while a Doom song's theme is on (with its Colours), all four scenes go red
  and orange, with no stars, and Pastel Sea becomes a sea of lava under smoke. It fades through dark as it changes. Reload the page.
- **Themes line up with Vaporwave's skyline**: planes, Top Gun's F-14s, Halloween's bats, stars and fireworks stay in
  the sky and pass behind the mountains, buildings and palms; the planes fly across side-on; Doom's and Disturbed's
  fire and ANZAC Day's dawn glow up from the horizon. Reload the page.
- **The Silversun Pickups winged giraffe is bigger in Flow**: 1.4 times its old size. Reload the page.
- **An evening double check of the day's fixes** found and fixed these. Needs a server restart and Reload the
  page; the Windows, Android, watch and TV parts come with their next app versions, the updater's with the next
  install.
  - *Song matching*: a version named in brackets on one side only (Acapella, Interlude, Nightcore, Part 2...) is no
    longer taken as surely the plain song: it's offered for review, as a live one is. A song still matches its own
    twin however its file is named. A Back to Plex copy that had matched such a version to the plain song lets
    that song go at its next sync.
  - *Syncing*: making a playlist on Tidal, Spotify or YouTube Music is sent once; if the answer is lost, the playlist
    that was made is found and used, not made twice. A change of direction that's refused changes nothing first. A
    backup retry that ends after midnight no longer uses up the next night's backup.
  - *Offline changes*: one that can never be made (say, to a playlist deleted since) no longer holds up the others,
    and is dropped at once, or after an hour of trying.
  - *Queue*: Add to Queue and Play Next work for a song that's already in the playlist you're playing (on a long
    playlist it said "added" and wasn't); Shuffle keeps those songs too. With Shuffle on, a long playlist's queue
    is saved much more lightly at each song change. In the Android app a queued song's menu works again after the
    song changes.
  - *Visualisers*: the big files aren't read at launch when Flow, Waves or Pipes was showing last; if one fails
    to load, Bars shows in its place and it's tried again when Now Playing next opens; the one that showed last is
    kept ready, so coming back to Waves doesn't stutter.
  - *Server*: a damaged settings file recovered from the copy before is put back properly; a request that never
    sends what it said it would can't hold the server; a houseful of party guests on one Wi-Fi isn't turned away;
    Settings shows the warning for a service address that's plain http:// outside your home network.
  - *Server updates*: a version that fails to install is really not tried again; the installer can't be swapped
    after it's checked; Roll Back checks the kept copy first (a copy kept before this can't be rolled back to).
  - *Windows app*: a download folder deleted by hand is made again; a download that couldn't be noted no longer
    blocks every later try; YouTube Music through the PC passes on only what a sync sends.
  - *Home Assistant*: songs like "4:44" and "Re:Stacks" can be played by name; players recover if one fails to
    update just as StormAmp is lost.
  - *TV app*: Type the Address Instead no longer has the search wipe what you typed, and it doesn't make new codes
    over and over.
  - *Android*: downloads can't keep the phone awake for hours after they've finished.
  - *Last gaps*: a nightly sync no longer starts in between Sync Now's steps; a nightly backup that runs past
    midnight counts as the night it began; a playlist whose making went unanswered and isn't listed yet is
    looked for at the next sync, not made again; on the TV, a visualiser that can't start is passed over.
  - *Watch*: with a plain http:// web address (over Tailscale), the watch can use the home address again on its
    own Wi-Fi: the phone hands it what it needs to check that address when it signs the watch in. Needs the
    new phone and watch apps, and the watch signed in again from the phone.
  - *A second check of those fixes*: offline changes are no longer dropped when Plex is simply away for more than
    an hour (they wait until it's back); the same tag spelt two ways (Pt. 1 & 2 and Parts 1 & 2, Mash-Up and
    Mashup, Prélude and Prelude) is the same song again; a version that starts and then fails its check is
    not installed again by Automatic; Sync Now failing to start can't stop the nightly syncs.
  - *Making a playlist on a service*: it's only made once your playlists there can be listed first, so one
    whose answer is lost can always be found again, and never made twice. If they can't be listed, it's made
    at the next sync.
- **The audit's small fixes** (from the 27 November audit). Needs a server restart and Reload the page; the
  Windows, Android and watch parts come with their next app versions.
  - *Nightly syncs and backups*: one that starts and then fails is tried again later that day (after half an hour,
    an hour, then two hours) instead of waiting until tomorrow; a backup retry covers only the people it failed for.
    A sync started by hand and a nightly one in the same moment can no longer both start.
  - *Parties*: guests are limited a little: at most 15 from one connection, 30 in a party (the rest kept for people
    with an account), up to 5 songs at a time, and a limit on how often they add and search.
  - *Privacy*: people other than the owner no longer see the server's folders, Plex's or ffmpeg's own error
    messages, or the addresses of Audiobookshelf and the Libation helper in errors: they get a plain message, and
    the full one goes in the server's log. Songs and folder names on this PC or phone never reach the server as a
    queue's name, and the Windows app's "A song on this PC" isn't kept in Continue or Recent Queues.
  - *Keys*: changing just the address of Tidarr, the transcriber or the Libation helper no longer sends the saved
    key to the new address: paste the key again.
  - *Safer saves*: settings, sign-ins, follows, Books sign-ins and Server Updates settings are saved more safely
    and recover from the copy before if one is damaged. Server updates only download from https addresses and use
    only the signed release notes.
  - *Queue*: restoring an archived queue archives the one playing first; the ⋮ menu always acts on the song it was
    opened on, even if the queue moved on meanwhile; offline changes that can't be kept because the device is full
    say so instead of saying they'll be saved later.
  - *Visualisers*: use less memory and battery (only the one showing is kept; Waves and Vaporwave do less work each
    frame; Psalms no longer stutters while the window is resized), and come back by themselves if the graphics
    driver resets.
  - *TV*: a song whose length in Plex is a little short is no longer cut off early; the TV's diagnostics reach the
    server log once it's signed in.
  - *Home Assistant* (update the integration, then restart Home Assistant): players show as unavailable and
    recover when StormAmp gives an odd answer, instead of staying frozen; other apps' ids and web addresses aren't
    looked up as song names; an http:// address shows a warning first; reauth won't take another person's key.
  - *Windows app*: a download never replaces a file that isn't one of StormAmp's; if the download folder's drive
    isn't back yet it says so rather than forgetting your downloads; something unexpected is said and written to
    crash.log; quitting doesn't hang if Discord stops answering; YouTube Music through the PC reads only what a
    sync needs and changes only playlists that sync has just read or made.
  - *Android*: a playlist with a song in it twice plays it twice each time round, as on the web; downloads keep the
    phone awake even when Android won't show the download notification; the watch's own player answers only to
    the watch's own controls and StormAmp.
  - *Guide*: the Libation helper's and the transcriber's READMEs are in it.
  - *Connections*: a request the server turns away no longer sometimes loses its answer on the way back.
- **Watch app fixes** (found by its new tests). In the next watch app build.
  - While the phone plays on another player, a song with no artist said "on Kitchen · on Kitchen" on the tile; now once.
  - An artist whose own name ends in "on" and the player's name isn't cut short on the watch's player.
  - Turning the crown exactly half a step no longer sends volume up and straight back down.
- **Four small page fixes** (found by the new page checks). Reload the page.
  - *Activity*: an empty answer from the server made it stop checking until the page was hidden and shown again.
    Now it carries on.
  - *Recently Added*: "Today" and "Yesterday" go by the calendar. At 9 in the morning, something from 10 last night
    says Yesterday, not Today.
  - *Duplicates*: copies with no album aren't marked "twice on this album" any more.
  - *Guide*: a numbered list straight after a bulleted one shows as a list of its own.
- **Safer playlist syncing** (from the 27 November audit). Needs a server restart.
  - *Turning a sync round with Merge First*: if the service didn't answer just as the merge began, the direction
    was changed anyway, unmerged, and the next sync could take off the songs the merge was meant to keep. Now
    nothing changes unless the merge really ran, and the playlist's row says why.
  - *Both Ways* no longer accepts a Plex playlist that another of your services already keeps in step (the two
    undid each other's songs).
  - *Both Ways* no longer adds every song again when the service reads as empty for a moment, and no longer puts
    a second version of a song on the service when a sync is tried again after stopping halfway.
  - Songs being added to Tidal, YouTube Music or Spotify are never sent twice when the answer was only lost. The
    sync says it failed instead, and the next one adds just what's missing.
- **Up Next keeps the songs you add** (from the 27 November audit). Reload the page; on Android, it comes with the next
  app update.
  - With a list longer than Queue Size, a song added with Add to Queue or Play Next could be cut straight back out
    when Up Next refilled. Songs you add are never cut now: the list's own songs make room instead.
  - Turning Shuffle on or off kept only the list's songs. Songs you added that aren't in the list now stay, next
    after the song playing.
  - The app now saves the queue on the device with less work: the list it fills from is saved only when it changes,
    and the TV saves just the place in the song every few seconds, not the whole queue.
- **Play counts: no extra play when you jump to another song** (from the 27 November audit). Reload the page. Jumping
  from past halfway of one song to another gave the new song a play straight away, and a second one when it really
  got past halfway. Now it gets just the one, when it passes halfway.
- **Server Updates: no install loop** (from the 27 November audit). Needs a server restart. On Automatic, a version
  that failed to install was tried again every 15 quiet minutes, and one you rolled back from was put straight back.
  Now Automatic leaves a failed version alone (Install Now can still try it), and Roll Back skips the version you
  left. A newer version is offered as usual.
- **Server Updates: the installer is checked again just before it runs** (from the 27 November audit). Comes with the
  next server release. The part of StormAmp that installs an update now checks the release's signature itself, and
  that it's a newer version, instead of trusting what the server left for it.
- **Signing keys** (from the 27 November audit). The Android app's key passwords now live in a private file beside
  the key, not in the code. The release-signing key can now have a passphrase.
- **Set up a Samsung TV from your phone** (from the 27 November audit). Needs a server restart and the TV app
  installed again; scanning the QR code needs the next Android app.
  - The first time it opens, the TV app shows a code and a QR code. No more typing with the remote.
  - On your phone, a box comes up by itself: type the code and press Set Up. It's also in
    *Settings › Account › Set Up a TV*. On Android you can scan the QR code instead.
  - The TV opens StormAmp signed in as you, already connected to your server.
  - It's also safer. The TV used to trust the first thing on the network that said it was StormAmp. Now your
    server has to prove it was given the TV's code before the TV uses it.
  - Type the Address Instead is still there if you'd rather type the address.
- **Anyone can set a Profile PIN** (from the 27 November audit). Needs a server restart; reload the page.
  *Settings › Account › Profile PIN* used to be for the owner only. Now anyone can turn on a PIN for themselves. Once
  it's set, someone else on a shared device (a TV, a tablet) needs it to switch to you. It's off until you set it,
  and each person's wrong tries are counted separately.
- **Watch sign-in only for the phone app** (from the 27 November audit). Needs a server restart. Signing a watch in
  now only works from the StormAmp app on your phone itself. A page's script can't ask for one any more.
- **The home address has to prove itself with a plain http web address too** (from the 27 November audit). Needs a
  server restart; comes with the next Android, watch and Windows app updates. Before, with a web address that wasn't
  https, anything answering at the home address was trusted, and sent your sign-in. Now it has to prove it's your
  server, as with an https one. Over Tailscale that works as before; any other plain http web address just isn't
  swapped for the home one.
- **Windows app: your YouTube Music sign-in is only handed over when you say so** (from the 27 November audit). Comes
  with the next Windows app update.
  - Moving it to Kept by StormAmp, or signing in for it, now asks you in the app's own box first. The page alone
    can't make it happen.
  - It goes only to StormAmp's web address, never the home one. At home it used to go over plain http, and the server
    refused it once it had arrived, so Kept by StormAmp always failed there. A plain http web address is refused
    before anything is sent.
- **Quicker to open, and to type in long playlists** (from the 27 November audit). Reload the page (twice, the first
  time, so the new copy takes over).
  - StormAmp no longer asks the server again for each of its own files every time it opens: the copy it kept for
    that version is used straight away. On a poor connection that could add seconds.
  - In a long playlist (over 500 songs), the filter box waits for a short pause in your typing before redrawing the
    list, and typing a playlist's name in the editor no longer redraws its songs at all.
  - Phones no longer run a diagnostics timer 40 times a second the whole time StormAmp is open. It runs only while a
    visualiser shows with Playback Logging on.
  - On a computer (and an unfolded Fold), a long playlist opens and redraws several times faster, in the playlist
    view and in the editor: a 5,000-song one went from about 1.3 s to 0.3 s. The list looks the same.
  - Flow, Waves, Pipes, Vaporwave and Psalms (about 1.3 MB of the app) are now read only when Now Playing opens on a
    device that can show a visualiser, not every time StormAmp opens. They're still kept for offline.
- **Changes made offline aren't lost, and Recent Queues are your own** (from the 27 November audit). Reload the page.
  - Changes made offline (playlist songs, pins, settings) were thrown away if StormAmp answered with any error when
    you came back online, even a passing one such as a restart. Now they're kept and tried again a minute later;
    only a change StormAmp really can't make is dropped, and it says so.
  - A playlist change made offline is never made on another Plex server, if StormAmp moved to one meanwhile.
  - Recent Queues on a device are now each person's own, and a queue kept from another Plex server isn't offered.
    Moving to another Plex server clears everyone's saved queue on the device, not just the person signed in.
- **iPhone: play after a call brings the sound back.** After a call, iOS could mark the music as playing with no sound,
  and the lock screen's play then did nothing. Play now restarts it properly. During a long call the iPhone puts
  StormAmp to sleep, so if the lock screen's play does nothing at first, open StormAmp.

## 26 November 2026

- **Turn visualisers off.** *Settings › Visualisers › Visualisers To Show* has a switch for each one. One turned
  off is gone from the visualiser list, and tapping the visualiser (or OK on a TV) skips it. At least one stays on.
  Reload the page.
- **A new Psalms visualiser.** Scenes from Jesus and the Holy Bible, all drawn in the app, taking turns every
  3 minutes: The Good Shepherd (Jesus with a lamb on his shoulders, his halo glowing with the music), Rose Window (stained glass lit ring by ring by the music), The Star (Bethlehem, the wise men, the
  stable), A New Song (an illuminated page of Psalm 96 by candlelight, its chant notes moving with the music),
  The Covenant (the rainbow's colours lit by the music, the dove with the olive leaf) and He Is Risen (sunrise
  at the empty tomb). The light swells softly on the beats, and a short King James verse comes in with each scene
  (Verses in its settings). Reload the page.
- **Power Rangers Zords in Flow, and solid Zords in Waves.** Flow's Power Rangers theme now also draws the
  Zords as line drawings (Tyrannosaurus, Mastodon, Triceratops, Sabertooth Tiger, Pterodactyl, Dragonzord,
  Megazord and White Tigerzord), and the Waves Zords are now rounded solid shapes. Reload the page.
- **Vaporwave is much lighter work.** Neon City, the palm trees and Sunset Drive now draw their buildings, windows,
  palms, stars and water reflections once and keep them, instead of redrawing hundreds of little pieces every
  frame, so they should run more smoothly on phones and TVs. Neon City's water also no longer shows the sun's
  streaks, since the buildings stand in front of the sun. Reload the page.
- **Now Playing's top buttons are spaced out.** The buttons along the top of Now Playing have room between
  them and are wider to tap; on a narrow phone the visualiser list gets narrower first. Reload the page.
- **Vaporwave: Neon City scrolls smoothly.** The skyline now goes by at a steady pace instead of lurching on
  every beat, it no longer stutters when the screen's frames come unevenly, and its reflection in the water
  glides with it instead of stepping. Reload the page.
- **Power Coins flat in Flow.** In Flow the Power Rangers coins are flat, crisp coin pictures again, not turning 3D
  coins, and Waves' coins carry the same emblem drawings. Reload the page.
- **Smaller Power Coins.** The Power Rangers theme's Power Coins no longer fill the screen: in Flow and Waves they're
  0.6 of their old size, the same drawing, and on a phone held upright Flow's fits the screen's width. Reload the page.
- **The queue's playlist link puts the player away.** From Now Playing's queue, tapping the playlist it's playing from
  left the player full screen and could freeze a phone for a while; now the player shrinks to its bar and the
  playlist opens (at once, if it's already open). Long playlists open quicker on a phone too. Reload the page.
- **Vaporwave's palms on a phone held upright.** They were sized by the screen's height, so on a tall phone screen
  they filled it; now they stay palm-sized at the bottom corners. Reload the page.
- **Vaporwave: Neon City glides, and the car's higher.** The city's buildings slide by smoothly instead of
  stepping, and Sunset Drive's car sits further up the road so the song info doesn't cover it. Reload the page.
- **Power Rangers Zords in Waves, redrawn.** The Tyrannosaurus, Mastodon, Triceratops, Sabertooth Tiger,
  Pterodactyl, Dragonzord and Megazord are reshaped from photos of the toys, and there's a new White Tigerzord shape.
  Reload the page.
- **Vaporwave: Neon City's windows stay put, and Pastel Sea is at dusk.** The skyline still goes by, but the
  windows no longer crawl or pop about: each building keeps its own lit windows as it passes, and the pink and
  blue outlines are gone. A new Windows setting makes them rise and fall with the music like the Bars visualiser. Pastel Sea is now a dusk sky with stars and the odd
  shooting star, and its water shimmers gently instead of flashing. Reload the page.
- **A new Vaporwave visualiser.** Pixel art with smooth neon over it, in four scenes: Grid Mountains (a striped
  sun behind jagged mountains, a neon grid floor rushing at you), Sunset Drive (a neon road at night, palms going
  past, a car ahead), Neon City (a skyline mirrored in the water) and Pastel Sea (pink clouds over a calm sea).
  Louder music makes it all rush past faster, and the neon flares a little on the beats. They take turns, a new one
  every 3 minutes, or pick one in its settings; the next-shape button goes on to the next. Stars and the odd
  shooting star at night, and scanlines if you'd like them. It's on the TVs too. Reload the page.
- **Starfield flies at one steady speed.** It used to speed up and slow down with the music, which made it stutter.
  Now it's a steady, fairly fast flight (Speed in its settings), the stars still glowing gently with the music.
  Reload the page.
- **Now Playing's Queue, Play On and Volume buttons are down by the stars.** They sit at the right of the star
  rating's row, under the song's ⋮ (which stays by the title). The buttons left at the top are bigger and easier to
  tap, and the visualiser list there is wider. Reload the page.
- **Bullet For My Valentine's gun smoke goes away from the bottom up.** Instead of drifting off and starting again,
  the smoke now clears from the muzzle upward, each curl curling back in as it goes, until the last wisp is gone at the
  top. In Waves, the little dots that sat ahead of the smoke as it rose are gone. Reload the page.
- **Bullet For My Valentine's heart in Waves looks like a heart now.** It had come out lumpy and round-bottomed,
  more like a peach. Now it has two round lobes, a sharp dip between them and a sharp point at the bottom, still solid,
  beating with the music as a whole. Reload the page.
- **Five new visualisers: Thunderstorm, Starfield, Oscilloscope, Lava Lamp and Pipes.** Thunderstorm is
  a stormy night over a mountain valley, lightning coming out of the clouds onto the mountains, rain that gets heavier as the music gets louder, and forked lightning
  on the bass hits. The flashes are kept soft for people sensitive to flashing light: never more than one
  every 1.5 seconds, and none with Reduce Motion on. Starfield flies you through streaking stars at one steady speed. Oscilloscope
  is a glowing scope trace (Line, Circle or Lissajous). Lava Lamp has blobs slowly rising and merging, swelling with the bass.
  Pipes is our own take on the old 3D pipes screensaver: shiny pipes growing through a 3D grid, faster when
  it's louder, turning and branching on the beat; once a screen is full a pipe heads up, down, left or right
  into the next one and the camera glides after it, with new colours for each screen; old screens fade out
  before they go.
  Each has its own page in Settings › Visualisers. They're on the TVs too. Reload the page.
- **Silversun Pickups' winged giraffe is solid in Waves.** It was a flat raised picture; now it's traced from the
  Giraffe tour tee's art (the giraffe and its wings, feather bars and all) and made solid the same way as Deftones'
  White Pony. Flow's giraffe is now the same trace, drawn as lines.
- **Swipe down to leave the full-screen visualiser.** On a phone or touch screen, swipe down on the full-screen
  visualiser to close it and go back to where you were, usually Now Playing. It follows your finger as you
  drag: let go far enough down (or flick it) and it slides away; not far enough and it springs back. A tap
  still shows the song info, and a swipe left or right still changes the song. (The first try didn't follow
  your finger in the Android app; it does now.)
- **Full screen's song info stays on screen again.** After the last change, the song's details in the corner
  went away after a few seconds on devices that had used the version before it (that version's saved choice was
  read as Show At Start Of New Song). It's Always Show again; choose another in Settings › Visualisers.

## 25 November 2026

- **Flow: the song's title and cover once a song, with new effects.** Once a song's title and cover have shown
  in Flow, they don't show again for that play when the app comes back from the background, the page reloads
  or you switch visualisers and back; the next song, or the same one played again, shows them as usual. They
  now come in, and go the same way, with an effect picked at random for each song: Melt (as before), Ash,
  Digital Glitch, Burn or TV Static. Settings › Visualisers › Flow › **Effects** has a switch for each. With Reduce Motion on in
  the device's settings, a plain fade. Reload the page.
- **Flow: TV Static, Digital Glitch and Burn now show on phones.** On phones they were only fading in and out:
  the shader's random numbers overflowed there. Reload the page.
- **Flow: tidier pairs, no mirrored theme shapes, livelier theme shapes.** A second shape now only joins one it
  suits (something in the middle with a line across the screen), never two busy ones, and never three at once;
  the space pictures and the screen-filling shapes show alone. A theme's own shapes (logos, faces, instruments,
  pumpkins...) are no longer mirrored or folded by the kaleidoscope. Faces and masks wander round the screen and
  logos drift a little, always upright; objects pulse with the beat and throw out a burst of light from behind.
  Nothing is bent out of shape. Settings › Flow › **Theme Shape Motion** (Off, Gentle, Lively, Wild). Reload the page.
- **Up Next keeps itself filled.** A long playlist on Repeat all used to stop at 500 songs and run down to
  nothing. Now Up Next fills itself again as it plays: the list once with Repeat off (a 25-song playlist is 25
  songs), filled to Queue Size with Repeat all (a new shuffle each time round), and with Keep Playing's songs
  when the list runs out. Settings has **Queue Size** (500 to begin with) and **Earlier Songs Kept** (50).
  Tracks Ahead is unchanged. Reload the page; the Android app needs its next update.
- **Up Next stays full when you skip, and scrolls on.** Queue Size now counts only the songs still to come, so
  each skip no longer takes one off Up Next: it's back to 500 a moment after every song. The songs already played
  that are kept (Earlier Songs Kept) come on top of that. And the Up Next list no longer stops at 300 with
  "…and N more tracks": scroll to its end and the next 300 load. Reload the page; on Android, update the app.
- **TV: music videos on the 2019 Samsung, and round buttons.** Most music videos are in a format (AV1) the 2019
  Samsung can't play, so each said it wouldn't play. Now the TV has Plex convert a video it can't play as it goes,
  as the iPhone does. And Now Playing's buttons stay round when the music video button shows, instead of
  squashing into ovals. Needs a server restart; then reopen StormAmp on the TV.
- **TV: going on after a song's end.** A TV could stop dead at the end of a song, silent and still showing it as
  playing, because its player never said the song had ended (seen on the 2019 Samsung). The TV now notices within a
  few seconds and plays the next song, and notes it in the server's log. Reload StormAmp on the TV.
- **Three Days Grace pictures.** Outsider's arrows now point out four ways like a d-pad, as on the cover, the worn white
  one moving on its own. Venus crosses the sun far more slowly and slips in and out over its edge, instead of
  vanishing and jumping back. Reload the page.
- **Bullet For My Valentine: the gun's smoke and the hearts.** The smoke moves as it used to again: it winds up from the
  gun after each shot, swaying, its curls unfurling with the music, then drifts off. The gun and its smoke are bigger.
  In Waves the heart in the sights and the shot heart are rounded and solid, with the sight and the cracks on them.
  Reload the page.
- **Bullet For My Valentine and Three Days Grace visualisers.** Bullet For My Valentine's gun is now the pistol from a
  guitar's fretboard inlay, its smoke curling up as it's drawn on, and the shot heart's cracks run out and seal again.
  Three Days Grace has its 2018 and 2024 logos too, and pictures after the albums (Outsider's
  arrows, Venus crossing the sun). In Waves the logos are solid again and the
  pictures have depth. Also fixed: the “…” after a long song title cut short in Flow showed as garbled letters.
  Reload the page.
- **KISS theme: the band's instruments.** Ace Frehley's Les Paul, Gene Simmons' Axe bass and Paul Stanley's Cracked
  Mirror guitar join the faces in Flow and Waves. Like the faces, they move and turn only as a whole, never bent.
  Reload the page.
- **Add/Remove From Playlist.** A song's ⋮ menu (and an album's or For You's link) now says Add/Remove From Playlist…,
  since its list to tick takes a song out as well as putting it in. Where it can only add (Edit Mode, the service
  pages, offline, songs on the phone) it still says Add to Playlist…. Reload the page.
- **Filter Up Next.** A search box above Up Next (in Now Playing and in the play queue panel) shows only the songs whose
  title, artist or album match what you type, accents or not ("beyonce" finds Beyoncé), with how many match. Each keeps
  its number in the queue, the song playing stays in view, and tapping one plays that very one (even when a song is in the
  queue twice). Clearing it, or closing Now Playing, puts the list back where it was; the queue itself never changes.
  Reload the page.
- **Change which way a playlist syncs.** A playlist copied from Plex to Tidal, YouTube Music or Spotify can now be turned
  round so the service is the master and Plex gets its songs, and one brought into Plex can be turned round the other
  way. Choose the other direction in the playlist's menu on the service's page. It shows first which songs would come off
  and go on, and by default merges the two once so each side gets the other's songs. You also choose which side it counts
  as coming from, if it ever syncs both ways. Needs a server restart, then reload the page.
- **KISS faces keep their shape.** In the KISS theme the four faces (the Starchild, the Demon, the Spaceman and the
  Catman) and the KISS logo are never stretched or bent now. In Flow they move, turn, nod and pulse as a whole, and the
  trail effects that would bend them wait until they're gone. In Waves they're solid now, as traced, and they shrink and
  grow in whole when the shape changes instead of melting into the next one. Reload the page.
- **KISS theme: Eric Carr's Fox, and truer faces.** The Fox joins the four faces in Flow and Waves, and the Starchild,
  Demon, Spaceman and Catman have been redrawn closer to their makeup (the Spaceman's lips are filled in now). Like the
  others, the Fox keeps its shape. Reload the page.

## 24 November 2026

- **iPhone: no more silent songs when Safari's storage gives out.** Now and then Safari's storage for the songs kept on
  the phone stops working part way through a song. The song then went silent with its time still running, and every
  song after it streamed until the page was reloaded. Now the song playing carries on from the same spot, streamed, and
  the storage opens again, so the songs coming up are kept on the phone again. Reload the page.

- **Choose when the full-screen visualiser shows the song.** **Settings › Visualisers › Song Info In Full Screen**:
  **Always Show** (the default), **Show At Start Of New Song** or **Always Hide**. A tap always shows the song's cover,
  title, artist and album for a moment, and **How Long It Shows** sets how long. On a TV, **OK** is the tap (◀ ▶ still
  change the visualiser). Reload the page.

- **Clearer visualiser themes.** **Settings › Look › Visualisers › Theme Settings** now shows what's on and why, such as
  "Metallica + Christmas: this song's artist, in season", and the theme's name appears for a moment on the visualiser when
  it changes. You can turn song matching and holidays on or off, choose whether themes change the colours, shapes or
  effects, and choose what happens When Both Apply. Take Turns now starts on the song's theme, a theme set to Always follows
  that choice too, and a shape you've pinned in Waves stays through a theme, as it does in Flow. Reload the page.

- **iPhone: a call can't undo your pause.** If you pause the music, answering a call no longer starts it again, and the
  lock screen's pause can no longer start music that iOS has already stopped. After a call, press play if iOS doesn't
  bring the music back itself.

- **Playback Logging, off unless you turn it on.** **Settings › Logging** helps track down playback problems on that
  device, on Android, iPhones, touchscreen browsers and the Windows app. Songs stored on the device are never named, and
  no file paths are recorded. Android needs the new app.

- **Mark Glitch in Android Auto.** With Playback Logging on, press **Mark Glitch** under the car's "more" button if the
  sound glitches on a drive. StormAmp notes the moment and keeps the signal and speed of the car's wireless link, so a
  glitch can be traced to the app or the link.

- **The Marvel theme stays with Marvel's music.** A song that only shares a word with a Marvel film, like Rise Against's
  *Endgame*, no longer sets it off. The real soundtracks and theme covers still do.

- **The other song themes are pickier too.** Words like *Vegetables*, *Bowser* or a person called Luigi or Rudolph no
  longer set off Dragon Ball, Mario or Christmas. Zelda, Power Rangers, Pokémon and Doom got the same tidy-up.

## 23 November 2026

- **Keep Plex Running.** When StormAmp runs as a service, a new tick in its tray menu has it start Plex whenever Plex
  isn't running, even with nobody signed in. It's off until you turn it on.

- **StormAmp keeps working when Plex is off.** Your downloads, Books, Tidal and the other services stay available for
  anyone already signed in, with a bar saying Plex is off. It goes back to normal by itself when Plex returns.
  Needs a server restart.

- **Open StormAmp uses the Windows app.** The server's tray icon now opens the Windows app if it's installed, or
  the browser if it isn't. Untick **Open in Windows App** in its menu to keep using the browser.

- **Run the server as a Windows service.** StormAmp can now start with the PC and keep running when nobody is signed
  in. Setup now asks **Tray App Only** or **Windows Service**. On an existing install, add or remove the service with
  **StormAmp Server Service Mode** in the Start menu, or by running Setup again. The tray icon stays while you're signed in, and closing it leaves the server running. You type your password only into Windows' own window. Plex must also be running for your library to play.

- **iPhone home-screen app: clear of the fade.** The header and other top controls now sit a little lower,
  below the dark fade iOS draws at the top of the screen.

- **iPhone home-screen app: the top of the screen.** The app now runs behind the status bar in its own
  colour, to try to stop iOS's dark fade over the header. For it to take effect, remove StormAmp from the
  Home Screen and add it again from Safari (you may need to sign in again).

- **A tidier Visualisers window, and a say in how themes mix.** Choose a visualiser from Edit Settings For
  to see just its settings, starting on the one you're using. Default Visualiser picks the one to start
  on after a full restart of the app, or Last Used (as before). A new setting, Holiday And Song Themes,
  chooses what happens when a holiday is in season and the song has its own theme: Mix Them (as before),
  Take Turns, Song's Theme Only or Holiday Only. Reload the page.

- **Full-screen visualiser: swipe to change song.** Swipe left for the next song and right for the one
  before. Going through the visualisers has moved to the arrows at the bottom right, which fade away
  with the other controls. Reload the page.

- **Flow: less clutter in full screen.** A new setting, Hide When Song Info Shows, leaves the title and
  cover out of the picture while the song's details are showing in the bottom corner. It's off unless
  you turn it on. Reload the page.

- **Long press a visualiser on iPhone for its settings.** Holding a finger on the visualiser now opens
  Visualiser Settings on the iPhone too, in Now Playing and full screen. Reload the page.

- **Flow: choose how long the song title and cover last.** Three new visualiser settings: Time To Appear
  (how long after a song starts they come in), Fade In/Out Duration (how long they take to pull together
  and apart) and Time On Screen Duration (how long they stay whole). Left alone, Flow looks the same as before. Reload the page.

- **Flow: the song title and cover come and go with the flow.** They now come in a few seconds after the song
  starts, pulled together out of Flow's trails into focus, stay a moment, then tear apart into ribbons with
  Flow's own motion and melt into the trails. Reload the page.

- **The page comes back the right size after the mini player.** Returning from the little
  picture-in-picture window could leave all of StormAmp zoomed in. Reload the page.

- **Big jumps in a music video work in the Android app at home.** Dragging the seek bar past about
  the middle of a video made it hang and fall back to the song. The app was skipping to the spot
  twice, running off the end of the file. Now the video goes straight there. Needs the new Android app.

- **Music videos: far jumps, and the next song in the little window.** Dragging the seek bar a long
  way through a music video could hand the music back to the song and lose the place for a few
  seconds; now the video picks up from where you dragged to. When a video ended onto a song with no
  video, that song sat paused (in the little picture-in-picture window too); now it plays, and the
  little window shows the visualiser if it's on, or the album art, with its button pausing the song.
  Reload the page.

- **Lyrics don't pull the screen down any more.** With the Lyrics tab open but Now Playing scrolled
  up to the cover, the screen kept jumping down to the lyrics as each line came. Now the lyrics only
  follow along while they're on screen, and only the lyrics themselves scroll. Reload the page.

- **Music videos keep going when you leave the app.** Leaving StormAmp while a music video played
  (switching apps, locking the phone) could stop the music altogether once the video had been on for
  a minute, and coming back could put the video in the wrong place, drop it, or say an iPhone video
  "won't play here". Now the song carries on from where the video was the moment you leave, and the
  video picks up from where the song got to when you're back. In the Android app, pressing Home while
  a video plays keeps it playing in a little picture-in-picture window, with a pause button; locking
  the phone then carries on with the song, and closing the little window stops it. On the iPhone,
  if Safari won't let the song start in the background, it waits at the same spot instead. The TV
  carries on with its video when you come back to it. Reload the page; picture-in-picture needs the
  new Android app.

- **The seek bar and lyrics follow the music video.** While a music video plays, the seek bar shows
  the video's own time and length (videos are seldom exactly as long as the song), and dragging it
  moves through the video. StormAmp now works out where the song is in each video by listening to
  both, so an intro, a scene where the music stops or an outro no longer throw things out: the lyrics
  stay in time with the singing in the video, and switching between the video and the song keeps
  your place. A video that's a different recording (a live one, say) shows its lyrics without
  following along. Needs a server restart, then reload the page.

## 22 November 2026

- **Swipe left to remove a song from a playlist.** On a phone or touch screen, swipe a song left in a
  playlist you can change; a red Remove shows as it slides, and letting go asks first. Undo puts it
  back where it was, offline too. Scrolling never removes anything: it has to be a clear swipe to the
  left. Works in Edit Mode (as an unsaved change) and in Phone Playlists as well. A mouse keeps the ⋮
  menu. Reload the page; for Phone Playlists, reload the Android app.

- **★ Favourite moves your Favourite Song up.** Pressing ★ while your favourite playlist is already
  playing used to just say it's already playing. Now, if that playlist's Shuffle Settings have a
  Favourite Song, it moves to playing now (the song that was playing comes next), and with a Favourite
  Artist one of theirs plays next. Phones, the browser and the Windows app ask first; the TV, the car
  and the watch just do it. With neither set, nothing changes. Reload the page; the car and the watch
  need the new Android app.

- **Services page: tabs stay put.** Sync Everything is centred at the top, and the Tidal, YouTube
  Music and Spotify tabs stay at the top of the screen as the page scrolls. Reload the page.

- **Both Ways: Refresh Songs.** A Both Ways playlist's song list was as at the last sync, so songs
  added on the service since then didn't show. Refresh Songs reads both playlists now and shows what's
  been added or taken off on either side since the last sync, which the next sync carries across. It
  doesn't sync anything. Needs a server restart, then reload the page.

- **Pull down to refresh the sync pages.** On a phone, pull down at the top of any Tidal, YouTube
  Music or Spotify sync page to read it again from both sides, as in the library: a playlist's songs
  (its copy on the service too), or the list of playlists. On the list, every synced playlist is read
  from both sides, and each says what the next sync would change: songs to go on or come off the
  copy, to go into or come out of Plex, or added or taken off either side of a Both Ways one. Each
  row fills in as it's read, Both Ways first. A playlist on Tidal or Spotify that hasn't changed
  since it was last read isn't read again, so after the first time it takes seconds, not minutes
  (YouTube Music doesn't say when one changed, so it's read every time). Nothing is synced. Needs a server restart, then reload the page.

- **A copied playlist deleted in Plex.** A Plex playlist copied to Tidal, YouTube Music or Spotify, then
  deleted in Plex, failed every sync with "HTTP 404" and dropped off the list, so it couldn't be
  switched off. Now the sync says it was deleted and leaves the copy alone, and the playlist stays on
  the list marked Deleted in Plex: choose Not Synced to stop, or To Plex to bring the copy back into
  Plex. Needs a server restart, then reload the page.

- **Both Ways: the playlist's songs listed.** A Both Ways playlist's page now lists every song, as the
  other ways' pages do, marked when it's on both sides, with filters: All, Needs a Look, On Both, Only
  in Plex, Only on the service. The songs on one side still say why, with their buttons. Needs a server
  restart, then reload the page.

- **YouTube Music copies: a song put in as another video.** YouTube Music sometimes adds a song as
  a different video of it. StormAmp took that as the song not going in and the other video as one too
  many, so the copy was called wrong every night ("Can't Stump The Trump", with "Smoko"). Now it's taken
  as added, under that video, and kept as that. Both Ways too: it now remembers that video, so the
  next sync doesn't take the song for one removed on YouTube Music and take it out of Plex. Needs a
  server restart.

## 21 November 2026

- **Playlists synced with another service are set apart.** On each service's Playlists list, a Plex
  playlist that already syncs with another of your services (say, Both Ways with Tidal, seen on the
  YouTube Music page) is listed under "Synced With Another Service", greyed, saying how; change it on
  that service's page. One synced here as well says "also …" with how.
- **Sync Everything.** Above the service tabs, Sync Everything syncs every
  service you're signed in to (Tidal, YouTube Music, Spotify), all three ways each. One that isn't
  signed in or has nothing set to sync is said, and the rest still go.
- **Every sync holds back, not just Both Ways.** A copy of a Plex playlist on Tidal (or YouTube Music, or
  Spotify) that a sync would empty or cut down a lot at once is now held back too, like the other two ways,
  using the same setting (Settings in the Playlists list). The playlist says it was held; its page has
  Sync Anyway. Needs a server restart.
- **Services: one Playlists list, a menu for how each syncs.** Each service's page now lists every
  playlist once, with a menu: Not Synced, To Tidal (or the service), To Plex, or Both Ways. A playlist
  can no longer turn up in two ways at once. Changing from one way to another asks first and says what
  happens to the songs, and going from Both Ways to one way keeps the same two playlists rather than
  making new ones. One Sync Now and one "Sync every night" cover all of it. This replaces the three
  sections and the tick lists from earlier today. Needs a server restart.
- **Changing to Both Ways: the bigger playlist leads.** When a playlist copied one way starts syncing both
  ways, the first sync still keeps every song from both sides, but the order and the name now come from
  whichever has more songs. Needs a server restart.
- **Changing from Both Ways: sync once first.** The question now has a ticked box, "Sync both ways once
  first, so both sides match". With it, StormAmp syncs the playlist both ways one more time and only
  then changes it, so no songs come off. If that sync doesn't go through, nothing changes and the
  playlist says why.
- **Album and artist pages: buttons, not links.** Add to Playlist, Get Info, Edit Album, Share and Find
  On Tidal under an album's title (and the same row on artist, For You and Tidal pages) are buttons now,
  like Play and Shuffle below them, instead of coloured links with dots between.
- **Add to Playlist: a playlist synced both ways shows once.** It was listed under Plex and again under
  Tidal (or YouTube Music, or Spotify). Only the Plex one is offered now; the song reaches the other side
  at the next sync. Needs a server restart.
- **Services: Sync Both Ways has a tick list like the others.** In place of the drop-down, every playlist
  that could sync both ways is listed, from Plex and from the service, with the ones already syncing
  ticked at the top: tick one to start, untick to stop (you're asked first). New Playlist makes one in
  both, and "Sync every night" sits beside Sync Now.
- **Services: tidier sections.** Plex to the service, the service to Plex and Sync Both Ways are laid out
  the same way: a one-line summary, the Sync Now box, a filter, the list, and the longer explanation
  folded under How It Works. Each section has a line under it, open or shut.
- **Services: no gap between the sections.** On the Tidal, YouTube Music and Spotify pages, "to Plex" sat
  lower than the sections above it, leaving an empty band. It's spaced like the rest now.
- **Developer Mode no longer offers old test builds.** A server in Developer Mode still looks at its own
  folder of test builds, and one of them, made on 18 November, was offered as an update today. It didn't say
  which version of the code it was built from, so nothing could tell it would put three days of changes back.
  A build like that is now never offered, fetched or installed on a server that has its files put straight on;
  test builds that say they leave those files alone are offered as before. Needs a server restart.
- **Synced playlists keep names every service can take.** Tidal takes names of up to 250 characters, YouTube
  Music 150 and Spotify 100. A playlist kept in step with any of them now has a name no longer than that, in
  Plex too; with more than one, the shortest limit wins, so the name is the same everywhere. Apply in the
  editor says so instead of renaming one past it, and a sync that finds a longer name (renamed in Plex itself)
  shortens it in Plex. A long name no longer gets sent again at every sync. None of today's synced playlists
  is anywhere near the limits. Needs a server restart.
- **YouTube Music syncs say which song is wrong.** One playlist had failed every night since 17 November with
  "didn't come out right (2337 songs, expected 2336)": a song the sync took off was still there, because
  YouTube Music had turned the removal down and StormAmp didn't look at its answer. Now a refused removal is an
  error naming the song. A copy that comes out wrong names the songs it has too many of, or is missing. The
  playlist is read once more after a short pause before it's called wrong, as YouTube Music can briefly show
  it as it was. A greyed-out song that can't be removed gets a plain message, not a crash. Needs a server
  restart.
- **A playlist's buttons on a phone, in one row.** **Play** and **Shuffle** share the width, then three squares
  alike: Shuffle Settings, Add to Queue (an icon now) and Download. The download tick was left on a row of its
  own. A download under way or out of date still has its words, on the row below.
- **Shuffle Settings, tidied.** Its button now shows the shuffle sign (with a slider's knobs), and says
  **Shuffle Settings** beside it on wider screens. The settings themselves are the same, set out as Settings is:
  three sections (**Plays First**, **New Songs**, **Play More or Less Often**), each setting with a line about it
  and its control on the right, and a switch where there was a tick box.

- **Signing in can't be crowded out.** However many sign-ins are started from elsewhere, one that's part-way
  through is never dropped to make room, and people at home can always sign in. Needs a server restart.
- **Phone app: one more way another app could reach the player is closed** (an app giving itself the name
  Android uses for its own unnamed controls). Headset and car buttons are unaffected. Needs the new phone app.

From a line-by-line review of everything changed this week (needs a server restart; the Windows ones need the
new app):

- **Plays made while the Plex computer is off or asleep are kept and sent later.** They were being marked as
  counted and dropped.
- **Both Ways: when two things need a yes** (a song in twice, and a lot of songs gone, say), each is asked about
  in turn and then the sync goes through. It used to ask about one, then the other, for ever.
- **A copy on Tidal or YouTube Music that was emptied there** is filled again at the second sync, instead of
  being refused every night.
- **Owner PIN:** it's asked for before anyone's music is stopped, so Cancel changes nothing; Enter submits it;
  only wrong PINs count towards the limit, so the right one never locks you out; and it's cleared if the Plex
  server is changed.
- **Party links:** a houseful of guests on one internet connection can all join. Only codes that lead nowhere
  are limited.
- **Server Updates:** a release made a few hours after the one installed is no longer hidden from someone in
  another time zone, and a release that can't be used doesn't hide a good one below it.
- **Changing Plex servers:** if the shared-playlists file can't be written just then, the new server is still
  taken up (with nothing shared until it can be), instead of StormAmp being left with no Plex until restarted.
- **Saved files** are replaced in one step, so there's never a moment with no file there.
- **Windows app: the download folder is StormAmp's own.** Choosing one, the app only takes an empty folder (or
  one that was a download folder before) and says so: don't keep other things in it. The app keeps an index of
  what it has downloaded and only ever lists, moves or deletes those. A download you delete by hand just stops
  being downloaded. If the index is ever lost it's made again from the downloads in the folder, and any the app
  no longer needs are cleared, along with unfinished downloads left by a crash: nothing piles up unseen. A folder change
  that's cut short (the app closed, the power gone) is put back or finished the next time the app starts.
  Addresses on a home network or Tailscale no longer get the "not encrypted" warning.

Earlier the same day:

- **Both Ways: Sync Anyway is for the repeats, withdrawn songs or deleted side you were shown.** If any of
  those has changed since, it asks again.
- **Changing Plex servers, tighter again.** Choosing playlists to copy, Sync Now and looking a song up again
  all say which Plex server the page was showing, and are turned away if it has changed. A sync still going for
  the old server stops before its next change on the service and no longer clears choices made on the new one.
  Shared playlists aren't used at all until the server they belong to is the one in use.
- **Play counts:** an answer from Plex that was cut short is taken as counted (not counted again); a Plex that
  couldn't be reached at all is tried again.
- **Server Updates:** an installer that's been handed to the tray app to install isn't deleted by a later check
  for updates; and if the tray app couldn't start it, Install can be pressed again after a few minutes.
- **Windows app:** an unfinished download left behind when the app is closed suddenly is cleared the next time it
  starts.

Earlier the same day:

- **Both Ways: Sync Anyway is for the songs you were shown.** If more have gone from either side since the sync
  was held back, it's held again with the new numbers (Back to Plex already was). A page left open from before
  today's update has to be reloaded before Sync Anyway does anything.
- **A play is never counted twice.** Each play carries its own id from the first time it's sent, and the server
  remembers the ones it has counted across restarts. If Plex didn't answer when asked to count one, it's taken
  as counted rather than risk counting it again.
- **An older build with a higher number no longer hides a newer one** in Server Updates: the next one down is
  offered.
- **Changing Plex servers:** no sync starts while the change is being made; a backup that was already running
  for the old server can't touch the new one's choices; shared playlists say which server they belong to and
  are never used on another; a party being saved as a playlist while the server changes does nothing.

## 20 November 2026

- **An older build is never offered as an update.** A server is only offered a build made after the one
  installed, whatever its version number and whether or not it's in Developer Mode: a two-day-old test build
  numbered 1.0.0.2 was being offered over that day's own build. Needs a server restart.

A second look at today's fixes found more to tighten (needs a server restart; the Windows one needs the new app):

- **Sync Anyway does what you were shown, no more.** If the playlist on the service changed after a sync was
  held back, so that more songs would now go, it's held again with the new number.
- **A play counted while offline isn't lost** when the server is busy, you've been signed out, or the page has
  become someone else's: it's kept and sent the next time.
- **A kept queue with songs from this device in it** opens on the right song on another device.
- **Changing Plex servers, tighter.** A sync or a library read still going for the old server can't leave
  anything of it behind, old shared-playlist permissions can't come back from a spare copy, and songs fetched
  ahead say which server they came from.
- **A party saved as a playlist** that Plex only half made is finished by pressing Save again, not made twice.
- **Edit Album for a whole album:** what Plex kept as it was isn't counted as saved when other songs failed too.
- **Windows app:** in a download folder of your own from an older version, only songs StormAmp has a record of
  are taken as its downloads; moving the folder never deletes or takes over a different file with the same name.
- **A third look, tighter again:** Sync Anyway is for exactly the songs you were shown, not just how many; a play
  counted offline is sent with an id, so one sent twice is counted once and none is lost if the page closes;
  songs fetched ahead before today are fetched again rather than trusted; a party playlist Plex half made isn't
  made twice when Plex is slow to answer; a sync asked for just before a Plex server change does nothing on the
  new server. The Windows app also puts right the download list version 1.0.17 made for a folder of your own.

Fixes from a full check of StormAmp (all need a server restart; the phone and Windows ones need the new apps):

- **Back to Plex won't empty a Plex playlist by mistake.** If the other service sends back an empty list for a
  playlist that had songs, nothing is changed and it says so. A sync that would take a lot of songs out of the
  Plex copy (as many as Both Ways' safety check allows, and at least 3, or all of them) is held back; the playlist's page then has **Sync
  Anyway**, for when that's right. Tidal Backup is careful the same way with an empty read from Plex.
- **A nightly sync that didn't start is tried again the next night** (Back to Plex and Both Ways said it had run).
- **Saved files can't be left half-written.** StormAmp's settings and lists are written in one step and the
  previous copy is kept; a damaged one is set aside and the last good copy used. Once a day all of them are also
  zipped into the data folder's backups\state, the last 7 days kept.
- **Changing Plex servers starts the links afresh.** Back to Plex, Both Ways, Tidal Backup and shared playlists
  forget the old server's playlists (a copy of each is kept), so nothing is matched to the wrong one. A library
  read still going for the old server is thrown away.
- **A new playlist that Plex only half made** is said as not checked, with its id, instead of a failure that
  made a second one when tried again. Pages of a big library that Plex sends back empty are an error, not the end.
- **Edit Song Info sends only what you changed**, and a bulk edit names the songs that weren't changed.
- **Offline changes are played back as you made them.** Taking one copy of a song out while offline takes out
  that copy, not every one. Plays saved offline are each sent once. Songs fetched ahead for one server aren't
  played after switching to another.
- **A queue with songs from this device** (your own music, on a phone or the Windows app) is kept for the
  others with just its library songs, and says "On This Phone" or "This PC".
- **Owner PIN** (Settings › Owner PIN, for the owner): off until you set one. Once set, someone else on a shared
  device (a TV, a tablet) needs it to switch to you in Who's Listening. It's a lock against family, not against
  someone with the device's browser tools.
- **A page that still shows someone else** after the browser was signed in as another person can't change
  anything (it says to reload), so nothing is done under the wrong name.
- **Sign-in is harder to block.** Many sign-ins started from one address let go of their own oldest, not
  everyone's. Party codes can't be found by trying lots of them, a party that isn't open to guests looks the same
  as no party to someone not signed in, and a guest who has left is let go after half an hour. The watch's
  sign-in and the app's home check are limited too.
- **Share link previews end after a year** (making the link again starts it afresh).
- **The app's problem report** (from a phone) is limited in size and how often, and no longer includes the
  names of your own music on the device. The Windows app doesn't send one.
- **The Libation helper being busy** says so plainly.
- **Books (Audiobookshelf):** after signing in again, nothing from the old sign-in is shown.
- **Folders:** "/" can be used as a folder on the server.
- **Windows app:** choosing a download folder that already has your own files in it is now safe: StormAmp only
  lists, moves or deletes the songs it downloaded itself, and it warns you before using an unencrypted http://
  address on the internet.
- **Phone app:** a queue sent from the phone shows "On the Phone"; its log says only what kind of error a song
  had; only real Android Auto, Google Assistant and StormAmp watch apps can use the player; Install on Watch
  checks the watch app is StormAmp's own; and it warns you before using an unencrypted http:// address on the
  internet.

- **Edit Song Info and Edit Album: every field Plex lets you change.** A song now also has your rating, mood,
  collection and label, and under More its date added and critic and audience ratings. An album has sort title,
  record label, review, your rating, styles, moods, collections, labels and a background picture as well as
  its title, album artist, release date, genres and cover. **Edit Album…** is in an album's ⋮ menu too.
- **A song's album details can be put right.** A song's editor shows its album and album artist, with **Edit
  This Album…** to fix the album's own details (for every song on it). Plex can't move one song to a
  different album, so that isn't offered.
- **A save that fails part-way changes nothing.** What had already gone in is put back, and the editor says
  so and keeps what you typed. Needs a server restart.

- **Shuffle Settings: All Their Songs First.** Under Favourite Artist, tick **All Their Songs First, Then
  the Rest** and a shuffled playlist plays every one of that artist's songs in it before anyone else's
  (the Favourite Song still goes first). Android Auto and the watch need the new phone app.
- **Shuffle Settings: Recently Added First, more choice.** **Which Songs** says which count as new: those
  added in the last week, 30 days, 90 days or year, or the newest 10, 25, 50 or 100. Only those come up
  sooner; the rest shuffle as usual, and if nothing's been added lately, nothing is moved up. **Start With
  the Newest** plays the newest song first, if any count as new (your Favourite Song still goes before it).

- **Icons drawn alike across the app.** Every button icon now has the same line weight (Edit Mode,
  Back and Forward, the device icons and the audiobook icon were thinner or heavier than the rest). The
  queue icon lines up with the favourite's, the shared-playlist mark matches the Share button, and a
  playlist with no picture shows the playlist icon instead of a blank square. The favourite's star is a
  little smaller and sits level with the top line, so the icon no longer looks higher than its neighbours.

- **The icons beside Filter Playlists line up.** Favourite, Edit Sections and Edit Mode now share the
  same three lines, spaced and weighted alike (the same icons elsewhere too).

- **★ Favourite after Stop plays your favourite again.** In the phone app, after Stop it said it was
  carrying on with it and played nothing. And Stop on the Now Playing screen in the app only paused: it
  stops now, as the player bar's does.
- **Bigger buttons under a playlist's name on phones** (★, pin, edit, share, add, Plex), further apart,
  for easier tapping.

- **The watch's ▶ with nothing queued plays something.** It plays your favourite playlist, shuffled, or
  if you haven't chosen a favourite, one of today's For You mixes. Needs the new phone and watch apps.

- **Shuffle Settings: pick the Favourite Song on the playlist itself.** **Choose…** (and **Add Song…**)
  now take you to the playlist, where you can use Find in Playlist and tap the song, instead of scrolling
  a long drop-down list. A song's ⋮ menu says **Set as Playlist's Favourite Song**, and **Reset** is a
  proper button.

- **Shuffle Settings for each playlist.** The new sliders button beside a playlist's **Shuffle** (or
  **Shuffle Settings…** on its ⋮ in the list) lets you pick a **Favourite Song** that always plays first,
  a **Favourite Artist** (one of theirs first, if there's no Favourite Song), **Recently Added First**
  (newest in the library, or the songs last added to the playlist), and artists or songs to play **More
  Often** (twice each time through), **Much More Often** (four times), **Less Often** or **Never in
  Shuffle**. **Reset** clears them. They're yours on every device, and Android Auto, the watch, the TV and
  Home Assistant shuffle the playlist the same way. A playlist with settings shows a dot on its Shuffle
  button. Playlists without any shuffle just as before. Needs a server restart (and the next Android app
  for the car and watch).

- **Play From… on every song's ⋮ menu.** It lists the playlists the song is in; pick one and that
  playlist plays from the song, the songs after it following in the playlist's order, just as if you'd
  opened the playlist and tapped the song. Or choose **Shuffle the Rest** to start with the song and
  shuffle the others. Playlists shared with you count too, even ones you can only listen to, and in the
  Android and Windows apps so do the phone's (or PC's) own playlists. Needs a server restart for the
  playlists shared with you to listen to.

- **Downloading is for the apps now, not web browsers.** The Android app and the Windows app download
  as before, and so does an iPhone or iPad with StormAmp added to the Home Screen (there's no iPhone
  app, so that is the app there). In any other web browser, and in a plain Safari tab on an iPhone, the
  Download buttons and menu entries are gone, for playlists, albums, single songs, audiobooks and
  ebooks, and so is Download quality in Settings. Anything a browser downloaded before is still there
  and still plays; it can be removed (one at a time, or with Settings › Remove All Downloads, which
  stays for as long as there's something to remove), but not downloaded again there. The few songs
  kept ahead of the queue for dead zones are unchanged. On an iPhone in Safari, Settings says how to
  add StormAmp to the Home Screen to get downloads.

- **Read-along text no longer stops as "failed" now and then for no reason.** Saving its progress
  could collide with the page asking how it was coming along. Needs a server restart.

- **Developer Mode, in Settings › Server Updates.** Off unless you turn it on. It's for people
  changing StormAmp's own code or running a fork: your own work goes straight onto the server, and
  StormAmp's releases stop being looked for or installed, since an update would replace that work.
  Turn it off to go back to releases. Nothing changes if you never touch it. Needs a server restart.
  While it's on, **Check for Updates** isn't in the tray icon's menu (that part comes with the next
  server install, as the tray app does).

- **Settings › Remove All Downloads.** Deletes everything downloaded on the device you're on (songs,
  playlists, albums and books) in one go, after asking twice. Your library and playlists aren't
  touched, and music that's on the phone itself is left alone.

- **Downloads from a Plex server you've changed away from are set aside, not played.** Another
  Plex server numbers its songs differently, so an old download could have played in place of a
  different song. Now they're hidden while the app is on a different server (and back if you return
  to the old one), and nothing new downloads until you remove them. The app asks once, when it
  first finds itself on the other server: **Remove Them** or **Keep Them Hidden**; later it's in
  **Settings › Old Downloads**. Books and music on the phone aren't affected. The phone app's own
  player and Android Auto leave the old ones alone too (needs the updated app). The watch does the
  same for music kept on it: **Library › On this watch** says so and has **Remove Old Music**
  (tap twice).

- **A downloaded book no longer starts from someone else's place.** With no connection, a second
  person on the same device opening a downloaded book was resumed from where the first person was
  up to (and saw it as finished if they had finished it). Now it starts from their own place. The
  phone app's own player still keeps one place per book for the device.

- **Switching who's listening in one tab is followed by the browser's other tabs.** They used to
  keep showing the person before while everything they did went as the new one. Now a tab left
  behind stops its music and starts again as whoever's signed in.

- **After switching who's listening or logging out, the browser asks the server again** for a
  book's ebook or audio, covers and playlist posters, where it could have handed over the copy it
  kept for the person before. Needs a server restart.

- **Audible's status only names a book that's yours.** While a check that included your account
  was downloading someone else's book, it showed that book's title and author. It now says
  "Downloading other people's books first…". Needs a server restart.

- **The phone, watch and Windows apps now make sure the home address really is your server** before
  sending it anything. They used to trust whatever answered at that address, so on someone else's
  Wi-Fi a device at the same address could have been sent your sign-in. Nothing to set up; it applies
  when your web address is https. Needs a server restart and the updated apps (an app from before
  this carries on as it did until it's updated).

- **Read-along text is only shown for books you can see in Audiobookshelf.** Someone with Books
  turned on who knew a book's id could read its text even if Audiobookshelf didn't let them see the
  book. Needs a server restart.

- **Stopping read-along text and starting it again straight away works.** The new request could be
  dropped and shown as failed. Needs a server restart.

- **Signing a device out ends what it could still play.** A TV or Chromecast could keep fetching
  songs and covers for up to 12 hours after its device was signed out. Needs a server restart.

- **Signing in to Audiobookshelf as a different account can't be undone by the old one.** If the
  old sign-in was being renewed at that moment, it could put itself back. Lists kept for the old
  account are dropped too. Needs a server restart.

- **Two first-time Plex setups at once can't both finish.** The second is told the server was
  changed and to start again. Needs a server restart.

- **A nightly sync to Tidal, Spotify or YouTube Music no longer misses a night** when one of that
  service's other syncs (from the service, or both ways) happened to be running at the time. It now
  waits and goes once that one's done. Needs a server restart.

- **A sync or a playlist backup can't get stuck until the server's restarted** if saving its record
  failed once (a full disk, or another program holding the file). Needs a server restart.

- **Songs played with no connection are counted for the right person.** Opening the app with the
  server out of reach, then playing downloads, counted those plays as the owner's: on someone
  else's phone they were never sent. They're now counted for whoever was last signed in there.

- **Reworked the Reanimation mech and Diamond Eyes owl in Flow and Waves.**

- **Removed stray lines across the Majin M in Waves.**

- **Smoothed the Private Music snake in Waves.** The cover's coiled silhouette now has a tapered neck, a defined face and softer motion.

- **Smoothed the traced lines on the Hybrid Theory Winged Soldier in Flow.**

- **Refined Shenron in Waves and Flow.** The Dragon Ball Z dragon has a clearer face, swept antlers and flowing whiskers.

- **Added the Dragon Ball Z logo to Waves and Flow.** Waves gives it depth, and Flow draws the flat outline.

- **Goku's Capsule Corp spaceship replaces the old Waves space pod in Dragon Ball Z.**

- **Added the Hybrid Theory Winged Soldier to the Linkin Park theme in Flow.** The
  traced flag and wings pulse with the bass.

- **Android Auto: the cover on screen is always the song playing now's.** Sometimes the car kept showing
  the song before's album art after it had moved on to the next song - the title and artist changed, the
  picture didn't. The cause: Android Auto keeps the last picture it managed to load, and StormAmp handed
  the car no picture at all whenever a cover couldn't be fetched in time (no signal in the car, the server
  asleep, that cover not on the phone yet) or the song had no cover in the first place. It now always hands
  over a picture of its own: the cover when it can be had, and otherwise a plain grey square with a music
  note - so a song's picture is never the song before's. Three other things make a missing cover much
  rarer: the covers of the songs coming up are fetched before they're wanted, so a song change doesn't wait
  on the server; a downloaded playlist's covers are now kept beside its songs, so they're there in the car
  with no connection at all (and are cleared again when the playlist isn't downloaded any more); and an
  answer that isn't a picture - an error page, say - is no longer kept as though it were a cover. Needs the
  new Android app.

## 19 November 2026

- **Added Cyberdemon, Mancubus and Icon of Sin to the Doom theme in Waves.** The meshes include mechanical and facial details that become visible as they turn.

- **Cleaned up stray lines on the Cacodemon in Waves.**

- **Remodelled the Power Rangers zords and the Doom Cacodemon in Waves.** The seven zords have revised silhouettes and viewing angles. The floating demon has a more prominent eye, swept horns and a jaw that opens with the music. Both use the Waves glow and trails.

- **Finding out why the iPhone app shuts itself down after a few hours.** The app vanished and came back
  twice this week - at 63 songs on Wednesday and 64 today, both around four hours of playing - needing a
  tap to carry on from where it was. Reading the log of every page the iPhone has run this week shows
  it isn't how long the app has been open (one page lived eighteen hours), how much was read from the
  phone (one page read 6 GB in a quarter of an hour and lived: the same song over and over), the
  visualiser (Wednesday's never ran it) or the downloads fault that sometimes stops kept copies being
  read (neither of the two had it). What the two have in common is the number of songs played: about
  sixty. Nothing in StormAmp itself holds on to a song once it's finished, so it looks like Safari's own
  memory for the sixty-odd copies read into it. StormAmp now writes down what the app is holding as it
  plays - songs played, how much has been read into memory, how many copies are open, the queue's
  length, how long it's been open - so the next time it happens the cause can be read rather than
  guessed at, and a fix aimed at the right thing. Shows once the app or page is reloaded.
- **The Power Rangers zords in the visualiser are built to the real ones' proportions.** In the Waves
  visualiser, the Power Rangers theme shows the seven zords. They used to be thin, rough box models; a
  first redraw today traced them as rounded lengths, which came out puffy and was taken back. They are
  now built afresh from flat-sided parts, each one measured off the zords' own front and side pictures.
  The Tyrannosaurus is heavy-legged with a block of a body, a big head and its jaws open; the Mastodon
  is a great box on four legs with long feet, flat ears, curling tusks and its trunk; the Triceratops
  is a wide tracked machine with its frill, horns and the gun for a tail; the Sabre-Toothed Tiger has
  the wheels at its shoulders, long fangs and a straight tail; the Pterodactyl has its hull, raised
  swept wings and crest; the Dragonzord has the shields on its shoulders, the round plate on its chest
  and its tail curling round to the drill, point up; and the Megazord is broad and stocky, with wide
  shoulders, big forearms, heavy legs, its horned helmet, the V on its chest and its sword. They move
  with the music as before. Shows once the app or page is reloaded.
- **The player bar no longer jumps back to the start when the app is reopened.** Opening StormAmp again,
  the song and the place in it came back, but for a moment the bar and the time beside it dropped to 0:00
  and then jumped to the right place - because the player's own clock reads 0:00 until the song has been
  read far enough to move it to where you were. The bar now holds the remembered place until the player
  really is there, so there's nothing to see. The same dip happened whenever a song's copy had to be read
  again part way through, and that's gone too. Shows once the app or page is reloaded.
- **After a phone call, the music comes back on an iPhone.** When a call (or Siri, or another app) took the
  sound away while the phone was locked, the music stopped and stayed stopped: the lock screen's play button
  then did nothing at all - its timer ran with no sound and after a while it said "not playing". The cause is
  that once the sound stops and the screen is locked, Safari freezes the web app within seconds, and the lock
  screen's buttons are answered by the web app, so there was nothing left to answer them. StormAmp now notices
  when the sound was taken away rather than paused, and starts the music again straight away - so a short
  interruption, such as a notification or the car taking over, no longer ends the listening. A long call still
  outlasts the web app and nothing in the page can run while it's frozen, but now simply opening StormAmp
  carries the song on from where the call stopped it, with no need to press play. A pause you asked for, on the
  lock screen or in the app, is left paused as before. Shows once the app or page is reloaded.
- **Android app: a playback log.** The app now writes down what its player does and why: each command and
  where it came from (the screens, the car, a watch, another StormAmp), every jump in a song, the sound being
  cut and started again, and any song that wouldn't play. It's kept on the phone and sent to your StormAmp
  when it can be reached, where it shows in the server's log. Songs on the phone itself are never named in it.
  It's for finding the cause of short silences heard on Android Auto. Needs the new Android app.
- **Big songs kept on an iPhone no longer stutter.** On a lossless song kept on the phone, Safari reads it in
  bursts a few seconds apart rather than steadily, which looked to StormAmp as though the reading had stopped: it got
  the other player ready with a minute of music still read ahead, read the whole copy (187 MB on one song) into memory
  to do it, then let it go as soon as the next burst arrived - over and over, about every six seconds. That churn is
  what made the music stutter. It now gets the other player ready only when the music is near the end of what has
  actually been read, and leaves the reading alone for a while after it carries on. Songs where Safari really does stop
  reading part way still carry on from the other player as before, a little later and with less of the reading wasted.

## 18 November 2026

- **The deploy keeps out of an update's way.** On the PC StormAmp is built on, putting changed files onto the
  server no longer happens while an update or roll back is being carried out, when a restart could make the
  update look as if it had failed: it waits, and goes on by itself as soon as the update is done. One gap is left on that PC and is now written down: rolling back puts the
  whole earlier folder back, the server's own newer files included, until the next change (or running
  `tools\deploy_local.ps1`) puts them right. Nothing is lost, since the work itself isn't kept on the server.
  A task that checked for this every five minutes was tried and taken off again the same day - a lot of
  reading and writing for something that rare; `tools\deploy_task.ps1` can still add it. Nothing changes for
  anyone else's server.

- **An update can't undo newer work on the server it's built on.** On the PC StormAmp is built on, the server's
  own files are put straight onto it as they're changed, so they're usually newer than the copies inside an
  installer that took minutes to build - and an update put the older ones back, once, without a word. A
  development build's installer now leaves those files alone altogether and only brings the parts a file copy
  can't (the tray app, Python, FFmpeg): each file has one thing that writes it, so there's no working out which
  is newer to get wrong. An installer that does replace them - a published release - is held back there with the
  reason shown, and if anything ever replaces one anyway, the next change puts it back and names it. Tried with
  real installers, into a folder of their own. Nothing changes for anyone else's server, and rolling back still
  works, since going back is the point of it.

- **A development pathway for updates, so building StormAmp doesn't mean publishing one.** Until now a new
  version only reached a server by being published on GitHub and fetched back, which is a long way round for the
  PC the build was made on. Now `installer\dev-release.ps1` builds a signed version straight into a folder here
  and points this PC's server at it: it turns up in **Settings › Server Updates** and installs exactly as a
  published release would, so the way everyone else gets a version is the way it was tried. `dev-install.ps1` is
  the short way — build and install, no release at all. Nothing is trusted more loosely: a version from a local
  folder still has to be signed with StormAmp's key, and its installer still has to match the signed size and
  checksum. (For anyone hosting a server, nothing changes: versions come from StormAmp's own releases.)

- **Check for Updates is in the tray menu now.** Right-click StormAmp's icon beside the clock and it asks the
  server to look for a new version straight away, instead of waiting for the every-six-hours look. A notification
  says what it found: that you're up to date, which version is out, or why it can't look. Updates are still
  managed in the app — **Settings › Server Updates** is where one is fetched, installed, skipped or rolled back,
  the way Plex does it — the tray just asks for the look. Needs a server restart (and the tray app comes with the
  next install).

- **The Editor is a switch on your playlists now, not a tab.** There's no **Editor** tab in the
  header any more: the **Playlists** tab and a playlist's own page go into Edit Mode instead, with a
  new switch — the playlist's three lines with a pencil on them, where the favourite button has them
  with a play triangle. It sits beside the **Filter playlists** box and beside a playlist's name, and
  it lights up amber while Edit Mode is on, so a glance tells you which side you're on. Turn it on
  and the playlist you're looking at opens in the editor; turn it off and you're back on its playing
  page, same playlist, music still going. Everything the Editor tab gave is there as before, **+ New**
  and **Import…** included. Back, forward and the tab's own memory of where you were all keep Edit
  Mode with them, and an editor with changes you haven't applied still asks before it lets go. On a
  narrow phone, and in the list beside an open page, **+ New** and **Import…** now take a row of their
  own so the Filter box keeps its width. If you'd hidden or moved the Editor tab in
  *Settings › Look › Tabs*, it's simply gone from that list.

- **An unattended update can't get stuck on a message box.** The server installs its own updates
  silently, with nobody watching; a few of the installer's messages about the data folder could still
  appear and sit there waiting to be clicked, which would have left the server off until someone
  noticed. A silent install now works all of that out before it starts, puts nothing on screen, and
  writes why it stopped to its log.

- **Installing StormAmp no longer interrupts you twice.** If StormAmp is running when the installer
  starts, it now offers to close it for you and carry on, rather than telling you to go and close it
  from the tray yourself. And it offers the data folder your StormAmp already uses - wherever it's
  installed - so installing into a new folder keeps your settings, people and caches instead of
  starting afresh; with nothing to go on it suggests `StormAmp Data` in your user folder. Choosing a
  folder that holds StormAmp's own program files is now turned down, with what to choose instead.

- **StormAmp the server is an installed Windows app now.** Installed with
  `StormAmpServerSetup.exe`, it has a **StormAmp Server** entry in the Start menu (and on the desktop
  if you ask for it) and in **Apps & Features**, with its icon, its version and an uninstaller, like the
  StormAmp Player does - rather than something you start by hand from its folder. Clicking the Start menu
  entry opens StormAmp in your browser whether or not the server is already running: it used to say "look
  for its icon in the system tray" and leave you to it. Where it installs, where it keeps its data and
  whether it starts with Windows are all still your choice, on every install.

- **Opening with StormAmp off now says so.** The app (Windows, Android or a browser) opens from its own
  kept copy, so with the server off it used to look like an ordinary app with an empty library and said
  nothing at all. Now a bar across the top says StormAmp can't be reached, with **Try Again** beside it
  (and **Change Server…** in the Windows app), and says whether there's anything downloaded to play
  meanwhile. It goes by itself when the server answers again. The same bar now shows when the connection
  is lost while you're listening, where it used to be a small note in the playlist list that a phone
  doesn't always show; its **Reconnect** button is now **Try Again**.

- **Show On Discord now shows your own covers** (Windows app). Discord fetches the cover picture
  itself, so a song from your library used to be looked up by name in Apple's public music search -
  which answered Poppy's "Am I a Girl?" with a Joe record, and that cover went up on your profile.
  Your StormAmp now hands out an address for that one cover instead, so your library's songs show
  their real covers. Where it can't (something not in your library), the lookup is still there, but
  an answer is only used when it really is that song - otherwise no picture at all. Needs a server
  restart and the new Windows app.

- **Archived queues:** stopping or clearing the queue now says "Queue archived (12 songs)" rather than
  "12 songs kept", and its **Undo** is now **Restore Queue**. Beside it, **Delete Archived** removes that
  archived queue (after asking), on this device and the server. Recent Queues is now **Archived Queues**,
  with an **Archive Queue** button to keep the queue as it is any time, and **Settings › Playback › Auto
  Archive Queues** turns off the archiving on its own (on each device). A queue archived by hand says
  "Archived by hand" on other devices once the server's been restarted.
- **View, as in Windows Explorer:** the library's pages, Books and the playlists (where they're a page
  of their own) have a **View** button: **List**, **Tiles** (as before), **Grid** or **Large Grid**, with
  the pictures bigger in the grids. Each keeps its own choice on each device.
- **Editor tab on a computer:** like Playlists, it opens the playlists across the whole window.
- **Play on… while controlling another player:** choosing this device now always asks first. Before,
  if nothing was queued here it brought the other player's music over straight away. Now you can
  **Bring** it here, keep this device's own queue, or **Leave It** playing where it is and just stop
  controlling it. Reload the app or page to see it.
- **Playlists tab on a computer:** it now opens your playlists across the whole window, with bigger
  pictures, instead of only putting the cursor in the filter box beside the library (which looked
  like nothing happened). Picking a playlist, the Library tab or the StormAmp logo goes back to the
  usual list beside the page. Reload the app or page to see it.
- **Library search:** a search with one word that's nowhere no longer brings back nearly the whole
  library when the other word is tiny ("e qqqq" found everything with an "e" in it). The word that
  is kept has to be a real one now. Needs a server restart.
- **Tidal on an artist's page:** an EP or album you already have no longer shows as missing when
  it's a collaboration (Plex names only the lead as its artist). Needs a server restart.
- **Following:** artists whose name reads like two ("Simon & Garfunkel", "Tyler, The Creator")
  won't have recent releases announced a second time after yesterday's change. Featured artists
  are read more carefully too: "A Feat of Clay" names nobody, and "feat. Bob - Remastered 2011"
  names just Bob. Needs a server restart.
- **Edit Info:** Fix The Whole Album with a vinyl release (sides A1, A2, B1...) now lines the
  titles up with the right songs instead of side B's landing on side A's. A genre with a comma in
  it ("Folk, World, & Country") is kept as one, not split up whenever the album is saved. A
  picture can only come from the information providers' own image addresses. Needs a server
  restart and a page reload.
- **iPhone:** a next song readied while the phone was locked can't get in the way later (after a
  skipped-ahead copy took over, or after Stop). Page reload.
- **Windows app, Show On Discord:** a wrong Application ID now says so in Settings instead of
  "Discord isn't running", and a stuck Discord can't hang it. A cover that couldn't be looked up
  because the internet was down is tried again later, not left off for a week. Needs the next
  Windows app build.

## 17 November 2026

- **Recently Downloaded:** older downloads now read as what they are instead of "Tidal album
  65089317". Downloads from before StormAmp started keeping each one's name had only a number
  once Tidarr's own queue had been cleared, so they never found their album or song in the
  library and all said "Not in Plex yet". StormAmp now asks Tidal what they are and keeps the
  answer. Needs a server restart.
- **Following and the Tidal pages:** a single you already have no longer shows as a new release
  to download when it's a collaboration. Plex names only the lead as the album's artist ("Bullet
  for My Valentine") where Tidal names everyone on it ("Bullet For My Valentine, Will Ramos,
  Lorna Shore"), so the two looked like different records. Needs a server restart.
- **Edit Info:** a song's **Year** box now shows the album's year greyed out in it when the song
  has none of its own, which is how most songs are — before, it just looked blank. Typing one
  still gives that song a year of its own, and that does lock (checked on a real album).
- **Edit Info:** an album now has a **Release Date** instead of a Year. Trying it on a real album
  showed that Plex takes a year but keeps no lock on it, so it could drift back on the next
  refresh; the release date is the field Plex's own editor keeps, it does lock, and Plex works the
  album's year out from it. It wants a whole date (2003-03-24) and refuses a bare year rather than
  putting the album on the 1st of January. Look Up fills it in from MusicBrainz and Tidal, which
  give whole dates. Songs still have a Year. Needs a server restart.
- **Edit Info:** changing **genres** no longer claims Plex refused them when it only handed them
  back in a different order. And if Plex ever does take a value but drop the lock, the editor says
  so instead of showing a padlock that isn't there. **Album artist** was an open question: it does
  go in and moves the album to that artist, though Plex keeps no lock on that either.
- **Edit Info (the owner):** change a song's, album's or artist's details without going to Plex.
  It's beside Get Info on an album's and an artist's page, in a song's ⋮ menu, and on the Get Info
  window. Songs take a title, artist, track and disc number, year and genre; albums a title, album
  artist, year, genres and cover; artists a name, biography, genres and picture. Every field you
  change is locked so Plex's next refresh leaves it alone, with a padlock to say which and
  **Unlock** to hand one back. After saving, the item is read back from Plex and anything Plex
  wouldn't take is said plainly (an album's artist often is one of those: Plex ties an album to its
  artist through the files' tags). The change shows in the library straight away. Needs a server restart.
- **Look Up:** in the editor, ask MusicBrainz and the Cover Art Archive, Wikipedia, Tidal,
  TheAudioDB, Last.fm or Discogs, and see what each has beside what Plex has now, field by field —
  take one line, a whole match, or just the cover. MusicBrainz, the Cover Art Archive and Wikipedia
  need no key and Tidal uses your own sign-in; the others want a key you make yourself and paste
  into **Settings › StormAmp › Information Providers**, where you also choose who Look Up asks.
  Keys are kept encrypted on the StormAmp PC and only ever sent to the provider they belong to.
- **Fix The Whole Album (and Artist):** take one match for everything at once — the album's fields,
  its cover, and each song's title and year — shown first as a list of every change with a tick box
  on each, and nothing written until you press Apply Changes. Songs are lined up with the provider's
  running order by disc and track number; any that don't line up are left alone and said so.
- **Covers and pictures:** choose a picture from a provider's result, or a file from your device
  (JPEG, PNG or WebP, up to 8 MB).
- **Recently Downloaded (the owner):** a new first row on the Library page listing what StormAmp
  has had Tidarr download lately, newest first, so you can go straight in and fix its details.
  Each row says what it is, when it came in and who asked for it, is tagged with anything the
  library is missing for it (Year, Art, Album Artist), and has **Edit Info** — which opens the
  editor on that very item — and **Open In Library**. Choose **7 Days**, **30 Days**, **90 Days**
  or **All** (what's downloaded is kept 60 days); your choice is remembered. An album and its
  songs are one row, not a row each, and one Plex hasn't scanned yet says where it is instead
  (downloading, waiting in Tidarr, or Tidarr couldn't get it). Only the owner sees it, and the
  server refuses it to everyone else; your own Read API key can fetch it (`GET /api/recent`).
  Needs a server restart.

- **Parties:** each person in a party has a small round picture by their name, and by "added by"
  in the queue: their Plex picture if they have an account, else the first letter of their name
  (guests). Pictures need a server restart; until then everyone shows their letter.
- **Parties:** in someone else's party, with nothing of your own playing, a small bar where the
  player would be shows the party's song (no controls: it isn't playing on your device). Tap it to
  open the party. Playing something yourself puts the usual player back; stop it and the party
  bar returns.
- **Recent Queues while you're controlling another player:** Now Playing now has **Recent Queues**
  beside Up Next and Lyrics, so it's there whether the music is playing here or on your TV, your
  phone or another computer — the list says which player each queue was on. Pick one while you're
  controlling another player and it goes back on that player, from the song it was up to, instead
  of starting here. Now Playing's play queue button no longer leads nowhere while you're
  controlling another player: it shows that player's Up Next. (Reload the app or page.)

- **Recent Queues works on a phone, and the play queue reads better:** on a phone, tapping
  **Recent Queues** or **Clear Up Next** in the play queue did nothing — the tap was taken for a
  swipe up on the player bar, which opened Now Playing instead. A touch in the queue panel is now
  the panel's own. The panel's header is tidier too: "Play queue", the small round buttons and ✕
  on top, then **Recent Queues** and **Clear Up Next** side by side underneath, instead of the two
  drifting onto lines of their own. (Reload the app or page.)

- **A collaboration is its own record:** "Hey There Delilah feat. LØLØ" (2026) was being taken for
  Plain White T's "Hey There Delilah" of 2006, so whichever one you had, the other showed as yours
  already - on Tidal's results, on an artist's page, and in New Releases. Everyone a release names
  now counts, whether Plex puts the guest in the name or Tidal among the artists. A guest only the
  service names still counts as the song you have, because Plex often drops one. (Needs a server
  restart.)

- **Tidal things look like Tidal, and your own copy is one tap away:** anything from Tidal now
  carries a **TIDAL** badge - search results, song rows, and the top of a Tidal album's or artist's
  page, including the trail you came by - so a Tidal album is never mistaken for one of yours. When
  you already have it, **Open In Library** (on the page, and on the rows) opens your own album or
  artist, and a song you have opens on your album with the song in view (its ⋮ has it too). On an
  album you only have part of, each ✓ opens the album your copy is on. A library album's page now
  has **Find On Tidal** as well, for the other direction. (Reload the app or page.)

- **Library search:** a word that isn't in any of the names Plex holds no longer hides everything
  else. Searching "hey there delilah lolo" when Plex credits only Plain White T's now finds the song,
  with a line above the results saying "lolo" was left out. Nothing changes when every word does
  match. (Reload the app or page.)

- **A download shows up where you are:** when Plex has scanned in something you downloaded with
  Tidarr, the Library page you're looking at is drawn again by itself, so the song joins your search's
  results and Tidal's row turns to "You have it" without searching again. Bringing the app back after
  it's been away (the phone's screen off, say) catches the downloads up straight away, rather than
  waiting for its next check. (Reload the app or page.)

- **Windows app — Show On Discord:** your Discord profile can show what you're playing, the way it
  does for Spotify: "Listening to StormAmp" with the song, who it's by, the album cover and a progress
  bar. Off until you turn it on in **Settings › App › Show On Discord**; Set Up… there says how to make
  the free Discord application it needs (a couple of minutes, and StormAmp never asks for your Discord
  password). It works beside the Discord app on the same PC only — Discord gives a server or a phone no
  way to set your status — so each person turns it on on their own PC, for their own Discord, and
  nobody else's music shows on yours. Covers for songs from Tidal, Spotify and YouTube Music come from
  those services; covers for your own library are looked up by name in Apple's public music search,
  because Discord has to fetch the picture itself and your StormAmp isn't open to the internet.
  It follows whatever you have music on, not just this PC: if your phone or a TV is playing and the
  PC isn't, that's the song your profile shows (a player left paused is ignored).

- **Parties:** the **Guests can search Tidal** box only shows for a host who can search and play
  Tidal themself. Ticked, the guests can search and add from Tidal for that party (needs a server
  restart for the server to refuse it from anyone else, and to stop it if the host's Tidal is taken away).
- **iPhone lock screen:** the player should stay there with previous and next buttons, instead of
  sometimes vanishing or showing skip 10 s buttons. And next or previous there, with the phone
  locked, no longer starts the song and then stops a few seconds in, and the lock screen should
  show pause (not play) while the new song plays.
- **Add to Playlist:** everyone sees their own Tidal, YouTube Music and Spotify playlists there,
  for each service they're allowed and signed in to (before, only the owner did).
- **Opening a playlist is quicker,** most of all on a phone: the header's tabs aren't measured
  again each time when nothing in the header has changed.
- **Windows app:** in Add to Playlist, the PC's own playlists are under "On This PC", not
  "On This Phone".
- **This changelog,** in the guide.
- **A playlist's buttons on a phone** are slimmer: Play, Shuffle and Queue are smaller, and
  Download / Downloaded is a small icon at the end of that row (an update still says so in words).
- **Phones:** a playlist's sort box has no "Sort" label beside it, so it's wider.
- **The guide on a phone:** the header is one row above the search, and Contents is a grid of
  two columns that opens at the part you're reading.
- **Settings › StormAmp › What's New** opens this page.
- **Adding songs to a playlist** (its **+**) opens the library itself, with a bar saying which
  playlist: search, artists, albums and ⋮ all work, and each song has a **+** beside its ⋮ (tap
  its ✓ to take it out again). An album adds in one go. **Done** goes back to the playlist, and
  the search used for adding is cleared (it stayed in the search box, and clearing it then left the
  playlist for the library).
- **Fixes from a check of the whole app** (server changes need a server restart; the phone and
  Windows apps' fixes come with their next versions): confirm-twice buttons in Settings, Services and
  People really ask twice again; a slow playlist no longer replaces one opened after it; downloaded
  books open offline after an update; same-named playlists each get their own nightly backup; update
  checks keep going after an odd error; errors that used to be silent are said; and a few safety fixes.
- **The bigger fixes from that check** (server changes need a server restart):
  - **Both Ways:** the first sync no longer empties a YouTube Music playlist that YouTube Music didn't
    give a song count for; and a song Spotify withdraws stays in the Plex playlist instead of being
    taken out (if more went than Spotify shows as withdrawn, it asks first).
  - **Dolby Atmos:** on a network drive, which has no Recycle Bin, the Atmos original is kept in
    `.atmos-originals` in the music folder for 30 days instead of being deleted for good.
  - **YouTube Music uploads:** two uploads of the same song at once no longer spoil each other.
  - **Importing a file by its path** no longer reaches out to another computer.
  - **Windows app** (from its next version): an update is only taken if it's signed with StormAmp's
    key; and syncing through the app can only make private playlists and never make one public.
  - **Phone app** (from its next version): Tidal's preview opens Tidal instead of playing inside the
    app, and no other site's page can load inside the app.

## 16 November 2026

**Parties** (new)

- Friends add songs to what one of your players is playing, from a link, without being able to
  play anything themselves. Start one from the Party button, a queue, a playlist, an album, an
  artist, or **Start a Party…** in any song's ⋮ menu or the player's ⋮.
- Adds can wait for the host's player; Play Next and Play Now for the host; a guest can take
  back a song that's still waiting; a song can only be in the party queue once (needs a server
  restart).
- The host can change the party's settings while it's on, let guests search Tidal, and take
  people out (taking people out needs a server restart). Party links open the Android app, a
  signed-in browser, or a sign-in page.
- On a phone the party screen swipes down to close; party songs can go into your playlists.

**Playing on more than one device**

- **Carry on from another device:** each device's last place (its queue, the song, how far in)
  is kept, and a bar offers to carry on from it on another; the other device pauses.
- **Bring Here:** move another player's music to this one in one tap, from Activity or the
  bar at the bottom.
- **Activity:** each Plex row gets its own player's Control and Bring Here buttons, playing or
  paused, and the device's name stands out on a line of its own.
- **Recent Queues:** get a play queue back after it's cleared, replaced or stopped.

**Playlists**

- **Add to Playlist is a list to tick,** like YouTube's: each playlist you can add to is ticked
  if the song's already in it. Tick to add, untick to take it out; **New Playlist…** makes one.
- Shared playlists you're allowed to change are offered there (before, only with full rights),
  and a change in how one's shared shows without reloading.
- **Playlist sections** (Pinned, Playlists, Smart, the services…) can be moved and hidden,
  per person.
- **Downloading with Tidarr:** a song is downloaded once. The same song asked for another way
  (the single, then the song) is left out, and you're asked whether to Download Again.
- **Search:** after downloading a song from the search's On Tidal results, the open search
  shows your library's copy once Plex has it.

**Look and feel**

- **Tabs:** each tab keeps its place (leave one and come back to where you were); tapping the
  tab you're on goes to its front page.
- **Phones:** the header is two rows, with the search box filling the top one and the tabs on
  a row of their own; folding the Fold no longer leaves the tabs cut off.
- **Volume** sits behind a speaker button, in the player and in Now Playing. On an iPhone the
  volume and the equaliser work too.
- **Settings:** Check for Updates is in About, beside the app's version.
- **Visualisers:** Saturn, Jupiter, a black hole and a galaxy in Waves and Flow.
- **Music videos:** Plex converts the ones a device can't play.
- **People:** everyone the library is shared with is listed, not only those who've signed in.
- Quieter: no toasts for downloads the app keeps up to date by itself; Tidal's "waiting for
  Plex" goes once the song's in the library.

## 15 November 2026

**Services**

- **Spotify,** a third playlist service beside Tidal and YouTube Music.
- **One Services tab,** with a tab for each service; every section folds away.
- **Tidal for everyone** allowed it: their own sign-in, their own playlist syncing.
- **Back to Plex:** Tidal and YouTube Music playlists kept in step in Plex, and YouTube Music's
  missing songs found on Tidal and downloaded.
- **Both Ways:** a Plex playlist and a Tidal or YouTube Music one kept as one, with a guard
  against mass deletions and a choice of which side wins a tie.
- Writes that fail partway can't lose songs.

**YouTube Music**

- Uploads from your own computer, through the Windows app (1.0.3, 1.0.4) or from a phone.
- Sign-ins: Google's are no longer used (YouTube Music refuses them); the sign-in can be kept
  by StormAmp or on your own computer, and moved between the two.
- Clearer messages about which sign-in is missing and what each way does.

**Everything else**

- **Hide tabs** you don't use (Settings › Look › Tabs).
- **Refresh** button in the Android app, the Windows app and a home-screen web app.
- **Home and away:** the phone and Windows apps use the home address while it answers, and
  carry on in place when moving between the two.
- **Settings › About:** the app's version, the server's, and the address connected to now.
- A connection lost in the background with nothing playing isn't offline mode.

## 14 November 2026

- **Casting** to a Chromecast holds steady: the cover shows, the queue can be picked up again,
  and it shows in Activity.
- **Activity:** Control on your own players, and positions as the server reckons them.
- **Volume** for the player you're controlling, the same on both sides.
- **YouTube Music for everyone** allowed it, each with their own sign-in and playlists.
- The guide is for everyone, not just the owner.
- Folders for where Plex keeps its files can be set by hand.

## 13 November 2026

- **StormAmp 1.0.0:** the server, web app, Android app, watch app, Windows app, TV launcher and
  Home Assistant integration, together.
- **Installer** for the server on Windows (Python, its packages and FFmpeg included), with the
  program and its data in folders you choose.
- **Server updates:** signed releases, installed by the tray app, with a bar for the owner when
  one's out.
- **Watch app:** offered by the server, put on the watch from the phone, and updates itself.
- **The guide:** the READMEs as a searchable page with contents.
- Licence: AGPL-3.0.
