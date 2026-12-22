@file:androidx.annotation.OptIn(androidx.media3.common.util.UnstableApi::class)

package io.github.stormamp

import android.app.PendingIntent
import android.content.Intent
import android.os.Bundle
import androidx.media3.common.ForwardingPlayer
import androidx.media3.common.MediaItem
import androidx.media3.common.MediaMetadata
import androidx.media3.common.Player
import androidx.media3.session.CommandButton
import androidx.media3.session.LibraryResult
import androidx.media3.session.MediaLibraryService
import androidx.media3.session.MediaLibraryService.LibraryParams
import androidx.media3.session.MediaLibraryService.MediaLibrarySession
import androidx.media3.session.MediaSession
import androidx.media3.session.SessionCommand
import androidx.media3.session.SessionError
import androidx.media3.session.SessionResult
import com.google.common.collect.ImmutableList
import com.google.common.util.concurrent.Futures
import com.google.common.util.concurrent.ListenableFuture
import com.google.common.util.concurrent.MoreExecutors
import java.util.concurrent.ConcurrentHashMap

/**
 * The player as Android sees it: the media notification, Bluetooth and headset buttons, and
 * Android Auto, which browses the library from here (Playlists, each with Shuffle and its
 * tracks; Downloaded, the playlists and albums on the phone, which work with no connection)
 * and searches it. Choosing a track plays its whole playlist from there.
 *
 * Its buttons, as in Plexamp: previous and next always in their places, and repeat and
 * shuffle under the car's "more" button. The person's favourite playlist (chosen on the web
 * screens) is first in Playlists and has its own ★ button: it plays shuffled from a random
 * track, repeating.
 */
class PlaybackService : MediaLibraryService() {
    private lateinit var session: MediaLibrarySession
    private lateinit var own: Player                  // the phone's own player, as the session shows it
    private var away: Away? = null                    // another player, while the screens control it
    private lateinit var library: Library

    override fun onCreate() {
        super.onCreate()
        val exo = Hub.create(this)
        // Shuffle is the app's own (it reorders the queue, as the web screens do: Hub.shuffle),
        // with its own button, so the player's built-in shuffle, which would disagree, is off.
        val player = object : ForwardingPlayer(exo) {
            override fun getAvailableCommands(): Player.Commands =
                super.getAvailableCommands().buildUpon().remove(Player.COMMAND_SET_SHUFFLE_MODE).build()
            override fun isCommandAvailable(command: Int) =
                command != Player.COMMAND_SET_SHUFFLE_MODE && super.isCommandAvailable(command)
            // (Repeat One: next and previous - the lock screen, the car, headset, watch - start the song again: Hub.skip)
            override fun seekToNext() = Hub.skip(exo, true)
            override fun seekToNextMediaItem() = Hub.skip(exo, true)
            override fun seekToPrevious() = Hub.skip(exo, false)
            override fun seekToPreviousMediaItem() { if (Hub.again(exo)) exo.seekTo(0) else exo.seekToPreviousMediaItem() }
        }
        val open = PendingIntent.getActivity(this, 0, Intent(this, MainActivity::class.java),
            PendingIntent.FLAG_IMMUTABLE or PendingIntent.FLAG_UPDATE_CURRENT)
        // Media3 keeps previous and next in their places in the car itself, since none of the
        // buttons below claim those places
        library = Library()
        // ArtLoader, not Media3's own: the picture handed over is always the song playing now's,
        // a plain square when its cover can't be had, never the song before's (ArtLoader.kt)
        session = MediaLibrarySession.Builder(this, player, library).setSessionActivity(open)
            .setBitmapLoader(ArtLoader(this))
            .setMediaButtonPreferences(buttons()).build()
        own = player
        Hub.onModes = { session.setMediaButtonPreferences(buttons()) }
        // controlling another of the person's players (Controlling.kt): the lock screen, the
        // notification, headset buttons and the car show and drive that one
        Controlling.onChange = { follow() }
        // (audit 4 Dec, 1: phone songs chosen while playing on another device aren't sent there: said instead)
        Controlling.onSay = { m -> runCatching { session.sendError(SessionError(SessionError.ERROR_INVALID_STATE, m)) } }
        follow()
        // the link to the car, written down during a drive, and Mark Glitch shown only then (CarLink.kt)
        CarLink.onChange = { session.setMediaButtonPreferences(buttons()) }
        CarLink.start(this)
        Hub.onTrouble = { e -> session.setPlaybackException(e) }   // (the car's message: "Can't reach StormAmp", say)
        Hub.onUser = {                                              // someone else is listening: their playlists
            library.forget()
            session.notifyChildrenChanged("root", 0, null)
            session.notifyChildrenChanged("playlists", 0, null)
        }
    }

    /** Repeat and shuffle, showing what they're set to, in the overflow (the car shows them
     *  when its "more" button is pressed). Previous and next are the player's own: given as
     *  buttons here they'd reach the car as extra buttons rather than in their places. */
    private fun buttons(): List<CommandButton> {
        val there = Controlling.id != null
        val repeat = if (there) session.player.repeatMode else Hub.player?.repeatMode ?: Player.REPEAT_MODE_OFF
        val shuffled = if (there) Controlling.shuffled() else Hub.shuffled
        return listOf(
            // its own icon, a playlist with a play arrow (Media3's shuffle star was too like Shuffle). The
            // vector for most; the same as a PNG by URI too, for cars that take icons that way (one
            // showed a blank circle for the vector alone)
            CommandButton.Builder(CommandButton.ICON_UNDEFINED).setCustomIconResId(R.drawable.ic_play_favourite)
                .setIconUri(android.net.Uri.parse("android.resource://$packageName/${R.drawable.ic_play_favourite_car}"))
                .setDisplayName("Play favourite, shuffled")
                .setSessionCommand(FAVOURITE).setSlots(CommandButton.SLOT_FORWARD_SECONDARY, CommandButton.SLOT_OVERFLOW).build(),
            CommandButton.Builder(when (repeat) {
                Player.REPEAT_MODE_ALL -> CommandButton.ICON_REPEAT_ALL
                Player.REPEAT_MODE_ONE -> CommandButton.ICON_REPEAT_ONE
                else -> CommandButton.ICON_REPEAT_OFF
            }).setDisplayName(when (repeat) {
                Player.REPEAT_MODE_ALL -> "Repeat: all"
                Player.REPEAT_MODE_ONE -> "Repeat: this track"
                else -> "Repeat: off"
            }).setSessionCommand(REPEAT).setSlots(CommandButton.SLOT_OVERFLOW).build(),
            CommandButton.Builder(if (shuffled) CommandButton.ICON_SHUFFLE_ON else CommandButton.ICON_SHUFFLE_OFF)
                .setDisplayName(if (shuffled) "Shuffle: on" else "Shuffle: off")
                .setSessionCommand(SHUFFLE).setSlots(CommandButton.SLOT_OVERFLOW).build(),
        ) + if (!CarLink.inCar) emptyList() else listOf(
            CommandButton.Builder(CommandButton.ICON_FLAG_UNFILLED).setDisplayName("Mark Glitch")
                .setSessionCommand(MARK).setSlots(CommandButton.SLOT_OVERFLOW).build(),
        )
    }

    private fun follow() {
        if (Controlling.id != null) {
            val a = away ?: Away(mainLooper).also { away = it }
            if (session.player !== a) session.player = a else a.refresh()
        } else if (session.player !== own) {
            session.player = own
            away?.release(); away = null
        }
        session.setMediaButtonPreferences(buttons())
        WearLink.attach(this, session.player)          // (the watch's screens: WearLink.kt)
    }

    /** A watch's ▶ with nothing queued on the phone (WearLink): the favourite, shuffled and repeating (as ★),
     *  or with no favourite chosen, one of today's For You mixes, at random. On the main thread. */
    fun wearPlayIdle() = library.idle(session)

    /** A watch's repeat, shuffle or ★ button (WearLink), as the session's own buttons do. On the main thread. */
    fun wearCommand(name: String) {
        val c = when (name) { "repeat" -> REPEAT; "shuffle" -> SHUFFLE; "favourite" -> FAVOURITE; else -> return }
        library.custom(session, c)
    }

    override fun onGetSession(controllerInfo: MediaSession.ControllerInfo) = session

    override fun onTaskRemoved(rootIntent: Intent?) {
        val p = session.player
        if (!p.playWhenReady || p.mediaItemCount == 0) stopSelf()  // keep playing if it is
    }

    override fun onDestroy() {
        CarLink.stop()
        WearLink.detach()
        Hub.onModes = null
        Hub.onUser = null
        Controlling.onChange = null
        Controlling.onSay = null
        Lend.end("the player's service ended")   // (5 Dec 2026: the phone's songs lent to another player are taken back)
        autoIn.clear()
        if (session.player !== own) session.player = own
        away?.release(); away = null
        Hub.release()
        session.release()
        super.onDestroy()
    }

    companion object {
        private val REPEAT = SessionCommand("io.github.stormamp.REPEAT", Bundle.EMPTY)
        private val SHUFFLE = SessionCommand("io.github.stormamp.SHUFFLE", Bundle.EMPTY)
        private val FAVOURITE = SessionCommand("io.github.stormamp.FAVOURITE", Bundle.EMPTY)
        private val MARK = SessionCommand("io.github.stormamp.MARK_GLITCH", Bundle.EMPTY)

        // Android Auto's connections to the player that are open now (audit 4 Dec, 11), for the car check
        // (AutoCheck): one kept from before the drive, or made just before the car was noticed, is "picked up"
        // as much as a new one. Only as far as Android says: a connection it never reports closed stays here
        // until the service ends. Nothing here while the service isn't running.
        // (review 5 Dec 2026, M4: Android Auto's connection is never reported closed, so after one good drive
        // every later one counted as picked up. Each is kept with when it was made, and the car check counts
        // only those made since the drive started: AutoCheckRule.connectedThisDrive.)
        private val autoIn = ConcurrentHashMap<MediaSession.ControllerInfo, Long>()
        /** When each of Android Auto's connections that still shows as open was made (wall-clock ms). */
        fun autoConnects(): List<Long> = autoIn.values.toList()

        // The favourite as the screens last had it (app.js keepFav, through MainActivity), for
        // when the server can't be asked and no copy of its answer was kept ("" for none).
        private val favFile get() = java.io.File(java.io.File(Server.app.filesDir, "browse").apply { mkdirs() }, "favourite.txt")
        fun keepFavourite(id: String) { runCatching { favFile.writeText(id) } }
        fun keptFavourite(): String? = runCatching { favFile.readText() }.getOrNull()
    }

    // ------------------------------------------------------------------ the library for Android Auto
    private class Library : MediaLibrarySession.Callback {
        // A list passed to the car is cut short past roughly 500 tracks (it all goes between
        // apps at once), so a bigger playlist is shown as parts: Tracks 1–250, 251–500, ...
        private val PART = 250
        private val SEARCHES_KEPT = 20
        private val exec = MoreExecutors.listeningDecorator(Hub.io)
        private val playlists = ConcurrentHashMap<String, Pair<String, List<Track>>>()  // id -> (title, tracks)
        // query -> tracks: the last SEARCHES_KEPT only (the car asks again for the one it shows; an older one is searched
        // again). It was every search since the service started (audit 2026-11-27, L25)
        private val searches = RecentMap<String, List<Track>>(SEARCHES_KEPT)
        private val posters = ConcurrentHashMap<String, android.net.Uri>()               // playlist id -> poster

        /** Someone else is listening now: nothing of the last person's. */
        fun forget() { playlists.clear(); searches.clear(); posters.clear() }

        private fun folder(id: String, title: String, subtitle: String? = null, type: Int = MediaMetadata.MEDIA_TYPE_PLAYLIST,
                           art: android.net.Uri? = null) =
            MediaItem.Builder().setMediaId(id).setMediaMetadata(
                MediaMetadata.Builder().setTitle(title).setSubtitle(subtitle).setArtworkUri(art)
                    .setIsBrowsable(true).setIsPlayable(false).setMediaType(type).build()).build()

        /** Notes the playlist's poster (the one set in Plex, or Plex's collage) for its items. */
        private fun poster(id: String, thumb: String?): android.net.Uri? =
            ArtProvider.playlistUri(id, thumb, 240)?.also { posters[id] = it }

        /** A track in a list: only what the car shows. (The queue's items carry the whole track;
         *  a list is cut short once it's too big to pass between apps.) */
        private fun playable(id: String, t: Track) = MediaItem.Builder().setMediaId(id).setMediaMetadata(
            MediaMetadata.Builder().setTitle(t.title).setArtist(t.artist).setAlbumTitle(t.album)
                .apply {
                    if (t.local) { if (t.localArt.isNotEmpty()) setArtworkUri(ArtProvider.localUri(t.localArt, 240)) }
                    else if (t.albumKey.isNotEmpty()) setArtworkUri(ArtProvider.uri(t.albumKey, 240))
                }
                .setIsBrowsable(false).setIsPlayable(true).setMediaType(MediaMetadata.MEDIA_TYPE_MUSIC).build()).build()

        /** A playlist's tracks from..until, each playing the whole playlist from there. */
        private fun tracks(id: String, list: List<Track>, from: Int, until: Int) =
            (from until until).map { i -> playable("plt:$id:$i", list[i]) }

        private fun shuffleItem(id: String) = MediaItem.Builder().setMediaId("shuf:$id").setMediaMetadata(
            MediaMetadata.Builder().setTitle("Shuffle").setArtworkUri(posters[id]).setIsBrowsable(false).setIsPlayable(true)
                .setMediaType(MediaMetadata.MEDIA_TYPE_PLAYLIST).build()).build()

        // What the server last said (the playlists, and each one's tracks), kept on the phone,
        // so the car can still list them with no connection. Offline, a playlist shows only
        // its downloaded tracks: the rest couldn't play.
        private val kept: java.io.File by lazy { java.io.File(Server.app.filesDir, "browse").apply { mkdirs() } }

        /** The server's answer (and a copy kept), or with no connection the copy: (text, offline). */
        private fun fetchOrKept(path: String, name: String): Pair<String, Boolean> {
            val f = java.io.File(kept, name)
            if (Server.online()) try {
                // (the car gives up on a slow answer: with a copy to fall back on, wait less)
                val text = Server.getText(path, if (f.isFile) 8000 else 20000)
                if (text.trimStart().let { !it.startsWith("{") && !it.startsWith("[") })
                    throw java.io.IOException("Not StormAmp's answer")    // (a sign-in or error page in between)
                runCatching { java.io.File(kept, "$name.tmp").apply { writeText(text) }.renameTo(f) }
                return text to false
            } catch (e: SignInNeeded) {
                throw e
            } catch (e: Exception) {
                if (!f.isFile) throw e                     // the server can't be reached: the copy, if any
            }
            if (!f.isFile) throw java.io.IOException("No connection")
            return f.readText() to true
        }

        private fun playlist(id: String): Pair<String, List<Track>> {
            // downloaded on the screens ("pl-" + its id): with no connection, that's what plays, as
            // in the Downloaded folder. (Before, only a copy of the server's list kept from an
            // earlier browse counted: never opened in the car, a downloaded favourite couldn't play.)
            val dl = "dl~pl-$id"
            val isDownloaded = { Downloads.lists().any { "dl~" + it.optString("id") == dl } }
            val (text, offline) = try {
                fetchOrKept("/api/playlists/${Server.enc(id)}", "pl_${id.filter(Char::isLetterOrDigit)}.json")
            } catch (e: SignInNeeded) {
                throw e
            } catch (e: Exception) {
                if (isDownloaded()) return downloaded(dl).also { playlists[id] = it }
                throw e
            }
            if (offline && isDownloaded()) return downloaded(dl).also { playlists[id] = it }
            val o = org.json.JSONObject(text)
            val a = o.getJSONArray("items")
            o.optJSONObject("playlist")?.let { poster(id, it.optString("thumb")) }
            val all = (0 until a.length()).map { Track(a.getJSONObject(it).also { j -> j.remove("itemId") }) }
            val p = (o.optJSONObject("playlist")?.optString("title") ?: "Playlist") to
                if (offline) all.filter { Downloads.file(it.rk) != null } else all
            playlists[id] = p
            return p
        }

        /** A downloaded playlist or album ("dl~" + its id in the web screens' downloads), with
         *  only the tracks that are on the phone. */
        private fun downloaded(id: String): Pair<String, List<Track>> {
            val o = Downloads.lists().firstOrNull { "dl~" + it.optString("id") == id }
                ?: throw CantPlay("That download has been removed")
            val a = o.optJSONArray("tracks") ?: org.json.JSONArray()
            val p = o.optString("title") to (0 until a.length()).map { Track(a.getJSONObject(it)) }
                .filter { Downloads.file(it.rk) != null }
            playlists[id] = p
            return p
        }

        private fun load(id: String) = if (id.startsWith("dl~")) downloaded(id) else playlist(id)

        /** The person's favourite playlist's id (set on the web screens), or null. */
        private fun favourite(): String? = runCatching { favouriteId() }.getOrNull()

        /** The favourite's id, or null for none chosen: the server's say, or with no connection the
         *  copy kept from it, or failing that what the screens last told the app (keepFavourite).
         *  Throws when none of those can say. */
        private fun favouriteId(): String? {
            val id = try {
                org.json.JSONObject(fetchOrKept("/api/prefs", "prefs.json").first).optString("favourite")
            } catch (e: SignInNeeded) {
                throw e
            } catch (e: Exception) {
                keptFavourite() ?: throw e
            }
            return id.takeIf { it.isNotEmpty() && it != "null" }
        }

        /** The buttons while another player is being controlled: they go to that one. */
        private fun away(session: MediaSession, c: SessionCommand): ListenableFuture<SessionResult> {
            when (c.customAction) {
                REPEAT.customAction -> Controlling.command("repeat", when (Controlling.repeat()) { "off" -> "all"; "all" -> "one"; else -> "off" })
                SHUFFLE.customAction -> Controlling.command("shuffle", !Controlling.shuffled())
                FAVOURITE.customAction -> return favouritePressed(session, there = true)
                else -> return Futures.immediateFuture(SessionResult(SessionError.ERROR_NOT_SUPPORTED))
            }
            return Futures.immediateFuture(SessionResult(SessionResult.RESULT_SUCCESS))
        }

        /** A message on the car's screen (and the phone's media controls), the playing carrying
         *  on as it was. Without one, a press that didn't start anything looked like nothing. */
        private fun say(session: MediaSession, code: Int, message: String) {
            main.post { runCatching { session.sendError(SessionError(code, message)) } }
        }
        private val main = android.os.Handler(android.os.Looper.getMainLooper())

        /** Nothing queued and ▶ pressed on a watch (2026-11-20): the favourite, as ★ plays it (with its Shuffle
         *  Settings), or with none chosen, one of today's For You mixes (Library › Made for You), picked at random
         *  and played in its own order. Said on the phone when there's neither. */
        fun idle(session: MediaSession) {
            exec.submit {
                val fav = runCatching { favouriteId() }.getOrNull()
                if (fav != null) { favouritePressed(session, there = false); return@submit }
                try {
                    val mixes = Server.getObject("/api/foryou").optJSONArray("mixes")
                    if (mixes == null || mixes.length() == 0) {
                        say(session, SessionError.ERROR_INVALID_STATE, "Nothing to play: no favourite playlist (☆ Favourite on a playlist), and no For You mixes yet")
                        return@submit
                    }
                    val m = mixes.getJSONObject(kotlin.random.Random.nextInt(mixes.length()))
                    val d = Server.getObject("/api/foryou/mix?id=" + Server.enc(m.optString("id")))
                    val a = d.optJSONArray("tracks") ?: org.json.JSONArray()
                    val list = (0 until a.length()).map { Track(a.getJSONObject(it)) }
                    val title = d.optJSONObject("mix")?.optString("title")?.ifEmpty { null } ?: m.optString("title")
                    if (list.isEmpty()) {
                        say(session, SessionError.ERROR_INVALID_STATE, "“$title” has nothing to play")
                        return@submit
                    }
                    PlayLog.add("the watch's play with nothing queued: a For You mix (no favourite)")
                    Hub.withPlayer { p ->
                        if (p.mediaItemCount > 0) return@withPlayer         // (something was queued meanwhile: that, then)
                        Hub.nextFrom = title; Hub.nextShuffled = false; Hub.nextOrig = null
                        p.setMediaItems(list.map { it.item() }, 0, 0)
                        p.prepare(); p.play()
                    }
                } catch (e: SignInNeeded) {
                    say(session, SessionError.ERROR_SESSION_AUTHENTICATION_EXPIRED, "Sign in to StormAmp on the phone to play something")
                } catch (e: Exception) {
                    say(session, SessionError.ERROR_INVALID_STATE, "Nothing queued, no favourite playlist, and For You couldn't be read: ${e.message}")
                }
            }
        }

        /** "Play favourite, shuffled": the favourite from a random track, shuffled and repeating,
         *  here or on the player being controlled (there). Already playing it: it carries on,
         *  shuffled and repeating, as the screens' ★ does. Each outcome but a plain start is said. */
        private fun favouritePressed(session: MediaSession, there: Boolean): ListenableFuture<SessionResult> = exec.submit<SessionResult> {
            try {
                // (not favourite(): with no connection and no copy kept, that's "none", which isn't so)
                val id = favouriteId()
                if (id == null) {
                    say(session, SessionError.ERROR_INVALID_STATE, "No favourite yet: choose one with ☆ Favourite at the top of a playlist")
                    return@submit SessionResult(SessionError.ERROR_BAD_VALUE)
                }
                val (title, list) = load(id)
                if (list.isEmpty()) {
                    say(session, SessionError.ERROR_INVALID_STATE,
                        if (!Server.online()) "None of “$title” is downloaded" else "“$title” has nothing to play")
                    return@submit SessionResult(SessionError.ERROR_BAD_VALUE)
                }
                val keys = list.map { it.key }.toHashSet()
                val sets = shuffleSettings(id)             // (its Shuffle Settings: read here, off the main thread)
                if (there) Hub.withPlayer {                // (on the main thread)
                    val st = Controlling.state
                    if (st != null && st.optString("from") == title && (!st.has("count") || st.optInt("count") >= list.size) &&
                        st.optJSONObject("track")?.let { Track(it).key in keys } == true) {
                        val was = st.optBoolean("shuffle") && Controlling.repeat() == "all" && st.optBoolean("playing")
                        if (!st.optBoolean("shuffle")) Controlling.command("shuffle", true)
                        if (Controlling.repeat() != "all") Controlling.command("repeat", "all")
                        if (!st.optBoolean("playing")) Controlling.command("play")
                        say(session, SessionError.ERROR_SESSION_CONTENT_ALREADY_PLAYING, already(title, was))
                        return@withPlayer
                    }
                    val tracks = org.json.JSONArray().apply { ShuffleRule.shuffled(list, sets).forEach { put(it.json) } }
                    Controlling.command("load", org.json.JSONObject().put("tracks", tracks).put("index", 0)
                        .put("from", title).put("shuffled", true).put("at", 0).put("play", true).put("repeat", "all"))
                    Controlling.command("repeat", "all")
                } else Hub.withPlayer { p ->
                    // already playing the favourite (the same playlist, the same tracks): it
                    // isn't started again, only shuffled and repeating, and playing
                    // (a song played More Often is in the queue more than once: Shuffle Settings)
                    if (Hub.from == title && p.mediaItemCount >= list.size &&
                        (0 until p.mediaItemCount).all { Track.of(p.getMediaItemAt(it))?.key in keys }) {
                        val was = Hub.shuffled && p.repeatMode == Player.REPEAT_MODE_ALL && p.isPlaying
                        if (!Hub.shuffled) Hub.shuffle(true)
                        if (p.repeatMode != Player.REPEAT_MODE_ALL) Hub.command("repeat", "all")
                        if (p.playbackState == Player.STATE_IDLE) p.prepare()
                        p.play()
                        // its Favourite Song to now playing, the rest pushed down, then one of the Favourite
                        // Artist's (ShuffleRule.bump, 22 Nov 2026): straight away in the car and on the watch (the
                        // screens ask first). Neither set, or in place already: as before. (Posted, so it's
                        // after the shuffle above, which withPlayer does in turn.)
                        Hub.withPlayer { q ->
                            val items = (0 until q.mediaItemCount).map { k ->
                                Track.of(q.getMediaItemAt(k))?.let { ShuffleRule.item(it) } ?: ShuffleRule.Item("", "", 0.0)
                            }
                            val b = ShuffleRule.bump(items, q.currentMediaItemIndex, sets)
                            if (b == null) {
                                say(session, SessionError.ERROR_SESSION_CONTENT_ALREADY_PLAYING, already(title, was))
                                return@withPlayer
                            }
                            val change = b.order[b.at] != q.currentMediaItemIndex
                            b.moves.forEach { (from, to) -> q.moveMediaItem(from, to) }
                            if (change) q.seekToDefaultPosition(b.at)
                        }
                        return@withPlayer
                    }
                    val (_, shuffled) = favouriteQueue(title, list, sets)
                    p.setMediaItems(shuffled.map { it.item() }, 0, 0)
                    p.prepare(); p.play()
                }
                SessionResult(SessionResult.RESULT_SUCCESS)
            } catch (e: Exception) {
                if (e is SignInNeeded) {
                    say(session, SessionError.ERROR_SESSION_AUTHENTICATION_EXPIRED, "Sign in to StormAmp on the phone to play your favourite")
                    SessionResult(SessionError.ERROR_SESSION_AUTHENTICATION_EXPIRED)
                } else {
                    say(session, SessionError.ERROR_IO, "Couldn't load your favourite: can't reach StormAmp")
                    SessionResult(SessionError.ERROR_IO)
                }
            }
        }
        private fun already(title: String, was: Boolean) =
            if (was) "★ $title is already playing, shuffled and repeating" else "★ $title: carrying on, shuffled and repeating"

        /** The favourite as a queue: shuffled (so from a random track), with repeat all. */
        private fun favouriteQueue(title: String, list: List<Track>, sets: ShuffleRule.Settings?): Pair<String, List<Track>> {
            Hub.nextFrom = title; Hub.nextShuffled = true; Hub.nextOrig = list.map { it.json.toString() }
            Hub.nextShufSettings = sets   // (each time round on Repeat all shuffled by them too: QueueFill)
            Hub.command("repeat", "all")
            return title to ShuffleRule.shuffled(list, sets)
        }

        /** A playlist's Shuffle Settings (the person's, set on the web screens: prefs "shuffle"; ShuffleRule),
         *  or null for none, or when they can't be read. A downloaded playlist ("dl~pl-" + its id) has its own.
         *  (A phone song's part is kept by the web screens on the phone and isn't here.) Not on the main thread. */
        private fun shuffleSettings(id: String): ShuffleRule.Settings? {
            val pid = when {
                id.startsWith("dl~pl-") -> id.removePrefix("dl~pl-")
                id.startsWith("dl~") -> return null
                else -> id
            }
            return runCatching {
                ShuffleRule.Settings.of(org.json.JSONObject(fetchOrKept("/api/prefs", "prefs.json").first).optJSONObject("shuffle")?.optJSONObject(pid))
            }.getOrNull()
        }

        private fun search(query: String): List<Track> {
            // the phone's own songs too, if Settings says (LocalMusic: found on the phone, and nothing of them is sent)
            val here = if (LocalMusic.searchOn(Server.app) && LocalMusic.granted(Server.app))
                LocalMusic.search(Server.app, query, 50).optJSONArray("tracks")?.let { a -> (0 until a.length()).map { Track(a.getJSONObject(it)) } }.orEmpty()
                else emptyList()
            val list = try {
                val a = Server.getObject("/api/browse/search?q=${Server.enc(query)}").optJSONArray("tracks")
                (if (a == null) emptyList() else (0 until a.length()).map { Track(a.getJSONObject(it)) }) + here
            } catch (e: Exception) {
                if (here.isEmpty()) throw e
                here                                          // (StormAmp out of reach: the phone's still play)
            }
            searches[query] = list
            return list
        }

        // ---- On This Phone (LocalMusic): the phone's own songs, by album, and its .m3u playlists (read afresh each time)
        private fun phoneFolder(): List<MediaItem> {
            val c = Server.app
            if ((!LocalMusic.granted(c) || LocalMusic.songs(c).isEmpty()) && PhonePlaylists.forCar(c).isEmpty()) return emptyList()
            return listOf(folder("lm", "On This Phone", "Music stored on this phone", MediaMetadata.MEDIA_TYPE_FOLDER_MIXED))
        }
        private fun phoneChildren(id: String): List<MediaItem> {
            val c = Server.app
            return when {
                id == "lm" -> (if (PhonePlaylists.forCar(c).isEmpty()) emptyList() else listOf(folder("lm:mine", "Phone Playlists", "Made in StormAmp", MediaMetadata.MEDIA_TYPE_FOLDER_PLAYLISTS))) +
                    (if (!LocalMusic.granted(c) || LocalMusic.songs(c).isEmpty()) emptyList() else listOf(
                    MediaItem.Builder().setMediaId("lmshuf").setMediaMetadata(MediaMetadata.Builder().setTitle("Shuffle All")
                        .setIsBrowsable(false).setIsPlayable(true).setMediaType(MediaMetadata.MEDIA_TYPE_PLAYLIST).build()).build(),
                    folder("lm:albums", "Albums", null, MediaMetadata.MEDIA_TYPE_FOLDER_ALBUMS))) +
                    (if (!LocalMusic.granted(c) || LocalMusic.playlistsForCar(c).isEmpty()) emptyList() else listOf(folder("lm:pls", "Playlist Files", "Their .m3u files", MediaMetadata.MEDIA_TYPE_FOLDER_PLAYLISTS)))
                // the phone's own playlists (PhonePlaylists): its songs and the library's together
                id == "lm:mine" -> PhonePlaylists.forCar(c).map { (pid, name) -> folder("lm:mp:$pid", name) }
                id.startsWith("lm:mp:") -> {
                    val pid = id.removePrefix("lm:mp:")
                    PhonePlaylists.tracks(c, pid).second.mapIndexed { i, j -> playable("lmm:$pid:$i", Track(j)) }
                }
                id == "lm:albums" -> LocalMusic.albums(c).map { (al, l) ->
                    folder("lm:al:$al", l[0].album.ifEmpty { "Unknown Album" }, l[0].who.ifEmpty { "Unknown Artist" }, MediaMetadata.MEDIA_TYPE_ALBUM,
                        ArtProvider.localUri(l[0].id.toString(), 240))
                }
                id.startsWith("lm:al:") -> {
                    val al = id.removePrefix("lm:al:")
                    phoneAlbum(al).second.mapIndexed { i, t -> playable("lmt:$al:$i", t) }
                }
                id == "lm:pls" -> LocalMusic.playlistsForCar(c).map { (pid, title) -> folder("lm:pl:$pid", title) }
                id.startsWith("lm:pl:") -> {
                    val pid = id.removePrefix("lm:pl:")
                    LocalMusic.playlistTracks(c, pid).second.mapIndexed { i, j -> playable("lmp:$pid:$i", Track(j)) }
                }
                else -> emptyList()
            }
        }
        private fun phoneAlbum(al: String): Pair<String, List<Track>> {
            val l = LocalMusic.albums(Server.app).firstOrNull { it.first.toString() == al }?.second ?: emptyList()
            return (l.firstOrNull()?.album?.ifEmpty { null } ?: "On the Phone") to l.map { Track(LocalMusic.json(it)) }
        }

        // The search that failed last (but for being signed out), and when: the car asks for its results straight
        // after being told there are none. Only for a moment, and never kept as a search's answer: the same words
        // are searched for properly the next time.
        @Volatile private var noneFor: Pair<String, Long>? = null
        private val NONE_MS = 15_000L

        /** Something the car chose can't be played, in words for its screen (onSetMediaItems says them). */
        private class CantPlay(message: String) : java.io.IOException(message)
        /** "Play music" while it's playing already: left alone, and nothing is said. */
        private class CarriedOn : java.io.IOException("already playing")

        /** What's there now, for "play music" with no words: is it playing, the queue the app remembers (as
         *  "Resume" gives it: Hub.savedQueue), and whether that queue has run out. Only looked at, on the main
         *  thread, and waited for here; null if the main thread didn't get to it in time (nothing is changed by
         *  it, then or late). */
        private class Now(val playing: Boolean, val queue: Triple<List<MediaItem>, Int, Long>?, val ended: Boolean)
        private fun now(session: MediaSession): Now? {
            val got = com.google.common.util.concurrent.SettableFuture.create<Now>()
            main.post {
                runCatching {
                    Now(session.player.isPlaying, Hub.savedQueue(), Hub.player?.playbackState == Player.STATE_ENDED)
                }.onSuccess { got.set(it) }.onFailure { got.setException(it) }
            }
            return runCatching { got.get(3, java.util.concurrent.TimeUnit.SECONDS) }.getOrNull()
        }

        /** "Play music" with no words: what's queued carries on (given back as it is, so it's made ready, and
         *  played only if that was asked: a car may only be getting ready); a queue that has run out starts again
         *  from its top; with nothing queued, the favourite. Already playing: left alone. CarRule.blank says which. */
        private fun blankPlay(session: MediaSession, favourite: () -> MediaSession.MediaItemsWithStartPosition): MediaSession.MediaItemsWithStartPosition {
            val n = now(session)
            val what = CarRule.blank(n != null, n?.playing == true, n?.queue?.first?.size ?: 0, n?.ended == true)
            PlayLog.add("asked to play with no words: $what")
            val q = n?.queue
            return when (what) {
                CarRule.Blank.LEAVE -> throw CarriedOn()
                CarRule.Blank.BUSY -> throw CantPlay("StormAmp was busy: try that again")
                CarRule.Blank.FAVOURITE -> favourite()
                CarRule.Blank.RESTART -> MediaSession.MediaItemsWithStartPosition(q!!.first, 0, 0)
                CarRule.Blank.RESUME -> MediaSession.MediaItemsWithStartPosition(q!!.first, q.second, q.third)
            }
        }

        private fun <T : Any> fail(e: Throwable): LibraryResult<T> = LibraryResult.ofError<T>(
            if (e is SignInNeeded) SessionError.ERROR_SESSION_AUTHENTICATION_EXPIRED else SessionError.ERROR_IO)

        private fun <T> page(list: List<T>, page: Int, size: Int): ImmutableList<T> =
            ImmutableList.copyOf(list.drop(page * size).take(size))

        // (only the phone's own parts, Android Auto and the like, and StormAmp itself: Callers)
        override fun onConnect(session: MediaSession, controller: MediaSession.ControllerInfo): MediaSession.ConnectionResult =
            if (!Callers.allowed(Server.app, controller.packageName, controller.uid, controller.isTrusted))
                MediaSession.ConnectionResult.reject()
            else MediaSession.ConnectionResult.AcceptedResultBuilder(session.also {
                PlayLog.add("connected: ${controller.packageName}")
                if (controller.packageName == AutoCheck.AUTO) {
                    autoIn[controller] = System.currentTimeMillis()   // (audit 4 Dec, 11: connected right now, for the car check)
                    AutoCheck.bound(Server.app)            // (the car check: it's in the car)
                }
            })
                .setAvailableSessionCommands(MediaSession.ConnectionResult.DEFAULT_SESSION_AND_LIBRARY_COMMANDS.buildUpon()
                    .add(REPEAT).add(SHUFFLE).add(FAVOURITE).add(MARK).build())
                .build()

        override fun onDisconnected(session: MediaSession, controller: MediaSession.ControllerInfo) {
            autoIn.remove(controller)
            PlayLog.add("disconnected: ${controller.packageName}")
        }

        /** What the car, the notification, a headset's buttons or another app told the player to do, and which of
         *  them it was: written down (PlayLog), then done as usual. */
        override fun onPlayerCommandRequest(session: MediaSession, controller: MediaSession.ControllerInfo, playerCommand: Int): Int {
            PlayLog.commandName(playerCommand)?.let { PlayLog.add("command $it by ${controller.packageName} | ${PlayLog.where(session.player)}") }
            return SessionResult.RESULT_SUCCESS
        }

        override fun onCustomCommand(session: MediaSession, controller: MediaSession.ControllerInfo,
                                     customCommand: SessionCommand, args: Bundle): ListenableFuture<SessionResult> =
            custom(session.also { PlayLog.add("button ${customCommand.customAction} by ${controller.packageName}") }, customCommand)

        /** Repeat, shuffle and ★: the session's buttons, and a watch's (PlaybackService.wearCommand). */
        fun custom(session: MediaSession, customCommand: SessionCommand): ListenableFuture<SessionResult> {
            if (customCommand.customAction == MARK.customAction) {     // (whichever player is showing: it only writes a line)
                if (CarLink.inCar) {       // (logging turned off with the button still showing: nothing to say it marked)
                    CarLink.mark(PlayLog.where(session.player))
                    say(session, SessionError.ERROR_SESSION_CONTENT_ALREADY_PLAYING, "Glitch marked")
                }
                return Futures.immediateFuture(SessionResult(SessionResult.RESULT_SUCCESS))
            }
            if (Controlling.id != null) return away(session, customCommand)
            when (customCommand.customAction) {
                REPEAT.customAction -> Hub.command("repeat", when (session.player.repeatMode) {
                    Player.REPEAT_MODE_OFF -> "all"; Player.REPEAT_MODE_ALL -> "one"; else -> "off"  // as the web's button cycles
                })
                SHUFFLE.customAction -> Hub.shuffle(!Hub.shuffled)
                FAVOURITE.customAction -> return favouritePressed(session, there = false)
                else -> return Futures.immediateFuture(SessionResult(SessionError.ERROR_NOT_SUPPORTED))
            }
            return Futures.immediateFuture(SessionResult(SessionResult.RESULT_SUCCESS))
        }

        override fun onGetLibraryRoot(session: MediaLibrarySession, browser: MediaSession.ControllerInfo,
                                      params: LibraryParams?): ListenableFuture<LibraryResult<MediaItem>> {
            val extras = Bundle().apply {
                putBoolean("android.media.browse.SEARCH_SUPPORTED", true)
                putInt("android.media.browse.CONTENT_STYLE_BROWSABLE_HINT", 1)  // lists
                putInt("android.media.browse.CONTENT_STYLE_PLAYABLE_HINT", 1)
            }
            return Futures.immediateFuture(LibraryResult.ofItem(
                folder("root", "Playlists", type = MediaMetadata.MEDIA_TYPE_FOLDER_MIXED), LibraryParams.Builder().setExtras(extras).build()))
        }

        override fun onGetChildren(session: MediaLibrarySession, browser: MediaSession.ControllerInfo, parentId: String,
                                   page: Int, pageSize: Int, params: LibraryParams?): ListenableFuture<LibraryResult<ImmutableList<MediaItem>>> =
            exec.submit<LibraryResult<ImmutableList<MediaItem>>> {
                try {
                    val items: List<MediaItem> = when {
                        parentId == "root" -> listOf(folder("playlists", "Playlists", type = MediaMetadata.MEDIA_TYPE_FOLDER_PLAYLISTS)) +
                            (if (Downloads.lists().isEmpty()) emptyList()
                            else listOf(folder("downloads", "Downloaded", "Plays with no connection", MediaMetadata.MEDIA_TYPE_FOLDER_PLAYLISTS))) +
                            phoneFolder()
                        parentId == "lm" || parentId.startsWith("lm:") -> phoneChildren(parentId)
                        parentId == "downloads" -> Downloads.lists().map { o ->
                            val n = o.optJSONArray("tracks")?.length() ?: 0
                            val first = o.optJSONArray("tracks")?.optJSONObject(0)?.optString("albumKey").orEmpty()
                            val art = if (first.isEmpty()) null else ArtProvider.uri(first, 240)
                            folder("pl:dl~" + o.optString("id"), o.optString("title"), "$n tracks", art = art)
                                .also { _ -> art?.let { posters["dl~" + o.optString("id")] = it } }
                        }
                        // as on the screens: A–Z, then the smart playlists
                        // the favourite first (playing it shuffled, repeating), then as on the screens
                        parentId == "playlists" -> fetchOrKept("/api/playlists", "playlists.json").let { (text, offline) ->
                            val a = org.json.JSONArray(text)
                            val fav = favourite()?.let { f -> (0 until a.length()).map { a.getJSONObject(it) }.firstOrNull { it.optString("id") == f } }
                            listOfNotNull(fav?.let { p ->
                                val id = p.optString("id")
                                MediaItem.Builder().setMediaId("fav:$id").setMediaMetadata(
                                    MediaMetadata.Builder().setTitle("★ " + p.optString("title")).setSubtitle("Favourite: shuffled, repeating")
                                        .setArtworkUri(poster(id, p.optString("thumb"))).setIsBrowsable(false).setIsPlayable(true)
                                        .setMediaType(MediaMetadata.MEDIA_TYPE_PLAYLIST).build()).build()
                            }) + (0 until a.length()).map { a.getJSONObject(it) }
                                .sortedWith(compareBy<org.json.JSONObject> { it.optBoolean("smart") }
                                    .thenBy(String.CASE_INSENSITIVE_ORDER) { it.optString("title") })
                                .map { p ->
                                    val id = p.optString("id")
                                    folder("pl:$id", p.optString("title"),
                                        if (offline) "No connection: downloaded songs only" else "${p.optInt("count")} tracks",
                                        art = poster(id, p.optString("thumb")))
                                }
                        }
                        parentId.startsWith("pl:") -> {
                            val id = parentId.removePrefix("pl:")
                            val (_, list) = load(id)
                            (if (list.isEmpty()) emptyList() else listOf(shuffleItem(id))) + if (list.size <= PART) tracks(id, list, 0, list.size)
                            else (list.indices step PART).map { s ->
                                val e = minOf(s + PART, list.size)
                                folder("part:$id:$s", "Tracks ${s + 1}–$e", list[s].title, MediaMetadata.MEDIA_TYPE_FOLDER_MIXED, posters[id])
                            }
                        }
                        parentId.startsWith("part:") -> {
                            val (id, s) = parentId.removePrefix("part:").let { it.substringBeforeLast(":") to (it.substringAfterLast(":").toIntOrNull() ?: 0) }
                            val list = (playlists[id] ?: load(id)).second
                            tracks(id, list, s, minOf(s + PART, list.size))
                        }
                        else -> emptyList()
                    }
                    LibraryResult.ofItemList(page(items, page, pageSize), params)
                } catch (e: Exception) {
                    fail(e)
                }
            }

        override fun onGetItem(session: MediaLibrarySession, browser: MediaSession.ControllerInfo,
                               mediaId: String): ListenableFuture<LibraryResult<MediaItem>> =
            Futures.immediateFuture(when (mediaId) {
                // what Now Playing's links open (Track.item): the car asks what the item is first
                Track.PLAYLISTS -> LibraryResult.ofItem(folder(Track.PLAYLISTS, "Playlists", type = MediaMetadata.MEDIA_TYPE_FOLDER_PLAYLISTS), null)
                "root" -> LibraryResult.ofItem(folder("root", "Playlists", type = MediaMetadata.MEDIA_TYPE_FOLDER_MIXED), null)
                else -> LibraryResult.ofError(SessionError.ERROR_NOT_SUPPORTED)
            })

        /** The car keeps up with a folder it shows (Media3's own would ask onGetItem, which
         *  isn't supported here, and so never tell the car of changes: see Hub.onUser). */
        override fun onSubscribe(session: MediaLibrarySession, browser: MediaSession.ControllerInfo, parentId: String,
                                 params: LibraryParams?): ListenableFuture<LibraryResult<Void>> =
            Futures.immediateFuture(LibraryResult.ofVoid())

        override fun onSearch(session: MediaLibrarySession, browser: MediaSession.ControllerInfo, query: String,
                              params: LibraryParams?): ListenableFuture<LibraryResult<Void>> =
            exec.submit<LibraryResult<Void>> {
                try {
                    val found = search(query).size
                    noneFor = null
                    session.notifySearchResultChanged(browser, query, CarRule.found(found), params)
                    LibraryResult.ofVoid()
                } catch (e: Exception) {
                    // (the car waits to be told how many were found before it asks for them: told nothing - the
                    // search failed: no connection and none of the phone's songs match, or signed out - its
                    // search screen spun for good. So it's always told, "none" here: audit 2026-11-30, 11.
                    // Signed out is still said, by the answers here and to its asking for the results.)
                    if (e !is SignInNeeded) noneFor = query to android.os.SystemClock.elapsedRealtime()
                    runCatching { session.notifySearchResultChanged(browser, query, CarRule.found(null), params) }
                    fail(e)
                }
            }

        override fun onGetSearchResult(session: MediaLibrarySession, browser: MediaSession.ControllerInfo, query: String,
                                       page: Int, pageSize: Int, params: LibraryParams?): ListenableFuture<LibraryResult<ImmutableList<MediaItem>>> =
            exec.submit<LibraryResult<ImmutableList<MediaItem>>> {
                try {
                    // (the search that just failed: its "none found", not the same long wait over again)
                    val none = CarRule.noneStill(noneFor, query, android.os.SystemClock.elapsedRealtime(), NONE_MS)
                    val list = searches[query] ?: if (none) emptyList() else search(query)
                    LibraryResult.ofItemList(page(list.take(PART).mapIndexed { i, t -> playable("srch:$i:$query", t) }, page, pageSize), params)
                } catch (e: Exception) {
                    fail(e)
                }
            }

        /** What the car (or the Assistant) chose, as the queue to play: a playlist from the
         *  chosen track, a shuffled playlist, or search results from the chosen one. */
        override fun onSetMediaItems(mediaSession: MediaSession, controller: MediaSession.ControllerInfo,
                                     mediaItems: MutableList<MediaItem>, startIndex: Int,
                                     startPositionMs: Long): ListenableFuture<MediaSession.MediaItemsWithStartPosition> =
            exec.submit<MediaSession.MediaItemsWithStartPosition> {
              try {
                val first = mediaItems.firstOrNull()
                val id = first?.mediaId ?: ""
                PlayLog.add("queue chosen by ${controller.packageName}: ${mediaItems.size} given, from $startIndex" +
                    // (only what kind of thing it is: an id can carry a phone playlist's or folder's name, which stays on the phone)
                    (id.substringBefore(':', "").takeIf { k -> k.isNotEmpty() && k.length <= 10 && k.all { it.isLetterOrDigit() } }?.let { ", a \"$it\" id" } ?: ""))
                val query = first?.requestMetadata?.searchQuery
                fun queue(title: String, list: List<Track>, start: Int, unshuffled: List<Track>? = null,
                          none: String? = null): MediaSession.MediaItemsWithStartPosition {
                    // (nothing in it that can play - with no connection, none of it downloaded: an empty queue
                    // handed back would take away what's playing now, for nothing. Said instead.)
                    if (list.isEmpty()) throw CantPlay(none ?: if (!Server.online()) "None of “$title” is downloaded" else "“$title” has nothing to play")
                    Hub.nextFrom = title; Hub.nextShuffled = unshuffled != null
                    Hub.nextOrig = unshuffled?.map { it.json.toString() }
                    return MediaSession.MediaItemsWithStartPosition(list.map { it.item() }, start.coerceIn(0, maxOf(0, list.size - 1)), 0)
                }
                /** The favourite, shuffled and repeating, as ★ plays it: or why not, in words. */
                fun favouriteItems(): MediaSession.MediaItemsWithStartPosition {
                    // (favouriteId, not favourite(): can't be read isn't "none chosen")
                    val fid = favouriteId() ?: throw CantPlay("No favourite yet: choose one with ☆ Favourite at the top of a playlist")
                    val (title, all) = load(fid)
                    if (all.isEmpty()) throw CantPlay(if (!Server.online()) "None of “$title” is downloaded" else "“$title” has nothing to play")
                    val (_, list) = favouriteQueue(title, all, shuffleSettings(fid))
                    return MediaSession.MediaItemsWithStartPosition(list.map { it.item() }, 0, 0)
                }
                when {
                    id.startsWith("plt:") -> {
                        val (pid, i) = id.removePrefix("plt:").split(":").let { it[0] to (it.getOrNull(1)?.toIntOrNull() ?: 0) }
                        val (title, list) = playlists[pid] ?: load(pid)
                        queue(title, list, i)
                    }
                    id.startsWith("fav:") -> favouriteItems()
                    id.startsWith("shuf:") -> {
                        val pid = id.removePrefix("shuf:")
                        val (title, list) = playlists[pid] ?: load(pid)
                        val sets = shuffleSettings(pid)
                        Hub.nextShufSettings = sets   // (each time round on Repeat all shuffled by them too: QueueFill)
                        queue(title, ShuffleRule.shuffled(list, sets), 0, unshuffled = list)   // (its Shuffle Settings)
                    }
                    id == "lmshuf" -> {
                        val list = LocalMusic.songs(Server.app).map { Track(LocalMusic.json(it)) }
                        if (list.isEmpty()) throw CantPlay("No music on the phone")
                        queue("On the Phone", list.shuffled(), 0, unshuffled = list)
                    }
                    id.startsWith("lmt:") -> {
                        val (al, i) = id.removePrefix("lmt:").let { it.substringBeforeLast(":") to (it.substringAfterLast(":").toIntOrNull() ?: 0) }
                        val (title, list) = phoneAlbum(al)
                        queue(title, list, i, none = "That album isn't on the phone any more")
                    }
                    id.startsWith("lmp:") -> {
                        val (pid, i) = id.removePrefix("lmp:").let { it.substringBeforeLast(":") to (it.substringAfterLast(":").toIntOrNull() ?: 0) }
                        val (title, list) = LocalMusic.playlistTracks(Server.app, pid)
                        queue(title, list.map { Track(it) }, i, none = "Nothing in that playlist can be played")
                    }
                    id.startsWith("lmm:") -> {
                        val (pid, i) = id.removePrefix("lmm:").let { it.substringBeforeLast(":") to (it.substringAfterLast(":").toIntOrNull() ?: 0) }
                        val list = PhonePlaylists.tracks(Server.app, pid).second
                        if (list.isEmpty()) throw CantPlay("Nothing in that playlist can be played")
                        queue("Phone Playlist", list.map { Track(it) }, i)   // (its name stays on the phone: "from" is told to the server)
                    }
                    id.startsWith("srch:") -> {
                        val rest = id.removePrefix("srch:")
                        val i = rest.substringBefore(":").toIntOrNull() ?: 0
                        val q = rest.substringAfter(":")
                        queue("Search: $q", searches[q] ?: search(q), i, none = "Nothing found for “$q”")
                    }
                    !query.isNullOrBlank() -> queue("Search: $query", search(query), 0, none = "Nothing found for “$query”")  // "play ... on StormAmp"
                    else -> {
                        // anything else (e.g. the queue's own items): play them as they are, if they're ours
                        val list = mediaItems.mapNotNull { Track.of(it) }
                        when {
                            // (as before: ours, or nothing given at all, which empties the queue as asked)
                            list.isNotEmpty() || mediaItems.isEmpty() ->
                                MediaSession.MediaItemsWithStartPosition(list.map { it.item() }, startIndex.coerceAtLeast(0), startPositionMs)
                            // "play music" with no words (the Assistant, a car's voice button): one item with no id
                            // and nothing to search for. Handing back an empty queue for it took away what was
                            // queued (audit 2026-11-30, 12). What's queued carries on; with nothing queued, the
                            // favourite, as ★ plays it (blankPlay).
                            id.isEmpty() && first?.requestMetadata?.mediaUri == null -> blankPlay(mediaSession) { favouriteItems() }
                            // (something that isn't StormAmp's: the queue is left as it is)
                            else -> throw CantPlay("StormAmp can't play that")
                        }
                    }
                }
              } catch (e: Exception) {
                // (the queue stays as it was. Said on the car's screen, as ★ says its outcomes: before, the press
                // just did nothing - a playlist not kept for offline with no connection, no favourite chosen)
                when (e) {
                    is CarriedOn -> {}
                    is SignInNeeded -> say(mediaSession, SessionError.ERROR_SESSION_AUTHENTICATION_EXPIRED, "Sign in to StormAmp on the phone to play that")
                    is CantPlay -> say(mediaSession, SessionError.ERROR_INVALID_STATE, e.message ?: "StormAmp can't play that")
                    else -> say(mediaSession, SessionError.ERROR_IO,
                        if (!Server.online()) "No connection, and that isn't downloaded" else "Couldn't load that: can't reach StormAmp")
                }
                if (e !is CarriedOn) PlayLog.add("the queue chosen couldn't be played (${e.javaClass.simpleName}): left as it was")
                throw e
              }
            }

        override fun onAddMediaItems(mediaSession: MediaSession, controller: MediaSession.ControllerInfo,
                                     mediaItems: MutableList<MediaItem>): ListenableFuture<MutableList<MediaItem>> =
            Futures.immediateFuture(mediaItems.mapNotNull { Track.of(it)?.item() }.toMutableList())

        /** "Resume" from the car or the system: the queue the app remembered. */
        override fun onPlaybackResumption(mediaSession: MediaSession, controller: MediaSession.ControllerInfo,
                                          isForPlayback: Boolean): ListenableFuture<MediaSession.MediaItemsWithStartPosition> {
            PlayLog.add("resume asked by ${controller.packageName} (to play: $isForPlayback)")
            val saved = Hub.savedQueue()
                ?: return Futures.immediateFailedFuture(UnsupportedOperationException("Nothing to resume"))
            return Futures.immediateFuture(MediaSession.MediaItemsWithStartPosition(saved.first, saved.second, saved.third))
        }
    }
}

/** What the car is answered, apart from Android so it can be tested (CarRuleTest). */
internal object CarRule {
    /** "Play music" with no words. LEAVE: it's playing already. RESUME: the queue that's there, from where it was.
     *  RESTART: that queue from its top (it had run out: from where it was, nothing would play). FAVOURITE: nothing
     *  is queued. BUSY: what's there couldn't be looked at in time, so nothing is touched (never the favourite
     *  over a queue that might be there). */
    enum class Blank { LEAVE, RESUME, RESTART, FAVOURITE, BUSY }
    fun blank(looked: Boolean, playing: Boolean, queued: Int, ended: Boolean): Blank = when {
        !looked -> Blank.BUSY
        playing -> Blank.LEAVE
        queued == 0 -> Blank.FAVOURITE
        ended -> Blank.RESTART
        else -> Blank.RESUME
    }

    /** How many the car is told a search found: always a number, none when the search failed (null). Told
     *  nothing, its search screen waited for good. */
    fun found(count: Int?): Int = count ?: 0

    /** Is `query` the search that failed a moment ago (`failed`: its words and when; within `ms`)? Then its
     *  results are "none" without searching again. */
    fun noneStill(failed: Pair<String, Long>?, query: String, now: Long, ms: Long): Boolean =
        failed != null && failed.first == query && now - failed.second < ms
}
