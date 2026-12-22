package io.github.stormamp

import android.content.ComponentName
import android.media.MediaMetadata
import android.media.browse.MediaBrowser
import android.media.session.MediaController
import android.media.session.PlaybackState
import android.os.Bundle
import android.os.Handler
import android.os.HandlerThread
import androidx.test.ext.junit.runners.AndroidJUnit4
import androidx.test.platform.app.InstrumentationRegistry
import org.junit.After
import org.junit.Assert.assertEquals
import org.junit.Assert.assertNotNull
import org.junit.Assert.assertTrue
import org.junit.Before
import org.junit.Test
import org.junit.runner.RunWith
import java.util.concurrent.CompletableFuture
import java.util.concurrent.TimeUnit

/**
 * The library as Android Auto sees it: connects with Android's own MediaBrowser (what the car
 * uses), browses Playlists, plays a track from a playlist and a search, and checks the player
 * follows. Against a test server (see connect() and android/README.md, "Testing").
 *
 * Big playlists matter here: everything a browse returns crosses between apps in one go.
 * The test server's person has "Age of Empires" as their favourite (☆ Favourite on its page).
 */
@RunWith(AndroidJUnit4::class)
class AutoBrowseTest {
    private val ctx = InstrumentationRegistry.getInstrumentation().targetContext
    private val thread = HandlerThread("browser").apply { start() }
    private val handler = Handler(thread.looper)
    private lateinit var browser: MediaBrowser
    private lateinit var controller: MediaController

    @Before fun connect() {
        // the server to test against: -Pandroid.testInstrumentationRunnerArguments.server=...
        // (default: a test server on this PC's port 8766, via "adb reverse tcp:8766 tcp:8766")
        Server.init(ctx)
        Hub.report = false   // (no Now Playing or plays in Plex from the tests)
        Server.base = InstrumentationRegistry.getArguments().getString("server") ?: "http://127.0.0.1:8766"
        val done = CompletableFuture<Unit>()
        handler.post {
            browser = MediaBrowser(ctx, ComponentName(ctx, PlaybackService::class.java), object : MediaBrowser.ConnectionCallback() {
                override fun onConnected() { done.complete(Unit) }
                override fun onConnectionFailed() { done.completeExceptionally(AssertionError("connection failed")) }
            }, null)
            browser.connect()
        }
        done.get(20, TimeUnit.SECONDS)
        controller = MediaController(ctx, browser.sessionToken)
    }

    @After fun disconnect() {
        handler.post { browser.disconnect() }
        thread.quitSafely()
    }

    private fun children(id: String): List<MediaBrowser.MediaItem> {
        val f = CompletableFuture<List<MediaBrowser.MediaItem>>()
        handler.post {
            browser.subscribe(id, object : MediaBrowser.SubscriptionCallback() {
                override fun onChildrenLoaded(parentId: String, children: List<MediaBrowser.MediaItem>) { f.complete(children) }
                override fun onError(parentId: String) { f.completeExceptionally(AssertionError("error loading $parentId")) }
            })
        }
        return f.get(60, TimeUnit.SECONDS).also { handler.post { browser.unsubscribe(id) } }
    }

    private fun waitFor(what: String, ok: () -> Boolean) {
        val until = System.currentTimeMillis() + 30_000
        while (!ok()) {
            if (System.currentTimeMillis() > until) throw AssertionError("timed out: $what")
            Thread.sleep(250)
        }
    }

    private fun nowTitle() = controller.metadata?.getString(MediaMetadata.METADATA_KEY_TITLE)
    private fun log(s: String) = android.util.Log.i("AutoBrowseTest", s)

    private fun playlist(title: String): MediaBrowser.MediaItem {
        val lists = children(children(browser.root).single().mediaId!!)
        log("playlists: ${lists.size}")
        return lists.firstOrNull { it.description.title == title } ?: throw AssertionError("no playlist \"$title\"")
    }

    @Test fun browseAndPlay() {
        val root = children(browser.root)
        assertEquals(listOf("Playlists"), root.map { it.description.title.toString() })
        assertTrue(root.single().isBrowsable)

        val tracks = children(playlist("Age of Empires").mediaId!!)
        log("Age of Empires: ${tracks.size} items, first ${tracks.first().description.title}")
        assertEquals("Shuffle", tracks.first().description.title)
        assertEquals(38, tracks.size)  // Shuffle + 37 tracks
        assertTrue(tracks.drop(1).all { it.isPlayable && !it.isBrowsable })
        assertNotNull(tracks[1].description.iconUri)

        // the third track: plays the playlist from there
        val pick = tracks[3]
        handler.post { controller.transportControls.playFromMediaId(pick.mediaId, Bundle()) }
        waitFor("playing ${pick.description.title}") {
            controller.playbackState?.state == PlaybackState.STATE_PLAYING && nowTitle() == pick.description.title.toString()
        }
        log("playing ${nowTitle()}")
        handler.post { controller.transportControls.skipToNext() }
        waitFor("next track") { nowTitle() == tracks[4].description.title.toString() }
        log("next: ${nowTitle()}")
        handler.post { controller.transportControls.pause() }
        waitFor("paused") { controller.playbackState?.state == PlaybackState.STATE_PAUSED }
    }

    // Now Playing's artist and album lines link to the Playlists list, which the car can look up
    @Test fun nowPlayingLinksToPlaylists() {
        val tracks = children(playlist("Age of Empires").mediaId!!)
        val pick = tracks[2]
        handler.post { controller.transportControls.playFromMediaId(pick.mediaId, Bundle()) }
        waitFor("playing ${pick.description.title}") { nowTitle() == pick.description.title.toString() }
        val m = controller.metadata!!
        log("now playing: ${m.keySet().sorted()}")
        assertEquals(Track.PLAYLISTS, m.getString(Track.SUBTITLE_LINK))
        assertEquals(Track.PLAYLISTS, m.getString(Track.DESCRIPTION_LINK))
        assertEquals(m.getString(MediaMetadata.METADATA_KEY_ARTIST), m.getString(MediaMetadata.METADATA_KEY_DISPLAY_SUBTITLE))
        assertEquals(m.getString(MediaMetadata.METADATA_KEY_ALBUM), m.getString(MediaMetadata.METADATA_KEY_DISPLAY_DESCRIPTION))

        // the linked item: a browsable folder, the same one the root lists
        val item = CompletableFuture<MediaBrowser.MediaItem>()
        handler.post {
            browser.getItem(Track.PLAYLISTS, object : MediaBrowser.ItemCallback() {
                override fun onItemLoaded(i: MediaBrowser.MediaItem?) { if (i != null) item.complete(i) else item.completeExceptionally(AssertionError("no item")) }
                override fun onError(id: String) { item.completeExceptionally(AssertionError("error loading item $id")) }
            })
        }
        val got = item.get(20, TimeUnit.SECONDS)
        assertTrue(got.isBrowsable)
        assertEquals("Playlists", got.description.title.toString())
        assertEquals(children(browser.root).single().mediaId, got.mediaId)
        assertTrue(children(got.mediaId!!).isNotEmpty())
        handler.post { controller.transportControls.pause() }
        waitFor("paused") { controller.playbackState?.state == PlaybackState.STATE_PAUSED }
    }

    // playlists in the screens' order (A–Z, smart ones last), each with its poster from Plex
    @Test fun playlistPosters() {
        val lists = children(children(browser.root).single().mediaId!!).filter { !it.mediaId!!.startsWith("fav:") }
        val titles = lists.map { it.description.title.toString() }
        log("order: ${titles.take(4)} ... ${titles.takeLast(5)}")
        assertEquals("Against the Current", titles.first())
        assertTrue(titles.takeLast(5).contains("❤️ Tracks"))

        val icons = lists.map { it.description.iconUri }
        log("posters: ${icons.count { it != null }} of ${lists.size}, e.g. ${icons.first()}")
        assertTrue(icons.all { it != null && it.toString().startsWith("content://io.github.stormamp.art/playlist/") })
        // the car opens these: they must give a picture
        for (i in listOf(0, lists.size - 1)) {
            val bytes = ctx.contentResolver.openInputStream(icons[i]!!)!!.use { it.readBytes() }
            log("${titles[i]}: ${bytes.size} bytes")
            val jpeg = bytes[0] == 0xFF.toByte() && bytes[1] == 0xD8.toByte()
            val png = bytes[0] == 0x89.toByte() && bytes[1] == 'P'.code.toByte()
            assertTrue(bytes.size > 500 && (jpeg || png))
            assertEquals(if (png) "image/png" else "image/jpeg", ctx.contentResolver.getType(icons[i]!!))
            assertNotNull(android.graphics.BitmapFactory.decodeByteArray(bytes, 0, bytes.size))  // a picture Android can show
        }

        val shuffle = children(lists.first().mediaId!!).first()
        assertEquals("Shuffle", shuffle.description.title)
        // the same playlist's poster (Plex moves the version on when a playlist is opened)
        val samePlaylist = { u: android.net.Uri? -> u?.pathSegments?.take(2) }
        assertEquals(samePlaylist(icons.first()), samePlaylist(shuffle.description.iconUri))

        // only the latest copy of a poster is kept
        ctx.contentResolver.openInputStream(shuffle.description.iconUri!!)!!.use { it.readBytes() }
        val id = icons.first()!!.pathSegments[1]
        val kept = java.io.File(ctx.cacheDir, "art").list()!!.filter { it.startsWith("pl_${id}_") && it.endsWith("_240.jpg") }
        log("kept for $id: $kept")
        assertEquals(1, kept.size)
    }

    // the car's buttons: previous/next kept in their places, repeat and shuffle as extra
    // buttons (the car's "more"), showing their state
    @Test fun buttonsRepeatAndShuffle() {
        val tracks = children(playlist("Age of Empires").mediaId!!).drop(1)
        handler.post { controller.transportControls.playFromMediaId(tracks[4].mediaId, Bundle()) }
        waitFor("playing") { controller.playbackState?.state == PlaybackState.STATE_PLAYING && nowTitle() == tracks[4].description.title.toString() }

        val actions = controller.playbackState!!.actions
        log("actions: ${java.lang.Long.toBinaryString(actions)}, buttons ${controller.playbackState!!.customActions.map { it.name }}")
        assertTrue(actions and PlaybackState.ACTION_SKIP_TO_PREVIOUS != 0L && actions and PlaybackState.ACTION_SKIP_TO_NEXT != 0L)
        // Media3 reserves both places while Android Auto is connected; without it, on Pixel-like
        // phones it frees "next" for the phone's own controls (so only "previous" is checked)
        val extras = controller.extras ?: Bundle()
        log("session extras: ${extras.keySet().associateWith { extras.get(it) }}")
        assertTrue(extras.getBoolean("android.media.playback.ALWAYS_RESERVE_SPACE_FOR.ACTION_SKIP_TO_PREVIOUS"))

        fun custom() = controller.playbackState!!.customActions.associate { it.name.toString() to it.action }
        fun press(prefix: String) {
            val (_, action) = custom().entries.first { it.key.startsWith(prefix) }.toPair()
            handler.post { controller.transportControls.sendCustomAction(action, null) }
        }
        log("buttons: ${custom().keys}")
        assertEquals(setOf("Play favourite, shuffled", "Repeat: off", "Shuffle: off"), custom().keys)

        // repeat cycles off -> all -> this track -> off, as on the web
        press("Repeat"); waitFor("repeat all") { "Repeat: all" in custom() }
        press("Repeat"); waitFor("repeat one") { "Repeat: this track" in custom() }
        press("Repeat"); waitFor("repeat off") { "Repeat: off" in custom() }

        // shuffle: the same track carries on, first in a reordered queue; off: back in order
        val playing = nowTitle()
        val before = controller.queue!!.map { it.description.title.toString() }
        press("Shuffle"); waitFor("shuffle on") { "Shuffle: on" in custom() }
        val mixed = controller.queue!!.map { it.description.title.toString() }
        log("shuffled: ${mixed.take(5)}")
        assertEquals(playing, nowTitle())
        assertEquals(playing, mixed.first())
        assertEquals(before.sorted(), mixed.sorted())
        assertTrue(mixed != before)
        assertEquals(PlaybackState.STATE_PLAYING, controller.playbackState?.state)

        press("Shuffle"); waitFor("shuffle off") { "Shuffle: off" in custom() }
        assertEquals(before, controller.queue!!.map { it.description.title.toString() })
        assertEquals(playing, nowTitle())
        assertEquals(4L, controller.playbackState!!.activeQueueItemId.let { id -> controller.queue!!.indexOfFirst { it.queueId == id }.toLong() })

        handler.post { controller.transportControls.pause() }
        waitFor("paused") { controller.playbackState?.state == PlaybackState.STATE_PAUSED }
    }

    // the favourite: first in Playlists, and the ★ button; each plays it shuffled from a
    // random track, with repeat all
    @Test fun favourite() {
        val lists = children(children(browser.root).single().mediaId!!)
        val fav = lists.first()
        log("first: ${fav.description.title} (${fav.description.subtitle}) ${fav.mediaId}")
        assertTrue(fav.description.title.toString().startsWith("★ "))
        assertTrue(fav.isPlayable && !fav.isBrowsable)
        val favTitle = fav.description.title.toString().removePrefix("★ ")
        assertEquals(1, lists.count { it.description.title == favTitle })   // still in its place too

        // its tracks, as the server has them (a big one is shown in parts, so not from the list)
        val favId = fav.mediaId!!.removePrefix("fav:")
        val items = Server.getObject("/api/playlists/${Server.enc(favId)}").getJSONArray("items")
        val aoe = (0 until items.length()).map { items.getJSONObject(it).optString("title") }
        log("favourite: $favTitle, ${aoe.size} tracks")
        fun custom() = controller.playbackState!!.customActions.associate { it.name.toString() to it.action }
        fun favouriteOn(what: String) {
            waitFor(what) {
                controller.playbackState?.state == PlaybackState.STATE_PLAYING && controller.queue?.size == aoe.size &&
                    "Repeat: all" in custom() && "Shuffle: on" in custom()
            }
            val q = controller.queue!!.map { it.description.title.toString() }
            log("$what: starts with ${q.take(3)}")
            assertEquals(aoe.sorted(), q.sorted())
            assertEquals(favTitle, Hub.from)
            assertEquals(q.first(), nowTitle())
        }

        // from the list (repeat and shuffle off beforehand)
        val other = children(playlist("Against the Current").mediaId!!)[2]   // (a track: no parts)
        handler.post { controller.transportControls.playFromMediaId(other.mediaId, Bundle()) }
        waitFor("playing another") { controller.playbackState?.state == PlaybackState.STATE_PLAYING && nowTitle() == other.description.title.toString() }
        assertTrue("Repeat: off" in custom())
        handler.post { controller.transportControls.playFromMediaId(fav.mediaId, Bundle()) }
        favouriteOn("from the list")

        // the ★ button, from another playlist again: a new random start (tried a few times)
        val starts = mutableSetOf<String>()
        repeat(4) {
            handler.post { controller.transportControls.playFromMediaId(other.mediaId, Bundle()) }
            waitFor("playing another") { nowTitle() == other.description.title.toString() && controller.queue?.size != aoe.size }
            handler.post { controller.transportControls.sendCustomAction(custom().getValue("Play favourite, shuffled"), null) }
            favouriteOn("the button")
            starts += nowTitle()!!
        }
        log("starts: $starts")
        assertTrue(starts.size > 1)

        // pressed again while it's playing: it carries on (the same song), and the car says so
        // (the message comes as a passing playback state, which the car shows as a pop-up)
        val now = nowTitle()
        val said = java.util.concurrent.LinkedBlockingQueue<Pair<Int, String>>()
        val cb = object : android.media.session.MediaController.Callback() {
            override fun onPlaybackStateChanged(state: PlaybackState?) {
                state?.errorMessage?.let { said.add(state.state to it.toString()) }
            }
        }
        handler.post { controller.registerCallback(cb, handler) }
        handler.post { controller.transportControls.sendCustomAction(custom().getValue("Play favourite, shuffled"), null) }
        val (st, msg) = said.poll(30, TimeUnit.SECONDS) ?: throw AssertionError("timed out: the car told")
        handler.post { controller.unregisterCallback(cb) }
        log("said: $msg (state $st)")
        assertEquals("★ $favTitle is already playing, shuffled and repeating", msg)
        assertEquals(PlaybackState.STATE_PLAYING, st)          // (not an error that stops it)
        assertEquals(now, nowTitle())
        Thread.sleep(1500)
        assertEquals(PlaybackState.STATE_PLAYING, controller.playbackState?.state)
        assertEquals(now, nowTitle())

        handler.post { controller.transportControls.sendCustomAction(custom().getValue("Repeat: all"), null) }   // (back to off,
        waitFor("repeat one") { "Repeat: this track" in custom() }
        handler.post { controller.transportControls.sendCustomAction(custom().getValue("Repeat: this track"), null) }  // as the
        waitFor("repeat off") { "Repeat: off" in custom() }                                                           // others expect)
        handler.post { controller.transportControls.sendCustomAction(custom().getValue("Shuffle: on"), null) }
        waitFor("shuffle off") { "Shuffle: off" in custom() }
        handler.post { controller.transportControls.pause() }
        waitFor("paused") { controller.playbackState?.state == PlaybackState.STATE_PAUSED }
    }

    // shown as parts of 250 (PlaybackService.PART), every track reachable
    /** Someone else chose themselves in "Who's listening?" (app.js whoSwitch): the lists kept
     *  for the last person go, and browsers keeping up with Playlists are told to ask again.
     *  (With Media3's browser, as Android Auto's subscriptions are kept: Android's own
     *  MediaBrowser, used above, doesn't tell the player it's subscribed.) */
    @Test fun userChanged() {
        val changed = java.util.concurrent.LinkedBlockingQueue<String>()
        val token = androidx.media3.session.SessionToken(ctx, ComponentName(ctx, PlaybackService::class.java))
        val built = CompletableFuture<androidx.media3.session.MediaBrowser>()
        handler.post {
            val f = androidx.media3.session.MediaBrowser.Builder(ctx, token).setApplicationLooper(thread.looper)
                .setListener(object : androidx.media3.session.MediaBrowser.Listener {
                    override fun onChildrenChanged(browser: androidx.media3.session.MediaBrowser, parentId: String, itemCount: Int,
                                                   params: androidx.media3.session.MediaLibraryService.LibraryParams?) { changed.add(parentId) }
                }).buildAsync()
            f.addListener({ runCatching { built.complete(f.get()) }.onFailure { built.completeExceptionally(it) } }, handler::post)
        }
        val b3 = built.get(20, TimeUnit.SECONDS)
        val subscribed = CompletableFuture<Int>()
        handler.post {
            val f = b3.subscribe("playlists", null)
            f.addListener({ subscribed.complete(f.get().resultCode) }, handler::post)
        }
        assertEquals("subscribed", 0, subscribed.get(60, TimeUnit.SECONDS))
        val old = java.io.File(java.io.File(ctx.filesDir, "browse"), "zz_last_person.json").apply { parentFile?.mkdirs(); writeText("[]") }
        Hub.userChanged()
        assertEquals("told Playlists changed", "playlists", changed.poll(30, TimeUnit.SECONDS))
        assertTrue("last person's kept lists gone", !old.exists())
        handler.post { b3.release() }
    }

    @Test fun bigPlaylist() {
        val top = children(playlist("Can't Stump The Trump").mediaId!!)
        log("big playlist: ${top.map { it.description.title }}")
        assertEquals("Shuffle", top.first().description.title)
        val parts = top.drop(1)
        assertTrue(parts.size >= 9 && parts.all { it.isBrowsable })
        assertEquals("Tracks 251–500", parts[1].description.title)

        val inPart = parts.map { children(it.mediaId!!) }
        log("part sizes: ${inPart.map { it.size }}")
        assertTrue(inPart.dropLast(1).all { it.size == 250 } && inPart.last().size in 1..250)
        val total = inPart.sumOf { it.size }
        assertTrue(total > 2000)

        // a track from part 2 plays the whole playlist from there
        val pick = inPart[1][2]
        handler.post { controller.transportControls.playFromMediaId(pick.mediaId, Bundle()) }
        waitFor("playing ${pick.description.title}") {
            controller.playbackState?.state == PlaybackState.STATE_PLAYING && nowTitle() == pick.description.title.toString()
        }
        log("playing ${nowTitle()} (track 253 of $total)")
        handler.post { controller.transportControls.skipToNext() }
        waitFor("next track") { nowTitle() == inPart[1][3].description.title.toString() }
        handler.post { controller.transportControls.pause() }
        waitFor("paused") { controller.playbackState?.state == PlaybackState.STATE_PAUSED }
    }

    @Test fun searchAndShuffle() {
        handler.post { controller.transportControls.playFromSearch("Shamburger", Bundle()) }
        waitFor("playing a search") {
            controller.playbackState?.state == PlaybackState.STATE_PLAYING && nowTitle()?.contains("Shamburger") == true
        }
        log("search plays: ${nowTitle()}")

        val shuffle = children(playlist("Age of Empires").mediaId!!).first()
        handler.post { controller.transportControls.playFromMediaId(shuffle.mediaId, Bundle()) }
        waitFor("shuffle playing") {
            controller.playbackState?.state == PlaybackState.STATE_PLAYING && controller.queue?.size == 37
        }
        log("shuffle plays: ${nowTitle()}, queue ${controller.queue?.size}")
        handler.post { controller.transportControls.pause() }
        waitFor("paused") { controller.playbackState?.state == PlaybackState.STATE_PAUSED }
    }
}
