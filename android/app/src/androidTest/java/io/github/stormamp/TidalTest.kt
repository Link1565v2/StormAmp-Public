package io.github.stormamp

import android.content.ComponentName
import android.media.MediaMetadata
import android.media.browse.MediaBrowser
import android.media.session.MediaController
import android.media.session.PlaybackState
import android.os.Handler
import android.os.HandlerThread
import androidx.test.ext.junit.runners.AndroidJUnit4
import androidx.test.platform.app.InstrumentationRegistry
import org.json.JSONArray
import org.json.JSONObject
import org.junit.After
import org.junit.Assert.assertTrue
import org.junit.Before
import org.junit.Test
import org.junit.runner.RunWith
import java.util.concurrent.CompletableFuture
import java.util.concurrent.TimeUnit

/**
 * A Tidal song (Track.tidal) playing whole through Tidarr's player via the server, and
 * seeking in it. Against a test server with a stand-in Tidarr (its "Tidal" song 8800001 is
 * one of the library's FLACs), as AutoBrowseTest.
 */
@RunWith(AndroidJUnit4::class)
class TidalTest {
    private val ctx = InstrumentationRegistry.getInstrumentation().targetContext
    private val thread = HandlerThread("browser").apply { start() }
    private val handler = Handler(thread.looper)
    private lateinit var browser: MediaBrowser
    private lateinit var controller: MediaController

    @Before fun connect() {
        Server.init(ctx)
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

    @After fun cleanUp() {
        handler.post { controller.transportControls.stop() }
        handler.post { browser.disconnect() }
        thread.quitSafely()
    }

    private fun waitFor(what: String, secs: Int = 60, ok: () -> Boolean) {
        val until = System.currentTimeMillis() + secs * 1000L
        while (!ok()) {
            if (System.currentTimeMillis() > until) throw AssertionError("timed out: $what")
            Thread.sleep(250)
        }
    }
    private fun log(s: String) = android.util.Log.i("TidalTest", s)
    private fun pos() = controller.playbackState?.let { s ->
        s.position + if (s.state == PlaybackState.STATE_PLAYING) ((android.os.SystemClock.elapsedRealtime() - s.lastPositionUpdateTime) * s.playbackSpeed).toLong() else 0
    } ?: 0
    private fun playing() = controller.playbackState?.state == PlaybackState.STATE_PLAYING
    private fun duration() = controller.metadata?.getLong(MediaMetadata.METADATA_KEY_DURATION) ?: 0

    @Test fun tidalSongPlaysAndSeeks() {
        // reporting on: a Tidal song must still not be reported to Plex (the server log shows any)
        Hub.settings("""{"stream":"original","streamMobile":true,"report":true}""")
        val t = JSONObject().put("ratingKey", "tidal-8800001").put("tidal", "8800001").put("title", "ZZ Brand New Song")
            .put("artist", "ZZ Newcomer").put("album", "ZZ Fresh Album").put("duration", 90_000)
        assertTrue(Track(t).streamUrl().endsWith("/api/tidarr/play/8800001"))
        Hub.setQueue(JSONObject().put("tracks", JSONArray().put(t)).put("index", 0).put("play", true).toString())
        waitFor("Tidal song playing") { playing() && controller.metadata?.getString(MediaMetadata.METADATA_KEY_TITLE) == "ZZ Brand New Song" }
        log("playing, duration ${duration()} ms")
        val shown = controller.metadata?.getString(MediaMetadata.METADATA_KEY_ARTIST)
        assertTrue("says it's Tidal's ($shown)", shown == "ZZ Newcomer · Tidal")
        handler.post { controller.transportControls.seekTo(60_000) }
        waitFor("at 60 s") { playing() && pos() in 60_000..70_000 }
        Thread.sleep(2500)
        val p = pos()
        log("after seeking, at $p ms")
        assertTrue("carried on from 60 s ($p)", playing() && p in 61_500..70_000)
    }

    @Test fun songThatWontStreamIsReportedAndSkipped() {
        // 8800002: the stand-in Tidarr answers as when it isn't signed in to Tidal
        Hub.settings("""{"stream":"original","streamMobile":true,"report":true}""")
        val failed = CompletableFuture<Pair<Int, String>>()
        Hub.onFailed = { i, code -> failed.complete(i to code) }
        try {
            fun song(id: String, title: String) = JSONObject().put("ratingKey", "tidal-$id").put("tidal", id).put("title", title)
                .put("artist", "ZZ Newcomer").put("album", "ZZ Fresh Album").put("duration", 90_000)
            val q = JSONArray().put(song("8800002", "ZZ Second Song")).put(song("8800001", "ZZ Brand New Song"))
            Hub.setQueue(JSONObject().put("tracks", q).put("index", 0).put("play", true).toString())
            val (i, code) = failed.get(30, TimeUnit.SECONDS)
            log("failed: item $i, $code")
            assertTrue("the first song reported ($i)", i == 0)
            waitFor("moved on to the next song") { playing() && controller.metadata?.getString(MediaMetadata.METADATA_KEY_TITLE) == "ZZ Brand New Song" }
        } finally {
            Hub.onFailed = null
        }
    }

    private fun song(id: String, title: String) = JSONObject().put("ratingKey", "tidal-$id").put("tidal", id).put("title", title)
        .put("artist", "ZZ Newcomer").put("album", "ZZ Fresh Album").put("duration", 90_000)

    @Test fun songThatWontStreamFallsBackToTheLibrarysCopy() {
        Hub.settings("""{"stream":"original","streamMobile":true,"report":false}""")
        val lists = Server.getArray("/api/playlists")
        val pl = (0 until lists.length()).map { lists.getJSONObject(it) }.first { it.optString("title") == "Age of Empires" }
        val lib = Server.getObject("/api/playlists/${pl.optString("id")}").getJSONArray("items").getJSONObject(0)
        val failed = CompletableFuture<Pair<Int, String>>()
        Hub.onFailed = { i, how -> failed.complete(i to how) }
        try {
            val q = JSONArray().put(song("8800002", "ZZ Second Song").put("fallback", lib)).put(song("8800001", "ZZ Brand New Song"))
            Hub.setQueue(JSONObject().put("tracks", q).put("index", 0).put("play", true).toString())
            val (i, how) = failed.get(30, TimeUnit.SECONDS)
            log("failed: item $i, $how")
            assertTrue("the first song fell back ($i, $how)", i == 0 && how == "fallback")
            waitFor("the library's copy playing") { playing() && controller.metadata?.getString(MediaMetadata.METADATA_KEY_TITLE) == lib.optString("title") }
            val q2 = controller.queue
            assertTrue("still two in the queue (${q2?.size})", q2?.size == 2)
        } finally {
            Hub.onFailed = null
        }
    }

    @Test fun tidalFailingOverAndOverStops() {
        Hub.settings("""{"stream":"original","streamMobile":true,"report":false}""")
        val hows = java.util.Collections.synchronizedList(mutableListOf<String>())
        Hub.onFailed = { _, how -> hows.add(how) }
        try {
            val q = JSONArray().put(song("8800002", "ZZ Fail 1")).put(song("8800002", "ZZ Fail 2"))
                .put(song("8800002", "ZZ Fail 3")).put(song("8800001", "ZZ Brand New Song"))
            Hub.setQueue(JSONObject().put("tracks", q).put("index", 0).put("play", true).toString())
            waitFor("three failures", 60) { hows.size >= 3 }
            Thread.sleep(4000)
            log("failures: $hows")
            assertTrue("skip, skip, stop ($hows)", hows == listOf("skip", "skip", "stop"))
            assertTrue("not playing the fourth", !playing())
        } finally {
            Hub.onFailed = null
        }
    }
}
