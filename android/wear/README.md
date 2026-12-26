# StormAmp on a watch

A Wear OS app (Samsung Galaxy Watch 4 and later, Google Pixel Watch) that shows and drives the
player on the phone: the cover, the song, play/pause, previous and next, shuffle, ★ (the
favourite, shuffled), repeat and the queue. The bezel or crown sets the volume. While the phone
controls another of your players ("Play on…"), the watch drives that one, without the queue.
▶ with nothing queued plays the favourite, shuffled, or with no favourite chosen, a For You mix at
random: on the phone that's `WearLink` → `PlaybackService.wearPlayIdle`, on the watch's own player
`WatchHub.playIdle` (the favourite's id is kept for when there's no connection).

It also plays by itself, with the phone left behind: whole playlists kept on the watch (MP3s at
192 kbps, fetched over Wi-Fi: `Store.kt`, `DownloadService`), or StormAmp's playlists streamed,
through Bluetooth earbuds or the watch's speaker (`WatchPlayer.kt`). The Library's first screen chooses where it
plays. Its tiles: the player (`PlayerTile.kt`) and Recent (`RecentTile.kt`). It updates itself from the
server (`WatchUpdate.kt`).

It talks to the phone over the watch's own link (Google's Wearable messages). The phone's side is
`app/src/main/java/io/github/stormamp/WearLink.kt`. Messages only pass between apps with the same
id and the same signing key, so both apps are built with `signing/stormamp.keystore`. Nothing is
sent while the watch's StormAmp screens are closed.

## Build

From `android/`:

    gradlew :wear:assembleRelease

The APK is `wear/build/outputs/apk/release/wear-release.apk`. The phone needs an app build that
includes WearLink.

## Offer it from the server

    gradlew :wear:publishWearApk

builds the release APK and puts it beside the phone's, as `apk/StormAmpWatch.apk` with
`StormAmpWatch.json` (version, size, SHA-256). The server then offers it in Settings › Account ›
Watch App (`/api/app/watch`, `/api/app/watch.apk`; signed-in people with the music library, the
same daily download count as the phone app). The server installer (`installer/build.ps1`) takes
`apk/` as it is, so it carries the watch app too.

## Getting it onto a watch, and updates

- **From the phone, no PC** (`app/.../WatchInstall.kt`, Settings › Account › Watch App › Install on
  Watch in the phone app): with Wireless debugging on, the phone finds the watch on the Wi-Fi, pairs
  with the code from the watch's Pair new device screen (once; the key stays in the phone app's
  files), and installs the server's watch APK over adb (Kadb), after checking its SHA-256, that it's
  signed with the same key as the phone app, and that the device is a watch. The watch needn't be the phone's Bluetooth watch. If the Wi-Fi hides the watch,
  its addresses can be typed instead.
- **The watch updates itself** (`WatchUpdate.kt`, Library › Settings › Check for Updates; it also
  looks by itself at most every 6 hours while the Library is open, and in the background about every
  12 hours with a connection (`UpdateJob`; a newer version is notified once, "StormAmp update", and
  tapping it goes straight to installing; a dozing watch runs it at its next maintenance window;
  `adb shell cmd jobscheduler run -f io.github.stormamp 7303` runs it now, screen on): it fetches a newer
  `/api/app/watch.apk` with its own sign-in, checks it, and hands it to Android's package installer,
  which asks on the watch. The first time, Android asks to allow StormAmp to install apps. Android
  won't let the updated app open itself from the background, so a "StormAmp updated" notification
  opens it. Tested on a Galaxy Watch 8 (Wear OS 6, Android 16), 2026-11-13.
- **By hand with adb**, below (`adb install -r` keeps the watch's songs and settings).

## Install on the watch

1. On the watch: Settings › About watch › Software information. Tap Software version until
   Developer options are turned on.
2. Settings › Developer options: turn on ADB debugging and Wireless debugging. The watch and the
   PC must be on the same Wi-Fi.
3. Wireless debugging › Pair new device shows an address and a code. On the PC:

       adb pair <address shown> <code shown>
       adb connect <the watch's address>:<port shown on the Wireless debugging screen>
       adb -s <that address> install -r wear/build/outputs/apk/release/wear-release.apk

StormAmp is then in the watch's app list.

## No warranty

The watch app is provided **as is, with no warranty of any kind**, and you use it **at your own
risk**, as with all of StormAmp (see [No warranty](../../README.md#no-warranty) in the main README). The StormAmp
authors aren't liable for any loss or damage from using it. The full terms are sections 15 and 16 of the
[AGPL-3.0](../../LICENSE).
