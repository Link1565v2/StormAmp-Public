# StormAmp for Android (and Android Auto)

The Android app is the web app (from your StormAmp server) in an app window, with the
music played by the app's own player. That's what makes it work in **Android Auto**, on the
lock screen and notification, with Bluetooth and headset buttons, and in the background.

## What it does

- **Phone:** the same screens as the web app (Player, Editor, Settings). Signing in with
  Plex opens Plex's page in the phone's browser and comes back to the app.
- **Android Auto:** Playlists (with their posters from Plex, in the same order as on the
  screens; your favourite playlist first, as **★ Name**, playing it shuffled from a random
  track with repeat all), each with **Shuffle** and its tracks; choosing a track plays
  the whole playlist from there. A playlist over 250 tracks shows its tracks in parts
  (Tracks 1–250, 251–500, ...), since the car can only be sent about 500 at a time. Search
  works too ("play ... on StormAmp"), in the car and from the Assistant on the phone.
  The playing screen keeps ⏮ and ⏭ in their places, as in Plexamp, with **Repeat** (off,
  all, this track) and **Shuffle** under the "more" button, and **Play favourite, shuffled** (the
  playlist-with-a-play-arrow-and-star icon, as on the screens; the same as the favourite in the list, except that if the favourite
  is already playing it carries on, shuffled and repeating), which the car shows beside the controls when it has room. When
  a press doesn't start it again, the car says why in a pop-up (Media3's `sendError`): already playing, no favourite chosen,
  none of it downloaded with no connection, StormAmp out of reach, or signed out. With no connection it plays what's
  downloaded of it: the playlist's download (as in Downloaded) when there is one, even if the car never opened the
  playlist, and the favourite as the screens last told the app (`files/browse/favourite.txt`) if the server's answer
  was never kept. Shuffle works as on the web: the
  track playing carries on and the rest are shuffled; off goes back to the playlist's order.
  A playlist's **Shuffle** (and the favourite's) follows its Shuffle Settings, set on the web
  screens (`ShuffleRule.kt`, the same rule as `static/shuffle.js`): a Favourite Song or Artist
  first, songs played more or less often. The part of them for the phone's own songs stays in the
  web screens and isn't used here.
  On the playing screen, tapping the artist or album line opens **Playlists**, in cars whose
  Android Auto supports links from the playing screen (others show the lines as plain text;
  the car's own browse button still gets there). Android Auto has no way for an app's
  button to open a list, so this link is the shortcut.
- **Visualiser:** Now Playing's spectrum comes from the app's player: the sound passes
  through `Spectrum.kt` unchanged on its way out (no microphone permission), and is only
  measured while the visualiser shows. It allows for the player's buffer (about 0.3 s), so
  it's in time on the phone's speaker; on Bluetooth it can run a little ahead.
- **The same queue everywhere:** start a playlist in the car and the phone shows it, and the
  other way round. The queue and where you were are remembered when the app closes.
- Like the web player: gapless playback, loudness levelling (Plex's analysis), the Streaming
  quality setting (Plex's MP3 conversion on mobile data, seekable: see the main README), Now Playing
  and play counts in Plex/Tautulli (as "StormAmp on <phone model>"), repeat, and the next
  few tracks fetched ahead (Settings > Keep tracks ahead) so a dead zone doesn't stop it.
- **Downloads:** the web screens' **↓ Download** buttons (playlists and albums) work here,
  with the audio files kept by the app itself (`Downloads.kt`), so its player plays them
  with no connection, in the car too: Android Auto shows a **Downloaded** folder beside
  Playlists. Settings' quality (original or MP3) applies; a download stops when the
  phone has less than 500 MB free. If the server can't be reached (restarting, the PC off),
  a download waits for it for up to 30 minutes ("Waiting for the server to come back" in the
  notification) without using up a song's tries. Apart from downloads, recently played tracks are cached
  (up to 1.5 GB).
- **No connection in the car:** the car's Playlists folder uses a copy of the playlists (and
  of each playlist's tracks) kept from the last time it was browsed with a connection; then
  each playlist shows only its downloaded tracks.
- **Chromecast:** Play on… lists each Chromecast on the Wi-Fi by name (see the main README's
  Chromecast section).
- **Controlling another player** (Play on…): the lock screen, the notification, headset
  buttons and the car show and drive that one, even with the app closed.
- **Play Phone Songs On Other Devices** (5 Dec 2026; Settings, for each phone, Off unless chosen): while
  playing on another of your players, a song that's on the phone itself can be lent to it. **Off**: such
  songs are left out, as before. **Only Directly**: the other player fetches the sound straight from the
  phone over the home Wi-Fi (a little server in the app, open only while something is lent); it's left out
  when that player can't (a different network, or not one of StormAmp's Android apps). **Directly When
  Possible, Otherwise Through The Server**: otherwise the phone uploads the song to the StormAmp server
  when the other player asks for it, and the server deletes its copy afterwards. In both, the song's
  title, artist, album and length go through the server in the "play this" message; its place on the
  phone and its cover never do. It all ends, and everything lent is taken back, when playing elsewhere
  ends, on sign-out, or when the setting is turned off. With **Leave It On…** the other player keeps what
  was lent until it stops (six hours at most, and only while this app is still running). Songs are lent
  only to a player that says it understands lent songs: one still open from before an update is left out
  until it's updated or reloaded. This app also plays songs lent to it by another
  phone, straight from that phone when it can. How it works: `Lend.kt`, below. Not yet tried on real devices.
- **Parties** (see the main README): the Party screens come from the server like the rest of the
  app, so hosting one on the phone needs nothing of its own. What the app's player answers for a
  party is the remote's `add` (someone added a song) and `remove` (they took their own back:
  `Hub.removeKey`, only songs that haven't played yet).
- **More:** the equaliser (`Equaliser.kt`, Settings › Equaliser…), a home-screen widget and a
  quick-settings tile (`PlayerWidget.kt`), music stored on the phone and Phone Playlists (`LocalMusic.kt`,
  `PhonePlaylists.kt`: never sent to the server, unless Play Phone Songs On Other Devices is turned on), Keep Playing and Start radio (`Hub.kt`), notifications of
  the server's jobs (below), and putting the watch app on a watch (`WatchInstall.kt`, Settings › Devices ›
  Watch App › Install on Watch; see `wear/README.md`). Before it goes on the watch, the watch app from the
  server must be signed with the same key as the phone app, or it's refused and nothing is installed (so a
  phone running a debug build can't put the server's release watch app on).
- **Not in the app yet:** crossfade. Plays while offline aren't kept for Plex afterwards as
  the web app's are.

## Building it

Open the `android` folder in Android Studio and use **Build > Build App Bundle(s) / APK(s) >
Build APK(s)**, or from PowerShell in this folder, with Android Studio's own Java:

    $env:JAVA_HOME = "C:\Program Files\Android\Android Studio\jbr"
    .\gradlew.bat assembleRelease

The APK is `app\build\outputs\apk\release\app-release.apk`, signed with StormAmp's own key,
`signing\stormamp.keystore` (it installs directly; fine for your own phones, not for the Play
Store). It isn't published with the code (`.gitignore`): put your own there, e.g. a copy of the key
your Android Studio made (`%USERPROFILE%\.android\debug.keystore`, password `android`, alias
`androiddebugkey`), or change `signingConfigs` in `app/build.gradle.kts`. Keep a backup of it.
Its passwords go beside it in `signing\keystore.properties` (not published either), three lines:
`storePassword=`, `keyAlias=` and `keyPassword=`, read by `app/` and `wear/build.gradle.kts`. Without
that file a build with the key there stops and says so.
`local.properties` says where the Android SDK is (Android Studio writes it; not published either).

Built with Gradle 9.8, the Android plugin 9.4 (which builds the Kotlin) and Media3 1.10,
against Android 37; it runs on Android 8 and later.

## Installing on a phone

1. Copy the APK to the phone and open it (allow installing from that app when asked), or
   with the phone plugged in and USB debugging on: `adb install -r app-release.apk`.
2. Open StormAmp, check the server's addresses, and sign in with Plex. The **Web Address**
   (https://music.example.com) is where the screens open, anywhere. The **Home
   Address** (optional, e.g. http://192.168.1.10:8765) is used instead for the music, downloads and
   the app's own calls whenever it answers, as Home Assistant's app does: faster on your Wi-Fi,
   and not through the internet. It's checked when the phone's connection changes (Wi-Fi to
   mobile data and back), and again 15 s after it didn't answer; a song or download that
   can't reach it goes on at the web address. The screens stay open at the web address (their
   sign-in, settings and downloads list belong to it), but since 2026-11-15 everything they ask
   for comes from the home address too while it answers (`HomeRoute.kt`): at home the app works
   even with the web address down. When home answers again, StormAmp carries on by itself: offline,
   it's told it has a connection and goes on as it is (no reload); an error page or "Can't reach
   StormAmp" opens it again. On Wi-Fi or Ethernet the screens wait for the first check (1.2 s at
   most) before opening; on mobile data they don't. A request's body is handed over by the page first (`static/boot.js`, as Android
   doesn't show it to the app). Tidal and Spotify sign-ins coming back, share links and a YouTube
   Music sign-in being handed over still go to the web address. Change them later in **Settings › This App ›
   StormAmp Server**, which also says which one's in use (`Server.kt` direct/checkHome). Once it has
   used more than one server, **Saved Servers** there is a drop-down of the others (the last 8, each with
   its home address): pick one, then **Open**. **Forget** takes the one picked off the list. Only addresses are
   kept; each server's sign-in stays its own (`SavedServers.kt`). Each
   address's http:// or https:// is picked from a drop-down beside it (https:// for the web
   address, http:// for the home one, to begin with); one typed or pasted into the box is dropped.
   An http:// address that isn't on a home network (not 192.168.x.x, 10.x.x.x, a bare name like `nas`,
   `something.local` and the like: `Server.privateHost`) is asked about first, **Not a Secure Address**:
   over the internet anyone along the way could see the sign-in. **Use Anyway** keeps it; **Change It**
   goes back to the addresses. http:// at home stays allowed.

## Updating itself

The app keeps itself up to date from your StormAmp server. To give the phones a new version,
build it with **publishApk** instead of assembleRelease:

    .\gradlew.bat publishApk

That builds the APK (each build's version number is higher than the last: the minutes since
2025) and puts it, with its version, size and SHA-256, in the project's `apk` folder, which
the server offers at `/api/app/android` (signed-in people only).

- When the app's screens open (at most every 6 hours) it asks the server for the newest
  version. When there's a newer one the app asks **Update found: Download now?** (**Later**
  asks again in 6 hours; with Settings > This App > **Update on mobile data** off on that phone,
  it waits for Wi-Fi before asking). It's downloaded and checked against the server's size
  and SHA-256, then the app asks **Install now?**
- With the app closed, a background job (`UpdateCheck.kt`, every 6 hours with a connection)
  notifies a newer version once; tapping it opens StormAmp, which asks **Download now?** even if
  Later was pressed. Its switch is App updates in Settings › Notifications.
- **On a phone, every update is one you say yes to** (since 1 Dec 2026): it goes through
  Android's own installer screen, never in by itself. Android Auto dropped StormAmp from the
  car after updates the app installed itself with no question, and kept it after one put in
  through the installer screen.
  - **Install Now** (in the app's question, or Settings > About) brings up Android's
    **Update** screen at once. If Android first asks which app to use, choose **Package
    Installer**. The first time, Android also asks you to allow StormAmp to install apps.
  - If you leave it, then when the app goes into the background with nothing playing (and
    not controlling another player or casting) a "StormAmp update ready" notification is
    shown, once for each version; tapping it brings up the same **Update** screen. Nothing
    is installed until you say yes there, and Settings keeps offering **Install Now**.
  - Installing closes the app; the next time you open it, it's the new version.
- **On an Android TV** the app still updates itself (no Android Auto there): once a newer
  version is downloaded it's installed while the screens are open, with no question when
  StormAmp installed the version there now itself (Android 12 and later, with the
  UPDATE_PACKAGES_WITHOUT_USER_ACTION permission). Otherwise (the first update after
  installing the APK by hand, or when Android wants to ask anyway) Android's **Update**
  screen is shown.
- Settings > About shows the app's version, with **Check for Updates** (now, rather than at
  the next 6-hourly look), **Download** for one found, and, once one's downloaded,
  **Install Now**.
- **Google Play Protect** is separate: as the app isn't from the Play Store, it may show
  "App scan recommended" for each new version (each build is an APK it hasn't seen). **More
  details > Install without scanning** installs it without sending it to Google; **Scan
  app** sends the APK to Google first. Turning off Play Protect's "Scan apps with Play
  Protect" stops these, and its checks on every other app installed outside the Play Store.
- An update must be signed with the same key as the app on the phone (`signing\stormamp.keystore`):
  without it the phones need the app uninstalled and installed again. Keep a backup of it.

## Android Auto

Android Auto only lists apps from the Play Store unless you allow others, once. The app walks you
through it: Settings > **Android Auto** > **StormAmp in the Car** > **Show Me How…**, with a button
that opens Android Auto's settings. The steps:

1. On the phone open **Android Auto** settings (that button, or Settings > Connected devices >
   Connection preferences > Android Auto).
2. Scroll to **Version** and tap it about 10 times, until it offers developer settings; allow it.
3. Menu **⋮ > Developer settings** > tick **Unknown sources**.
4. Go back, open **Customise launcher** and tick **StormAmp**.
5. Reconnect to the car. StormAmp appears among the media apps.

If StormAmp later goes missing from the car, go through the steps again: Android Auto sometimes
forgets. With **Unknown sources** still ticked, untick it and tick it again, then look in
**Customise launcher** once more.

**Check Each Drive** (Settings > **Android Auto**, on unless you turn it off) warns you when StormAmp
has gone missing from the car. StormAmp can't read Android Auto's settings (Android Auto keeps them to
itself), so it watches what it can see: when a car connects, does Android Auto connect to StormAmp's
player within 2 minutes? (A connection that's already open, or made in the half minute before the car
was noticed, counts.) If not, and it's expected to, a quiet notification (no sound or buzz) says
"Android Auto didn't pick up StormAmp". It's expected when Android Auto has never connected to
StormAmp on this phone ("hasn't picked up StormAmp yet", for a new phone), or when it did on the last
drive. It isn't expected after a drive where something else played: Android Auto only connects to the
media app it last played. The cause may be Unknown sources, StormAmp unticked in **Customise
launcher**, or Android Auto losing its list. The notification can't tell which, so it says
"may". Its buttons:

- **Open Instructions** opens the steps above (the same window as **Show Me How…**).
- **Remind Me Later** asks again on the next drive.
- **Dismiss** stops asking until Android Auto updates (updates are what turn Unknown sources off).
  On the "hasn't picked up StormAmp yet" warning, Dismiss stops it for good. Turning **Check Each
  Drive** off and on again forgets every Dismiss.

It wakes when the phone's Bluetooth connects to anything, so it works while StormAmp isn't running.
That needs Android's **Nearby devices** permission (Android 12 and later), asked once when the app
first opens with Android Auto on the phone, or with **Allow Nearby Devices** in that Settings row.
Headphones and watches are let go after 3 minutes with no car. A car connected by cable only, with
no Bluetooth, isn't checked. How it works: `AutoCheck.kt` (the phone's side) and `AutoCheckRule.kt`
(when to warn; tested in `AutoCheckRuleTest`). Not yet tried in a real car.

The car plays as whoever is listening in the app ("Who's listening?" in the main README:
Settings > **Switch person…**). After a switch, the car's Playlists are the new person's.

Without a car, Android Studio's **Desktop Head Unit** (SDK Manager > SDK Tools > Android Auto
Desktop Head Unit Emulator) shows the car screen on the PC with the phone plugged in.

**Playback Logging** (Settings › Logging, for each phone) is off unless turned on. While it's off,
nothing is written or sent, and turning it off drops any lines still waiting to be sent. Library
songs are named in the log. Songs stored on the phone never are, and their file paths, error details
and playlist names are left out.

**Tracing a glitch.** With Playback Logging on, **Mark Glitch** appears under the car's "more" button during a drive. It
writes the moment, the place in the song and the last 10 seconds of the link into the playback log
(`PlayLog`, sent to the server's log as `diag ... android ...`; look for `GLITCH MARKED`). `CarLink.kt`
also reads the Wi-Fi every 2 s while Android Auto is connected and logs a line every 30 s while
playing, plus one at once if the link is lost, returns or falls to -75 dBm. It records numbers only,
never the network's name or address, and needs no location permission.

## Android TV

The same APK installs on an Android TV box (it shows in the TV's launcher with a banner,
`drawable-xhdpi/tv_banner.png`). On a TV (`MainActivity.tv`: TV mode or leanback) the app opens
the server's TV page, `/tv.html`, the one the Samsung TVs use.
That page plays the music itself, so on a TV the app skips its own player, notification,
notification permission, follow checks and Cast. The page talks to the app through three
bridge calls: `tvLeave` (Back on the top screen sends StormAmp to the background), `tvAwake`
(keeps the screen on while playing, so the screensaver doesn't pause it) and `tvModel` (the
name in "Play on…"). Leaving with Home pauses the music.

To install, from the server (27 Dec 2026, `tvinstall.py`, owner only): turn on Developer options and
Network debugging (or USB debugging; Android 11 and later can use Wireless debugging) on the box, then on any
StormAmp page **Settings › Devices › Android TV App › Install…**: the box found on the network (`adb mdns
services`), or its address typed, **Install**, and **Allow** on the box the first time. Wireless debugging with a
code pairs first. The server uses Google's adb: one already there (a path chosen in that dialog, PATH, an Android
Studio SDK), or **Get ADB** fetches `platform-tools-latest-<os>.zip` from Google into the data folder
(`platform-tools\`; StormAmp can't carry it, Google's licence doesn't allow that). 64-bit ARM Linux has no Google
build: with root and apt the server runs `apt-get install -y adb`, otherwise the dialog shows the command. adb runs
on its own server port, 5038, so a developer's adb on 5037 is left alone, and is stopped after each job. Before
installing it checks the device is a TV (leanback, or `tv` in `ro.build.characteristics`), and afterwards it lets
StormAmp install its own updates (`appops set ... REQUEST_INSTALL_PACKAGES allow`, for user 0 too) and opens it.
StormAmp in Docker can't see the network's mDNS: type the address there. Tested on the BPTV20 box, 27 Dec 2026.

By hand from a computer: `adb connect <box>:5555` and `adb install -r app-release.apk`; allow this PC on
the box the first time. It updates itself like a phone, without asking first (the TV page has no "Download now?"):
a newer version is downloaded when StormAmp opens and installed then, with Android's own
question (`Updater.auto`). The first time, Android also asks to let StormAmp install apps: allow it.
To test that, build an older one with `-PppeCode=<lower versionCode>` and `adb install -r -d` it.

Setting up a TV (30 Nov 2026): on its first start the app shows the Samsung TV app's own set-up
screen, `../tizen` (`index.html`, `launcher.js`, `setup.js`, `launcher.css`, `logo.png`, copied
into the APK by `build.gradle.kts`'s `tvSetupAssets`, served by `MainActivity.tvSetupFile` from
`http://appassets.androidplatform.net/tvsetup/`, never the network). So both kinds of TV are set
up from a phone the same way: a code and QR code, typed or scanned on a phone signed in to
StormAmp, which signs the TV in as that person; or the address typed. Samsung's `webapis.js` is a
few lines of the app's own (`TV_WEBAPIS`: the box's address, through the bridge's `tvIp`, and its
name). When the screen opens a server's `/tv.html`, that address is kept as the server
(`shouldOverrideUrlLoading`), as the Samsung app keeps it. The screen stays on meanwhile. Change
`../tizen` and both TVs change with it (the Samsungs once their TV app is reinstalled).

The server dialog (changing server later) still has its own QR code: a set-up
page of the box's own (`SetupPage.kt`, on a random port with a random key in its address, only
while the dialog is open), where a phone on the same Wi-Fi fills in the two addresses. The
addresses can still be typed there too. **Find on Network** in the dialog looks again and fills
them in. A phone looks too, the first time (on Wi-Fi or Ethernet only: on mobile data there's no
home network), and opens the dialog filled in with what it found, to check before Open.

## Testing

`app/src/androidTest/.../AutoBrowseTest.kt` connects to the player the way Android Auto
does and browses Playlists, plays from a track (in a small and a 2,000+ track playlist),
skips, searches and shuffles, and checks that switching person has the car ask for Playlists again. It runs on an emulator (Android Studio's Device Manager) or
a plugged-in phone, against a StormAmp server on this PC's port 8766:

    adb reverse tcp:8766 tcp:8766
    .\gradlew.bat connectedDebugAndroidTest

`WatchPlayIdleTest.kt` checks a watch's ▶ with nothing queued: the favourite plays shuffled, ▶ with
something queued only plays and pauses, and with no favourite a For You mix plays, against
`tests/watchsrv.py` (a stand-in server, no Plex) on port 8772 (`adb reverse tcp:8772 tcp:8772`).

`DownloadQueueTest.kt` hands over a playlist's downloads at once and checks they carry on
through trouble, against `tests/dropper.py` (a stand-in server, no Plex) on port 8770:
a connection dropped half way carries on from there (or starts over without Range), 503s
are tried again, a missing track isn't, stopping works while waiting and part way, and the
foreground service comes and goes, and the notification's Stop stops them all. With the
server out of reach for 75 s (`/_away/75`, longer than all 6 tries) it waits, says so, and
carries on; a song already on the phone isn't fetched again. Also an audiobook's file (a ratingKey like
`abs-7001-li_book01`) downloading and resuming, and `BookPlaces`: where someone's up to in a
book kept while reports can't get through (503, a dropped connection), not kept when turned
away (400), sent with its time ("when") once one gets through:

    python ..\tests\dropper.py
    adb reverse tcp:8770 tcp:8770
    .\gradlew.bat connectedDebugAndroidTest -P"android.testInstrumentationRunnerArguments.class=io.github.stormamp.DownloadQueueTest"

`DownloadTest.kt` downloads three tracks (one as MP3), stops one part way, checks the car's
Downloaded folder and the playlists kept for no connection, then plays them with the server
address pointed nowhere. `StreamTest.kt` streams Plex's MP3 conversion and seeks in it, and
seeks in a track downloaded as MP3. `RemoteTest.kt` controls the player through the server as
another app would (play a queue, pause, seek, next, play next, repeat, volume, rename).
`ControllingTest.kt` plays another player ("Test PC") through the server and checks the
phone's media session (as the lock screen sees it) shows it and sends it its buttons.
`RetryTest.kt` plays with StormAmp out of reach for 15 s (`tests/outage.py` on 8769, a stand-in for
Cloudflare answering 502 in front of the test server): the song isn't skipped, it's tried again until it
plays, and the car says "Can't reach StormAmp" meanwhile (`adb reverse tcp:8769 tcp:8769` too).
`TidalTest.kt` plays a Tidal song whole through a stand-in Tidarr and seeks in it.
`ArtTest.kt` needs no server either: a stand-in server made on the spot serves covers (one that
loads, one it answers an error for, one far too slow), and the songs are short tones written
straight into the downloads folder, so they play from the phone. It connects with Android's own
`MediaBrowser` and `MediaController` — what the car uses — changes songs through the real session,
and checks the picture the controller is given always belongs to the song playing now: its cover,
or the plain square, never the song before's. It also checks that an answer which isn't a picture
is never kept as a cover, and that a downloaded playlist's covers are kept beside its songs and
cleared when it isn't downloaded any more. Without `ArtLoader` five of its six checks fail.
`PlayLogTest.kt` needs no server: it plays a tone made on the spot, jumps in it, and checks the playback
log (below) says who asked, the jump and why, and the sound's way out closing and opening; that a song on
the phone is never named; and that the lines reach a stand-in server's `/api/diag`.

### The playback log

`PlayLog.kt` writes down what the player does and why, as it happens: each command and who sent it (the
screens, the car or another app by its package name, a watch, the widget, another StormAmp), every jump in
a song or to another with its reason, the queue being set, the sound's way out (the AudioTrack) opening,
closing or running dry, and a song that wouldn't play with its error and what was done about it. It's there
because short silences in the car left nothing behind to say what asked for them: Android's own log keeps
an app's lines for well under an hour.

- On the phone: the last 600 lines in the app's own `playlog.txt`, and the phone's log under the tag
  `StormAmpPlay` (`adb logcat -s StormAmpPlay`).
- On the server: when StormAmp can be reached, the new lines are sent to it (`POST /api/diag`) and show in
  its log as `diag <address>: android <time> ...`. A drive with no signal is sent once there is one.
- A song on the phone itself is never named (nothing about those goes to the server): its line says only
  "a song on this phone", and the car's choice of a queue says only what kind of id it was. One that
  wouldn't play says only its error's name (its message can hold the file's place on the phone).
  Recent Queues (`Hub.keepQueue`) leaves the phone's songs out, and a queue that had any is named
  "On the Phone" there, not after the album or folder it came from.

They play real tracks, so use a test server that doesn't pass plays on to Plex. The test
uninstalls the app when it finishes (Gradle's doing), so install the APK again afterwards.
It expects playlists named "Age of Empires" and "Can't Stump The Trump"; change those for
another library.

## How it fits together

- `MainActivity.kt`: the WebView, the bridge the web player talks to (`window.StormAmpApp`),
  Plex sign-in through the browser, and the server address.
  Its `bars()` gives the page the status and navigation bars' heights, so the loading
  screen's logo (`static/boot.js`) sits in the middle of the whole screen, where Android's own
  launch screen had the icon, even when the bars are different heights.
  Downloads: `saveTracks` hands over a whole list; `saveStatuses` / `cancelSaves` answer and stop
  many at once (one call each was 1.4 s for 2,339 songs, every look; batched it's under 10 ms);
  the notification is redrawn at most twice a second. While it's up nothing behind it may
  be wider than the screen (`style.css`, `.boot`): the WebView would lay the cover out wider to fit,
  and the logo showed in the bottom right corner for a moment, then jumped.
  Picture-in-picture (23 November 2026): the page says when a music video plays (`videoState`,
  with its size for the window's shape); Home then puts the app in a little window
  (`onUserLeaveHint`, or by itself on Android 12 and later), with a pause/play button that calls
  the page's `ppePip('toggle')`. The page hears `ppePip('on' | 'off' | 'gone')` ("gone": the
  window closed, the activity left stopped behind it). `onStart` asks `Hub.pageBack()` to tell
  the page where the player is at once, since nothing reaches the page while the app is away
  (the page also sends the command `state`, which does nothing but answer). Tried on the emulator
  (API 37): Home goes into the window, its button, locking the screen in it, closing it.
- `HomeRoute.kt`, ranges (23 November 2026): the WebView skips to a Range's start in the stream it's
  handed, and the home address's answer already starts there, so `AlreadyThere` answers that first
  skip without moving. Without it a jump past the middle of a video hung (tried on the emulator with
  a real 58 MB video: 9 jumps, before stuck from the first one past the middle, after each under a second).
- `Hub.kt`: the one player (Media3 ExoPlayer) and its queue, loudness, Plex reports,
  tracks fetched ahead, and the remembered queue.
- `PlaybackService.kt`: the player as Android sees it (notification, Bluetooth, Android
  Auto's browsing and search).
- `ArtProvider.kt`: album art for the car and the notification, as `content://` links the
  phone's own media controls may open (`Callers`). A downloaded playlist's covers are kept
  beside its songs (`filesDir/art`, `keepFor`, cleared again when it isn't downloaded any
  more), so they're in the car with no connection; everything else sits in the cache folder.
  `warm` fetches a cover before it's wanted, which is what `Hub.fetchAhead` does for the
  songs coming up, so a song change doesn't wait on the server. A fetch gives up after 6 s,
  and an answer that isn't a picture is never kept as one (an error page kept as a cover
  would be a picture that can never be shown).
- `ArtLoader.kt`: the picture the media session hands the car, the lock screen and the
  notification for the song playing now. It never comes back empty-handed: the real cover
  when it can be had within 4 s, and otherwise a plain grey square with a music note. That
  is the fix for "sometimes album art doesn't change on Android Auto when going to the next
  song" (20 November 2026): Android Auto keeps the last picture it managed to load, so a
  song handed over with no picture — a cover that wouldn't load, or a song with none — left
  the song before's cover on the screen while the title and artist changed. Only the song
  playing now goes through here; the car's queue and its lists are built from `artworkData`,
  which StormAmp doesn't use, so one shared placeholder is never copied into a queue of
  thousands. `ArtTest.kt` proves all of it through a real session and Android's own
  `MediaController` (what the car uses).
- `Callers.kt`: which other apps may use the player (`PlaybackService`'s media session) and
  the art: the apps the phone came with (the notification, lock screen, Bluetooth, the
  Assistant), Android Auto and a watch's companion app (they may be from the Play Store),
  and StormAmp. Any other app is turned away, logged once under the tag `StormAmpCallers`
  (`adb logcat -s StormAmpCallers`): look there first if a car or watch stops seeing StormAmp.
  A name isn't taken on its own word: when Android says which app is asking, the name must be that app's,
  and one of the Google names that didn't come with the phone must be from the Play Store or signed like
  Google Play services (a sideloaded Android Auto that's neither is turned away). When Android doesn't
  say (older Androids), it's as before. The watch's own player has the same gate (`WatchCallers`, in
  `wear/.../WatchPlayer.kt`).
- `Remote.kt`: "Play on…" (remote control, `remote.py`): this phone's player as the person's
  other StormAmp apps see it, taking their commands while the player runs, even with the
  screens closed. The screens control the others through `static/remote.js`.
- `Controlling.kt`: while the screens control another player, the media session's player is
  swapped for `Away`, which shows that one (heard from `remote.py` directly, so it carries
  on with the screens closed) and sends it the lock screen's, headset's and car's commands.
- `CastLink.kt`: Chromecast (Google's Cast framework): finds them on the Wi-Fi and sends
  them the queue `static/cast.js` asks for, says what it's doing (a full report on every
  change and every 10 s, the position every second), and drives it from the phone's own media
  session (`Controlling.CAST`, `Away`), which is also what keeps the app from being cached and
  frozen while casting. `CastSetup` sets Cast up (Default Media Receiver; Google's own
  notification and media session off, since StormAmp's own show it).
- `Downloads.kt`: downloaded tracks' files (asked for by `static/offline.js`, a playlist's
  at once), fetched in turn in `DownloadService` (a foreground service with a wake lock, so
  they carry on with the screen off; if Android won't start the service, the run holds a wake lock of its own) and tried again through dropped connections (carrying
  on with Range); and the downloaded playlists and albums for the car.
- `Track.kt`: a track as the server and the screens describe it; `Server.kt`: the web and home
  addresses and the app's own calls to the server; `Find.kt` and `SetupPage.kt`: finding StormAmp on
  the home network, and the TV's set-up page.
- `Spectrum.kt`: the visualiser's spectrum; `Equaliser.kt`: the equaliser, both in the player's sound path.
- `BookPlaces.kt`: where someone's up to in a book, kept while reports can't get through.
- `LocalMusic.kt` and `PhonePlaylists.kt`: music on the phone (MediaStore and chosen folders) and Phone
  Playlists, kept on the phone only.
- `Lend.kt` and `LendRule.kt`: Play Phone Songs On Other Devices (5 Dec 2026). The setting (`lendMode`,
  `setLendMode` on the bridge) and the lends: each a random id for one of the phone's songs, kept in memory
  only. `Lend.lend` turns the phone's songs in a queue for another player into their lent form (key
  `lent:<id>`, the title, artist, album, length and year, and `lent: {id, direct?, via?}`), or leaves them
  out; the screens ask through the bridge's `lend(targetJson, tracksJson)`, and the car's and watch's choices
  go through `Controlling.sendable`, whose last look (`LendRule.passes`) lets a phone song out only in that
  form. Only songs of the phone's own are lent, whatever address the caller gives (5 Dec 2026 review): an
  `lcl_` song is looked up by its id (`LocalMusic.known`) and lent from that address; an `lcd_` one (its key
  is only a count) only as a file inside a folder chosen for music (`LocalMusic.inChosenFolder`), and only
  if Android calls it sound. Any way at all (`LendRule.route`) only to a player saying `lent` in its `caps`
  (it hides lent songs' names in what it reports). Direct: the phone on Wi-Fi with a private address, the
  other player saying `lent-direct` too, and the server's `net` for both the same. The little server is a plain
  `ServerSocket` on the Wi-Fi address and a port Android picks: `GET /<token>/<id>` with Range for lends
  still out, 404 for anything else. With "both", one thread waits on `/api/lent/wanted` and uploads only
  what's asked for (`Server.upload`, read from the phone as it's sent; mobile data only then).
  `Lend.end` takes everything back: `Controlling.set(null)`, sign-out, another person listening, the setting
  turned off, `lendEnd()` from the screens, the service going, and a minute with nothing controlled.
  "Leave It On…": the screens call `lendLeave(id)` before `control("", "")`, and the lends are then kept
  (`Lend.leave`) until `lendEnd()`, another device being controlled or lent to, sign-out, the setting Off,
  the service going, or six hours.
  As the player: a lent track (`Track.lent`) plays through `Lend.sources` (from the phone, with no sign-in
  sent and only to a private address; else `/api/lent/<id>` signed in), never through the cache, and is
  kept from Plex, Recent Queues and the server's lists like a phone song (`Track.hidden`); the app says
  `caps: ["lent", "lent-direct"]` in its state (`Remote.kt`). Rules tested in `LendRuleTest`. The app targets
  Android 15 (API 35), where a server on the local network needs no permission; before raising the target,
  check Android's newer local network permission, which this (and the home address) would then need.
- `PlayerWidget.kt`: the widget and the quick-settings tile.
- `Updater.kt` and `UpdateCheck.kt`: the app updating itself; `FollowCheck.kt`: new releases from
  followed artists; `Notify.kt`: notifications of the server's jobs (Google's push).
- `WearLink.kt` and `WearLibrary.kt`: the watch app's link to the phone, and the library it browses;
  `WatchInstall.kt`: Install on Watch.
- On the web side, `static/native.js` swaps the web player's engine for the app's when the
  page is inside the app; everything else in the web app is unchanged.

## Notifications of the server's jobs (Google's push)

The app can show the StormAmp server's jobs as they go: Tidal downloads, YouTube Music uploads,
playlist syncs and backups, Audible downloads, read-along text (`Notify.kt`; the server's side is
`push.py`). Each person sees only their own, and each kind has a switch in the app's
Settings › Notifications, with the new-release and app-update notifications'.

They come through Google's push service (Firebase Cloud Messaging), so the app does nothing
until there's news. Only a blank nudge goes through Google; the app then asks StormAmp itself
what's changed, so no song, book or playlist name leaves your server.

The server's owner sets it up once, with a Firebase project of their own (free). The easiest way
is **Settings › Services › Push Notifications** in StormAmp: it shows these steps, and you choose
the two files there instead of copying them, check Google accepts the key, or turn it off. By hand:

1. At <https://console.firebase.google.com>: **Create a project** (any name; Google Analytics
   isn't needed).
2. In the project: **Add app › Android**. Package name: `io.github.stormamp`. Download
   **google-services.json** and put it in StormAmp's `private` folder. (The rest of that
   page's steps, adding Firebase to the app's build, aren't needed: the app gets these
   details from your server.)
3. **Project settings › Service accounts › Generate new private key**. Save the file it gives
   as `firebase-service-account.json` in the same `private` folder.
4. Restart StormAmp, and open the app on each phone once.

The key file is taken in the first time it's used: kept in `settings.json`, protected like
the other keys, and the plain file removed. `google-services.json` stays (it isn't secret).
Until this is done the app's Settings › Notifications says the jobs' notifications won't arrive.

## No warranty

The Android app is provided **as is, with no warranty of any kind**, and you use it **at your own
risk**, as with all of StormAmp (see [No warranty](../README.md#no-warranty) in the main README). The StormAmp
authors aren't liable for any loss or damage from using it. The full terms are sections 15 and 16 of the
[AGPL-3.0](../LICENSE).
