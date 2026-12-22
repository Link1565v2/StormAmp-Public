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
 * StormAmp unreachable for a while (the server restarting): the song isn't skipped, it's
 * tried again until it plays, and the car is told "Can't reach StormAmp" meanwhile. Against
 * the test server (8766) behind a stand-in for Cloudflare on 8769 (`outage.py`), which
 * answers 502 with its own page for its first 15 seconds, then passes requests on.
 */
@RunWith(AndroidJUnit4::class)
class RetryTest {
    private val ctx = InstrumentationRegistry.getInstrumentation().targetContext
    private val thread = HandlerThread("browser").apply { start() }
    private val handler = Handler(thread.looper)
    private lateinit var browser: MediaBrowser
    private lateinit var controller: MediaController
    private val direct = InstrumentationRegistry.getArguments().getString("server") ?: "http://127.0.0.1:8766"

    @Before fun connect() {
        Server.init(ctx)
        Server.base = direct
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
        Server.base = direct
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
    private fun log(s: String) = android.util.Log.i("RetryTest", s)
    private fun title() = controller.metadata?.getString(MediaMetadata.METADATA_KEY_TITLE)

    @Test fun songIsTriedAgainUntilStormAmpAnswers() {
        Hub.settings("""{"stream":"original","streamMobile":true,"report":false}""")
        val lists = Server.getArray("/api/playlists")
        val pl = (0 until lists.length()).map { lists.getJSONObject(it) }.first { it.optString("title") == "Age of Empires" }
        val items = Server.getObject("/api/playlists/${pl.optString("id")}").getJSONArray("items")
        val first = items.getJSONObject(0).also { it.remove("itemId") }
        val second = items.getJSONObject(1).also { it.remove("itemId") }
        val hows = java.util.Collections.synchronizedList(mutableListOf<String>())
        Hub.onFailed = { _, how -> hows.add(how) }
        try {
            Server.base = "http://127.0.0.1:8769"        // through the stand-in Cloudflare, "down" for now
            val start = System.currentTimeMillis()
            Hub.setQueue(JSONObject().put("tracks", JSONArray().put(first).put(second)).put("index", 0).put("play", true).toString())
            waitFor("told it's waiting", 30) { hows.isNotEmpty() }
            log("failures so far: $hows")
            assertTrue("waits rather than skips ($hows)", hows[0] == "wait")
            waitFor("the car told", 10) { controller.playbackState?.state == PlaybackState.STATE_ERROR }
            val shown = controller.playbackState?.errorMessage?.toString()
            log("the car shows: $shown")
            assertTrue("the car says it can't reach StormAmp ($shown)", shown?.contains("Can't reach StormAmp") == true)
            waitFor("playing once StormAmp answers", 90) { controller.playbackState?.state == PlaybackState.STATE_PLAYING }
            log("playing after ${(System.currentTimeMillis() - start) / 1000} s: ${title()}; failures $hows")
            assertTrue("the same song, not the next (${title()})", title() == first.optString("title"))
            assertTrue("only told once ($hows)", hows == listOf("wait"))
        } finally {
            Hub.onFailed = null
        }
    }
}
