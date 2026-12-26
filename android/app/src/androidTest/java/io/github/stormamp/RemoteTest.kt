package io.github.stormamp

import android.content.ComponentName
import android.os.Handler
import android.os.Looper
import androidx.media3.session.MediaBrowser
import androidx.media3.session.SessionToken
import androidx.test.ext.junit.runners.AndroidJUnit4
import androidx.test.platform.app.InstrumentationRegistry
import org.json.JSONArray
import org.json.JSONObject
import org.junit.After
import org.junit.Assert.assertEquals
import org.junit.Assert.assertTrue
import org.junit.Before
import org.junit.Test
import org.junit.runner.RunWith
import java.util.concurrent.CompletableFuture
import java.util.concurrent.TimeUnit

/**
 * Remote control (Remote.kt, remote.py): this test plays the part of the person's other app
 * (a browser, say), through the server, and checks the phone's player does as it's told and
 * tells the server what it's doing. Against a test server (android/README.md, "Testing").
 */
@RunWith(AndroidJUnit4::class)
class RemoteTest {
    private val ctx = InstrumentationRegistry.getInstrumentation().targetContext
    private val main = Handler(Looper.getMainLooper())
    private lateinit var browser: MediaBrowser

    @Before fun connect() {
        Server.init(ctx)
        Hub.report = false
        Server.base = InstrumentationRegistry.getArguments().getString("server") ?: "http://127.0.0.1:8766"
        // connecting starts the player's service, and with it Remote
        val f = MediaBrowser.Builder(ctx, SessionToken(ctx, ComponentName(ctx, PlaybackService::class.java))).buildAsync()
        browser = f.get(20, TimeUnit.SECONDS)
    }

    @After fun disconnect() {
        runCatching { command("stop") }
        ctx.getSharedPreferences(Server.PREFS, android.content.Context.MODE_PRIVATE).edit().remove("remoteName").apply()
        main.post { browser.release() }
    }

    private fun <T> onMain(f: () -> T): T {
        val r = CompletableFuture<T>()
        main.post { r.complete(f()) }
        return r.get(10, TimeUnit.SECONDS)
    }

    private fun waitFor(what: String, ok: () -> Boolean) {
        val until = System.currentTimeMillis() + 30_000
        while (!ok()) {
            if (System.currentTimeMillis() > until) throw AssertionError("timed out: $what")
            Thread.sleep(250)
        }
    }

    private fun command(cmd: String, arg: Any? = null) =
        Server.post("/api/remote/command", JSONObject().put("to", Remote.id).put("cmd", cmd).put("arg", arg ?: JSONObject.NULL))

    /** This phone as the server lists it (the person's other apps see this). */
    private fun me(): JSONObject? {
        val a = Server.getObject("/api/remote/devices?v=-1").getJSONArray("devices")
        return (0 until a.length()).map { a.getJSONObject(it) }.firstOrNull { it.getString("id") == Remote.id }
    }

    private fun playing() = onMain { Hub.player!!.isPlaying }
    private fun index() = onMain { Hub.player!!.currentMediaItemIndex }
    private fun count() = onMain { Hub.player!!.mediaItemCount }

    @Test fun controlledFromElsewhere() {
        waitFor("the phone listed as a player") { me()?.optString("kind") == "phone" }

        // a queue sent from elsewhere plays here, from its track, partway in
        val tracks = Server.getObject("/api/browse/search?q=numb").getJSONArray("tracks")
        assertTrue("the test library has songs called Numb", tracks.length() >= 5)
        val first = tracks.getJSONObject(2)
        command("load", JSONObject().put("tracks", tracks).put("index", 2).put("from", "Remote test").put("at", 20.0).put("play", true))
        waitFor("playing what was sent") { playing() && index() == 2 }
        assertEquals("Remote test", Hub.from)
        assertTrue("started partway in", onMain { Hub.player!!.currentPosition } >= 19_000)
        waitFor("the server told what's playing") {
            me()?.optJSONObject("state")?.let { it.optBoolean("playing") && it.optJSONObject("track")?.optString("ratingKey") == first.getString("ratingKey") } == true
        }

        command("pause")
        waitFor("paused") { !playing() }
        waitFor("the server told it's paused") { me()?.optJSONObject("state")?.optBoolean("playing") == false }
        command("play")
        waitFor("playing again") { playing() }

        command("seek", 60)
        waitFor("moved to 1:00") { onMain { Hub.player!!.currentPosition } in 59_000..70_000 }

        command("next")
        waitFor("on the next track") { index() == 3 }

        val n = count()
        command("add", JSONObject().put("tracks", JSONArray().put(tracks.getJSONObject(0))).put("next", true))
        waitFor("one more in the queue") { count() == n + 1 }
        assertEquals(tracks.getJSONObject(0).getString("ratingKey"), onMain { Track.of(Hub.player!!.getMediaItemAt(4))!!.rk })

        command("repeat", "one")
        waitFor("repeating this track") { onMain { Hub.repeatName() } == "one" }
        command("repeat", "off")
        command("volume", 0.4)
        waitFor("volume 40%") { Math.abs(Hub.volume - 0.4f) < 0.01 }
        command("volume", 1.0)

        command("name", "Test phone")
        waitFor("renamed") { me()?.optString("name") == "Test phone" }

        command("stop")
        waitFor("stopped") { count() == 0 }
    }
}
