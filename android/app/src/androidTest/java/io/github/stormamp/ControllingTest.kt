package io.github.stormamp

import android.content.ComponentName
import android.os.Handler
import android.os.Looper
import androidx.media3.common.Player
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
 * Controlling another player from the phone (Controlling.kt): the phone's media session (the
 * lock screen, the notification, the car) shows that player and its buttons go to it. This
 * test plays the other player (a pretend browser, "Test PC") through the test server, and
 * looks at the session as the lock screen does (a MediaBrowser).
 */
@RunWith(AndroidJUnit4::class)
class ControllingTest {
    private val ctx = InstrumentationRegistry.getInstrumentation().targetContext
    private val main = Handler(Looper.getMainLooper())
    private lateinit var browser: MediaBrowser
    private val pc = "test-pc.controlling"
    private var after = -1

    @Before fun connect() {
        Server.init(ctx)
        Hub.report = false
        Server.base = InstrumentationRegistry.getArguments().getString("server") ?: "http://127.0.0.1:8766"
        val f = MediaBrowser.Builder(ctx, SessionToken(ctx, ComponentName(ctx, PlaybackService::class.java))).buildAsync()
        browser = f.get(20, TimeUnit.SECONDS)
    }

    @After fun disconnect() {
        onMain { Controlling.set(null, "") }
        main.post { browser.release() }
    }

    private fun <T> onMain(f: () -> T): T {
        val r = CompletableFuture<T>()
        main.post { r.complete(f()) }
        return r.get(10, TimeUnit.SECONDS)
    }

    private fun waitFor(what: String, ok: () -> Boolean) {
        val until = System.currentTimeMillis() + 30_000
        while (!onMain(ok)) {
            if (System.currentTimeMillis() > until) throw AssertionError("timed out: $what")
            Thread.sleep(250)
        }
    }

    /** The pretend PC tells the server what it's playing. */
    private fun pcSays(track: JSONObject, playing: Boolean, pos: Double) {
        Server.post("/api/remote/state", JSONObject().put("id", pc).put("name", "Test PC").put("kind", "web")
            .put("state", JSONObject().put("track", track).put("index", 3).put("count", 10).put("playing", playing)
                .put("pos", pos).put("dur", track.optLong("duration") / 1000.0).put("shuffle", false).put("repeat", "off")))
    }

    /** The next command the pretend PC is sent. */
    private fun pcHears(): JSONObject {
        if (after < 0) after = JSONObject(Server.getText("/api/remote/wait?id=$pc&after=-1", 40000)).getInt("after")
        val r = JSONObject(Server.getText("/api/remote/wait?id=$pc&after=$after", 40000))
        val cmds = r.getJSONArray("cmds")
        assertTrue("the PC was sent a command", cmds.length() > 0)
        after = cmds.getJSONObject(0).getInt("seq")
        return cmds.getJSONObject(0)
    }

    @Test fun lockScreenControlsTheOtherPlayer() {
        val tracks: JSONArray = Server.getObject("/api/browse/search?q=numb").getJSONArray("tracks")
        val song = tracks.getJSONObject(0)
        pcSays(song, playing = true, pos = 42.0)
        // (from here on: only what's sent from now)
        after = JSONObject(Server.getText("/api/remote/wait?id=$pc&after=-1", 40000)).getInt("after")

        // the screens choose the PC: the session shows its song, where it's playing, playing
        onMain { Controlling.set(pc, "Test PC") }
        waitFor("the session showing the PC's song") { browser.mediaMetadata.title?.toString() == song.getString("title") }
        assertTrue("it says where", onMain { browser.mediaMetadata.artist.toString() }.endsWith("on Test PC"))
        waitFor("playing there") { browser.isPlaying }
        assertTrue("from its position", onMain { browser.currentPosition } in 40_000..60_000)

        // the lock screen's buttons go to the PC
        main.post { browser.pause() }
        assertEquals("pause", pcHears().getString("cmd"))
        waitFor("shown paused at once") { !browser.isPlaying }
        main.post { browser.seekToNext() }
        assertEquals("next", pcHears().getString("cmd"))
        main.post { browser.seekToPrevious() }
        assertEquals("prev", pcHears().getString("cmd"))
        main.post { browser.seekTo(90_000) }
        val seek = pcHears()
        assertEquals("seek", seek.getString("cmd"))
        assertEquals(90.0, seek.getDouble("arg"), 0.5)
        main.post { browser.setRepeatMode(Player.REPEAT_MODE_ALL) }
        val rep = pcHears()
        assertEquals("repeat", rep.getString("cmd")); assertEquals("all", rep.getString("arg"))
        main.post { browser.play() }
        assertEquals("play", pcHears().getString("cmd"))

        // what the PC then says is shown: another song
        val next = tracks.getJSONObject(1)
        pcSays(next, playing = true, pos = 1.0)
        waitFor("the PC's new song shown") { browser.mediaMetadata.title?.toString() == next.getString("title") }

        // back to the phone's own: the session is the phone's player again
        onMain { Controlling.set(null, "") }
        waitFor("the phone's own player again") { !(browser.mediaMetadata.artist?.toString() ?: "").endsWith("on Test PC") }
    }
}
