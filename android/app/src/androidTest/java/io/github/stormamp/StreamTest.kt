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
 * Streaming Plex's MP3 conversion (Settings > Streaming) and seeking in it, and seeking in a
 * track downloaded as MP3. Against a test server, as AutoBrowseTest.
 */
@RunWith(AndroidJUnit4::class)
class StreamTest {
    private val ctx = InstrumentationRegistry.getInstrumentation().targetContext
    private val thread = HandlerThread("browser").apply { start() }
    private val handler = Handler(thread.looper)
    private lateinit var browser: MediaBrowser
    private lateinit var controller: MediaController
    private val saved = mutableListOf<String>()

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
        saved.forEach { Downloads.delete(it) }
        Hub.settings("""{"stream":"original","streamMobile":true,"report":true}""")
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
    private fun log(s: String) = android.util.Log.i("StreamTest", s)
    private fun pos() = controller.playbackState?.let { s ->
        s.position + if (s.state == PlaybackState.STATE_PLAYING) ((android.os.SystemClock.elapsedRealtime() - s.lastPositionUpdateTime) * s.playbackSpeed).toLong() else 0
    } ?: 0
    private fun playing() = controller.playbackState?.state == PlaybackState.STATE_PLAYING
    private fun duration() = controller.metadata?.getLong(MediaMetadata.METADATA_KEY_DURATION) ?: 0

    private fun tracks(): List<JSONObject> {
        val lists = Server.getArray("/api/playlists")
        val pl = (0 until lists.length()).map { lists.getJSONObject(it) }.first { it.optString("title") == "Age of Empires" }
        val items = Server.getObject("/api/playlists/${pl.optString("id")}").getJSONArray("items")
        return (0 until items.length()).map { items.getJSONObject(it).also { j -> j.remove("itemId") } }
    }

    /** Play the track, then jump to 60 s: it has to carry on playing from there. */
    private fun playAndSeek(t: JSONObject, what: String) {
        Hub.setQueue(JSONObject().put("tracks", JSONArray().put(t)).put("index", 0).put("play", true).toString())
        waitFor("$what playing") { playing() && controller.metadata?.getString(MediaMetadata.METADATA_KEY_TITLE) == t.optString("title") }
        val dur = duration()
        log("$what: playing, duration $dur ms (track ${t.optLong("duration")})")
        assertTrue("$what: length known ($dur)", dur > t.optLong("duration") - 3000)
        handler.post { controller.transportControls.seekTo(60_000) }
        waitFor("$what at 60 s") { playing() && pos() in 60_000..70_000 }
        Thread.sleep(2500)
        val p = pos()
        log("$what: after seeking, at $p ms")
        assertTrue("$what: carried on from 60 s ($p)", playing() && p in 61_500..70_000)
    }

    @Test fun convertedStreamSeeks() {
        val t = tracks()
        Hub.settings("""{"stream":"mp3","streamMobile":false,"report":false}""")
        playAndSeek(t[4], "converted stream")
        Hub.settings("""{"stream":"original","streamMobile":true,"report":false}""")
        playAndSeek(t[5], "original")
    }

    @Test fun lowerBitrateSeeks() {
        val t = tracks()
        Hub.settings("""{"stream":"128","streamMobile":false,"report":false}""")
        playAndSeek(t[3], "converted stream at 128")
        Hub.settings("""{"stream":"original","streamMobile":true,"report":false}""")
        val d = t[2]
        val rk = d.optString("ratingKey")
        saved.add(rk)
        Downloads.save(rk, "128")
        var s = "running"
        waitFor("download at 128", 120) { s = Downloads.status(rk); s != "running" }
        assertTrue(s, s.startsWith("done:"))
        val kbps = s.removePrefix("done:").toLong() * 8 / d.optLong("duration")
        log("download at 128: about $kbps kbps")
        assertTrue("download at 128 is smaller than 320's ($kbps kbps)", kbps in 60..200)
        playAndSeek(d, "downloaded MP3 at 128")
    }

    @Test fun downloadedMp3Seeks() {
        Hub.settings("""{"report":false}""")
        val t = tracks()[6]
        val rk = t.optString("ratingKey")
        saved.add(rk)
        Downloads.save(rk, "mp3")
        var s = "running"
        waitFor("download", 120) { s = Downloads.status(rk); s != "running" }
        assertTrue(s, s.startsWith("done:"))
        playAndSeek(t, "downloaded MP3")
    }
}
