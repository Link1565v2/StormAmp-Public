package io.github.stormamp

import android.content.ComponentName
import android.os.Handler
import android.os.HandlerThread
import android.os.Looper
import androidx.media3.session.MediaBrowser
import androidx.media3.session.SessionToken
import androidx.test.ext.junit.runners.AndroidJUnit4
import androidx.test.platform.app.InstrumentationRegistry
import org.junit.After
import org.junit.Assert.assertEquals
import org.junit.Assert.assertTrue
import org.junit.Before
import org.junit.Test
import org.junit.runner.RunWith
import java.net.URL
import java.util.concurrent.CompletableFuture
import java.util.concurrent.TimeUnit

/** A watch's ▶ with nothing queued on the phone (WearLink → PlaybackService.wearPlayIdle): the favourite
 *  playlist, shuffled, or with no favourite, one of the For You mixes. Against a stand-in server on this
 *  PC's port 8772 (tests\watchsrv.py; adb reverse tcp:8772 tcp:8772), no Plex. */
@RunWith(AndroidJUnit4::class)
class WatchPlayIdleTest {
    private val ctx = InstrumentationRegistry.getInstrumentation().targetContext
    private val srv = InstrumentationRegistry.getArguments().getString("watchsrv") ?: "http://127.0.0.1:8772"
    private val main = Handler(Looper.getMainLooper())
    private lateinit var browser: MediaBrowser
    private var oldBase = ""

    @Before fun connect() {
        Server.init(ctx)
        Hub.report = false
        oldBase = Server.base
        Server.base = srv
        val f = MediaBrowser.Builder(ctx, SessionToken(ctx, ComponentName(ctx, PlaybackService::class.java)))
            .setApplicationLooper(Looper.getMainLooper()).buildAsync()
        browser = f.get(20, TimeUnit.SECONDS)
    }

    @After fun done() {
        onMain { Hub.player?.clearMediaItems(); browser.release() }
        Server.base = oldBase
    }

    private fun get(path: String) = (URL(srv + path).openConnection()).getInputStream().use { it.readBytes() }
    private fun <T> onMain(f: () -> T): T { val r = CompletableFuture<T>(); main.post { r.complete(f()) }; return r.get(10, TimeUnit.SECONDS) }
    private fun waitFor(what: String, ok: () -> Boolean) {
        val until = System.currentTimeMillis() + 30_000
        while (!onMain(ok)) { if (System.currentTimeMillis() > until) throw AssertionError("never: $what"); Thread.sleep(200) }
    }
    private fun watchSends(c: String) = onMain { WearLink.heard(ctx, "test-watch", "/stormamp/cmd", """{"c":"$c"}""".toByteArray()) }
    private fun keys() = onMain { val p = Hub.player!!; (0 until p.mediaItemCount).map { Track.of(p.getMediaItemAt(it))!!.rk } }

    @Test fun favouriteThenMix() {
        waitFor("the player") { Hub.player != null }

        // a favourite: ▶ with nothing queued plays it, shuffled
        get("/_fav/301")
        onMain { Hub.player!!.clearMediaItems() }
        watchSends("toggle")
        waitFor("the favourite queued") { Hub.from == "Fave List" && (Hub.player?.mediaItemCount ?: 0) >= 6 }
        assertTrue("shuffled", onMain { Hub.shuffled })
        assertEquals((9000..9005).map { "$it" }.toSet(), keys().toSet())

        // something queued: ▶ is only play/pause (the queue stays)
        val was = keys()
        watchSends("toggle"); watchSends("toggle")
        Thread.sleep(1500)
        assertEquals(was, keys()); assertEquals("Fave List", onMain { Hub.from })

        // no favourite: a For You mix, in its own order
        get("/_fav/none")
        onMain { Hub.player!!.clearMediaItems() }
        watchSends("play")
        waitFor("a mix queued") { Hub.from == "Mix Alpha" || Hub.from == "Mix Beta" }
        val k = keys()
        assertTrue("the mix's tracks in order: $k", k == listOf("8101", "8102") || k == listOf("8201", "8202"))
    }
}
