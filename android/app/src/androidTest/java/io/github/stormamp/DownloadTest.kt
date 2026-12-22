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
import org.json.JSONArray
import org.json.JSONObject
import org.junit.After
import org.junit.Assert.assertEquals
import org.junit.Assert.assertNotNull
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Before
import org.junit.Test
import org.junit.runner.RunWith
import java.util.concurrent.CompletableFuture
import java.util.concurrent.TimeUnit

/**
 * Downloads: tracks fetched into the app's storage as the web screens ask (Downloads), the
 * car's Downloaded folder, the playlists kept for when there's no connection, and playing
 * from the files with the server out of reach.
 * Against a test server, as AutoBrowseTest.
 */
@RunWith(AndroidJUnit4::class)
class DownloadTest {
    private val ctx = InstrumentationRegistry.getInstrumentation().targetContext
    private val thread = HandlerThread("browser").apply { start() }
    private val handler = Handler(thread.looper)
    private lateinit var browser: MediaBrowser
    private lateinit var controller: MediaController
    private lateinit var server: String
    private val saved = mutableListOf<String>()

    @Before fun connect() {
        Server.init(ctx)
        server = InstrumentationRegistry.getArguments().getString("server") ?: "http://127.0.0.1:8766"
        Server.base = server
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

    @After fun cleanUp() {
        handler.post { controller.transportControls.stop() }
        saved.forEach { Downloads.delete(it) }
        Downloads.setLists("[]")
        waitFor("lists cleared") { Downloads.lists().isEmpty() }
        Server.base = server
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

    private fun waitFor(what: String, secs: Int = 30, ok: () -> Boolean) {
        val until = System.currentTimeMillis() + secs * 1000L
        while (!ok()) {
            if (System.currentTimeMillis() > until) throw AssertionError("timed out: $what")
            Thread.sleep(250)
        }
    }

    private fun nowTitle() = controller.metadata?.getString(MediaMetadata.METADATA_KEY_TITLE)
    private fun log(s: String) = android.util.Log.i("DownloadTest", s)

    /** As offline.js does: start, then ask until it's finished. */
    private fun save(rk: String, quality: String): String {
        Downloads.save(rk, quality)
        var s = "running"
        waitFor("download of $rk", 120) { s = Downloads.status(rk); s != "running" }
        return s
    }

    @Test fun downloadAndPlayOffline() {
        val lists = Server.getArray("/api/playlists")
        val pl = (0 until lists.length()).map { lists.getJSONObject(it) }.first { it.optString("title") == "Age of Empires" }
        val items = Server.getObject("/api/playlists/${pl.optString("id")}").getJSONArray("items")
        val tracks = (0 until 3).map { items.getJSONObject(it).also { j -> j.remove("itemId") } }

        // original files, and one as MP3
        for ((i, t) in tracks.withIndex()) {
            val rk = t.optString("ratingKey")
            saved.add(rk)
            val s = save(rk, if (i == 2) "mp3" else "original")
            log("$rk: $s")
            assertTrue("$rk: $s", s.startsWith("done:"))
            assertEquals(s.removePrefix("done:").toLong(), Downloads.file(rk)!!.length())
        }
        assertEquals("", Downloads.status(tracks[0].optString("ratingKey")))  // told once
        assertTrue(JSONArray(Downloads.saved()).length() >= 3)

        // stopping one part way, and a track that doesn't exist
        val big = items.getJSONObject(3).optString("ratingKey")
        Downloads.save(big, "original"); Downloads.cancel(big)
        var s = "running"
        waitFor("stopped") { s = Downloads.status(big); s != "running" }
        log("stopped: $s")
        if (s.startsWith("done:")) saved.add(big) else { assertTrue(s, s.startsWith("error:AbortError")); assertNull(Downloads.file(big)) }
        val bad = save("999999999", "original")
        assertTrue(bad, bad.startsWith("error:Error:"))
        assertNull(Downloads.file("999999999"))

        // the car lists it under Downloaded
        Downloads.setLists(JSONArray().put(JSONObject().put("id", "pl-" + pl.optString("id")).put("title", "Age of Empires")
            .put("kind", "playlist").put("tracks", JSONArray(tracks))).toString())
        waitFor("lists saved") { Downloads.lists().size == 1 }
        val root = children(browser.root)
        assertEquals(listOf("Playlists", "Downloaded"), root.map { it.description.title.toString() })
        val dls = children("downloads")
        assertEquals(listOf("Age of Empires"), dls.map { it.description.title.toString() })
        assertNotNull(dls.single().description.iconUri)

        // browsed once with a connection: kept
        val online = children("playlists")
        val aoe = online.first { it.description.title == "Age of Empires" }
        assertEquals(38, children(aoe.mediaId!!).size)
        children(online.first { it.description.title == "Against the Current" }.mediaId!!)  // nothing of it downloaded

        // with the server out of reach, the downloaded tracks still play
        Server.base = "http://127.0.0.1:9"
        val t0 = System.currentTimeMillis()
        val offline = children("playlists")
        log("offline Playlists in ${System.currentTimeMillis() - t0} ms")
        assertEquals(online.map { it.description.title.toString() }, offline.map { it.description.title.toString() })
        // (the first playlist itself: "★ favourite" comes before them when there is one)
        assertEquals("No connection: downloaded songs only", offline.first { !it.mediaId!!.startsWith("fav:") }.description.subtitle.toString())
        val kept = children(aoe.mediaId!!)
        log("offline Age of Empires: ${kept.map { it.description.title }}")
        assertEquals(listOf("Shuffle") + tracks.map { it.optString("title") }, kept.map { it.description.title.toString() })
        val notDownloaded = offline.first { it.description.title == "Against the Current" }
        assertTrue(children(notDownloaded.mediaId!!).isEmpty())
        val inside = children(dls.single().mediaId!!)
        assertEquals(listOf("Shuffle") + tracks.map { it.optString("title") }, inside.map { it.description.title.toString() })
        handler.post { controller.transportControls.playFromMediaId(inside[1].mediaId, Bundle()) }
        waitFor("playing ${inside[1].description.title}") {
            controller.playbackState?.state == PlaybackState.STATE_PLAYING && nowTitle() == inside[1].description.title.toString()
        }
        Thread.sleep(3000)
        val pos = controller.playbackState!!.position
        log("playing offline at ${pos} ms")
        assertTrue("position $pos", pos > 1500)
        handler.post { controller.transportControls.skipToNext() }
        waitFor("next") { nowTitle() == inside[2].description.title.toString() && controller.playbackState?.state == PlaybackState.STATE_PLAYING }
        handler.post { controller.transportControls.skipToNext() }  // the MP3 one
        waitFor("mp3") { nowTitle() == inside[3].description.title.toString() && controller.playbackState?.state == PlaybackState.STATE_PLAYING }
        log("all three played offline")
    }

    // The car's "Play favourite, shuffled" with the favourite downloaded and the server out of
    // reach, never browsed in the car (so no copy of the server's lists kept): it plays the
    // downloaded songs, knowing which playlist from what the screens told the app.
    @Test fun favouriteDownloadedOffline() {
        Hub.report = false   // (no Now Playing or plays in Plex from the tests)
        val lists = Server.getArray("/api/playlists")
        val pl = (0 until lists.length()).map { lists.getJSONObject(it) }.first { it.optString("title") == "Age of Empires" }
        val id = pl.optString("id")
        val items = Server.getObject("/api/playlists/$id").getJSONArray("items")
        val tracks = (0 until 3).map { items.getJSONObject(it).also { j -> j.remove("itemId") } }
        for (t in tracks) {
            val rk = t.optString("ratingKey")
            saved.add(rk)
            assertTrue(save(rk, "original").startsWith("done:"))
        }
        Downloads.setLists(JSONArray().put(JSONObject().put("id", "pl-$id").put("title", "Age of Empires")
            .put("kind", "playlist").put("tracks", JSONArray(tracks))).toString())
        waitFor("lists saved") { Downloads.lists().size == 1 }
        PlaybackService.keepFavourite(id)                 // (as app.js keepFav does)
        java.io.File(ctx.filesDir, "browse").listFiles()?.filter { it.name.endsWith(".json") }?.forEach { it.delete() }

        Server.base = "http://127.0.0.1:9"
        fun custom() = controller.playbackState?.customActions.orEmpty().associate { it.name.toString() to it.action }
        waitFor("the button") { "Play favourite, shuffled" in custom() }
        handler.post { controller.transportControls.sendCustomAction(custom().getValue("Play favourite, shuffled"), null) }
        val titles = tracks.map { it.optString("title") }
        waitFor("playing the downloaded favourite") {
            controller.playbackState?.state == PlaybackState.STATE_PLAYING && controller.queue?.size == 3 && nowTitle() in titles
        }
        log("offline favourite: ${controller.queue!!.map { it.description.title }}")
        assertEquals(titles.sorted(), controller.queue!!.map { it.description.title.toString() }.sorted())
        assertEquals("Age of Empires", Hub.from)
        Thread.sleep(2500)
        assertTrue("position ${controller.playbackState!!.position}", controller.playbackState!!.position > 1000)
        assertTrue("Repeat: all" in custom() && "Shuffle: on" in custom())

        // and with no favourite known at all (none told, nothing kept): the car says why
        PlaybackService.keepFavourite("")
        val said = java.util.concurrent.LinkedBlockingQueue<String>()
        val cb = object : MediaController.Callback() {
            override fun onPlaybackStateChanged(state: PlaybackState?) { state?.errorMessage?.let { said.add(it.toString()) } }
        }
        handler.post { controller.registerCallback(cb, handler) }
        handler.post { controller.transportControls.sendCustomAction(custom().getValue("Play favourite, shuffled"), null) }
        val msg = said.poll(30, TimeUnit.SECONDS)
        handler.post { controller.unregisterCallback(cb) }
        log("none: $msg")
        assertEquals("No favourite yet: choose one with ☆ Favourite at the top of a playlist", msg)
        // (back to as it was: repeat and shuffle off, for the other tests)
        handler.post { controller.transportControls.sendCustomAction(custom().getValue("Repeat: all"), null) }
        waitFor("repeat one") { "Repeat: this track" in custom() }
        handler.post { controller.transportControls.sendCustomAction(custom().getValue("Repeat: this track"), null) }
        waitFor("repeat off") { "Repeat: off" in custom() }
        handler.post { controller.transportControls.sendCustomAction(custom().getValue("Shuffle: on"), null) }
        waitFor("shuffle off") { "Shuffle: off" in custom() }
    }
}
