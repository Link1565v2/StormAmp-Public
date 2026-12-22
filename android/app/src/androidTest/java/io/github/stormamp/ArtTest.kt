package io.github.stormamp

import android.content.ComponentName
import android.graphics.Bitmap
import android.graphics.Color
import android.media.MediaMetadata
import android.media.browse.MediaBrowser
import android.media.session.MediaController
import android.os.Handler
import android.os.HandlerThread
import androidx.test.ext.junit.runners.AndroidJUnit4
import androidx.test.platform.app.InstrumentationRegistry
import org.json.JSONArray
import org.json.JSONObject
import org.junit.After
import org.junit.Assert.assertFalse
import org.junit.Assert.assertNotNull
import org.junit.Assert.assertTrue
import org.junit.Before
import org.junit.Test
import org.junit.runner.RunWith
import java.io.ByteArrayOutputStream
import java.io.File
import java.net.ServerSocket
import java.nio.ByteBuffer
import java.nio.ByteOrder
import java.util.concurrent.CompletableFuture
import java.util.concurrent.TimeUnit
import kotlin.concurrent.thread

/**
 * The picture the car is given for the song playing now (2026-11-20: "sometimes album art
 * doesn't change on Android Auto when going to the next song").
 *
 * Android Auto keeps the last picture it managed to load, so a song handed over with no picture
 * leaves the song before's cover on the screen. These tests connect with Android's own
 * MediaBrowser and MediaController - what the car uses - change songs through the real session,
 * and check that the picture the controller is given always belongs to the song playing now:
 * its cover when there is one, and otherwise a plain grey square, never the song before's cover.
 *
 * All four cases are covered: a cover that loads, one the server won't give (an error), one that
 * is too slow to wait for, and a song with no cover at all. The last three fail without
 * [ArtLoader] (the session hands the car no picture at all, and the car keeps the old one).
 *
 * Nothing real is needed: the covers come from a stand-in server made here, and the songs are
 * short tones written straight into the downloads folder, so they play from the phone.
 */
@RunWith(AndroidJUnit4::class)
class ArtTest {
    private val inst = InstrumentationRegistry.getInstrumentation()
    private val ctx = inst.targetContext
    private val thread = HandlerThread("art").apply { start() }
    private val handler = Handler(thread.looper)
    private lateinit var browser: MediaBrowser
    private lateinit var controller: MediaController
    private lateinit var server: ServerSocket
    private var serving: Thread? = null

    private val red = Color.rgb(220, 30, 30)
    private val blue = Color.rgb(30, 60, 220)

    // ---------------------------------------------------------------- the stand-in server
    // /api/thumb?a=<key>: 1001 red, 1002 blue, 9001 an error, 9002 far too slow. Nothing else.
    private fun png(colour: Int): ByteArray {
        val b = Bitmap.createBitmap(300, 300, Bitmap.Config.ARGB_8888)
        b.eraseColor(colour)
        val out = ByteArrayOutputStream()
        b.compress(Bitmap.CompressFormat.PNG, 100, out)
        return out.toByteArray()
    }

    private fun startServer() {
        server = ServerSocket(0)
        serving = thread {
            runCatching {
                while (true) {
                    val s = server.accept()
                    thread {
                        s.use {
                            val inp = it.getInputStream()
                            val head = StringBuilder()
                            while (!head.endsWith("\r\n\r\n")) { val ch = inp.read(); if (ch < 0) break; head.append(ch.toChar()) }
                            val line = head.lines().firstOrNull() ?: ""
                            val key = Regex("[?&]a=(\\d+)").find(line)?.groupValues?.get(1)
                            val out = it.getOutputStream()
                            when (key) {
                                "1001", "1002" -> {
                                    val body = png(if (key == "1001") red else blue)
                                    out.write("HTTP/1.1 200 OK\r\nContent-Type: image/png\r\nContent-Length: ${body.size}\r\nConnection: close\r\n\r\n".toByteArray())
                                    out.write(body)
                                }
                                "9002" -> Thread.sleep(30_000)      // never answers in time
                                else -> out.write("HTTP/1.1 500 Server Error\r\nContent-Length: 0\r\nConnection: close\r\n\r\n".toByteArray())
                            }
                            out.flush()
                        }
                    }
                }
            }
        }
    }

    // ---------------------------------------------------------------- songs that play from the phone
    private fun tone(rk: String, seconds: Int = 4): File {
        val dir = File(ctx.filesDir, "downloads").apply { mkdirs() }
        val f = File(dir, rk)
        val rate = 44100; val n = rate * seconds
        val b = ByteBuffer.allocate(44 + n * 4).order(ByteOrder.LITTLE_ENDIAN)
        b.put("RIFF".toByteArray()).putInt(36 + n * 4).put("WAVE".toByteArray()).put("fmt ".toByteArray())
            .putInt(16).putShort(1).putShort(2).putInt(rate).putInt(rate * 4).putShort(4).putShort(16)
            .put("data".toByteArray()).putInt(n * 4)
        for (i in 0 until n) { val s = (Math.sin(i * 2 * Math.PI * 440 / rate) * 3000).toInt().toShort(); b.putShort(s).putShort(s) }
        f.writeBytes(b.array())
        return f
    }

    private fun track(rk: String, title: String, albumKey: String?) = JSONObject()
        .put("ratingKey", rk).put("title", title).put("artist", "The Test")
        .put("album", "Covers").put("duration", 4000)
        .also { if (albumKey != null) it.put("albumKey", albumKey) }

    private fun queue(vararg tracks: JSONObject) {
        for (t in tracks) tone(t.getString("ratingKey"))
        val json = JSONObject().put("tracks", JSONArray(tracks.toList()))
            .put("index", 0).put("at", 0.0).put("play", true).put("from", "the test").toString()
        Hub.setQueue(json, "the test")
    }

    @Before fun connect() {
        startServer()
        Server.init(ctx)
        Server.base = "http://127.0.0.1:${server.localPort}"
        Hub.report = false                  // (nothing to Plex from the tests)
        Hub.aheadCount = 0                  // (no fetching ahead: each cover is wanted when its song starts)
        Hub.autoplay = false                // (no Keep Playing: the queue here is meant to run out)
        // no covers from an earlier run
        for (d in listOf(File(ctx.cacheDir, "art"), File(ctx.filesDir, "art"))) d.listFiles()?.forEach { it.delete() }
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
        runCatching { Hub.command("stop", "", "the test") }
        handler.post { browser.disconnect() }
        thread.quitSafely()
        runCatching { server.close() }
        serving?.interrupt()
        File(ctx.filesDir, "downloads").listFiles { _, n -> n.startsWith("90") || n.startsWith("10") }?.forEach { it.delete() }
    }

    // ---------------------------------------------------------------- what the car is given
    private fun picture(m: MediaMetadata?): Bitmap? = m?.getBitmap(MediaMetadata.METADATA_KEY_ALBUM_ART)
        ?: m?.getBitmap(MediaMetadata.METADATA_KEY_ART) ?: m?.getBitmap(MediaMetadata.METADATA_KEY_DISPLAY_ICON)

    /** Waits for the car's details to be about `title` and to carry a picture; returns it. */
    private fun pictureFor(title: String, ms: Long = 20_000): Bitmap {
        val until = System.currentTimeMillis() + ms
        var saw = "-"
        while (System.currentTimeMillis() < until) {
            val m = controller.metadata
            saw = m?.getString(MediaMetadata.METADATA_KEY_TITLE) ?: "-"
            if (saw == title) picture(m)?.let { return it }
            Thread.sleep(100)
        }
        throw AssertionError("the car was never given a picture for \"$title\" (its details said \"$saw\")\n" +
            PlayLog.recent(25).joinToString("\n"))
    }

    private fun middle(b: Bitmap): Int = b.getPixel(b.width / 2, b.height / 2)
    private fun near(a: Int, c: Int, tol: Int = 40) =
        Math.abs(Color.red(a) - Color.red(c)) <= tol && Math.abs(Color.green(a) - Color.green(c)) <= tol &&
            Math.abs(Color.blue(a) - Color.blue(c)) <= tol
    private fun describe(b: Bitmap) = "${b.width}x${b.height}, middle #%06X".format(middle(b) and 0xFFFFFF)

    // ---------------------------------------------------------------- the tests
    @Test fun eachSongsOwnCoverIsGivenToTheCar() {
        queue(track("1001", "Song One", "1001"), track("1002", "Song Two", "1002"))
        val first = pictureFor("Song One")
        assertTrue("the first song's cover ought to be red: ${describe(first)}", near(middle(first), red))
        Hub.command("next", "", "the test")
        val second = pictureFor("Song Two")
        assertTrue("the second song's cover ought to be blue: ${describe(second)}", near(middle(second), blue))
        assertFalse("the car was still given the first song's cover", near(middle(second), red))
    }

    @Test fun aCoverTheServerWontGiveBecomesAPlainSquare() {
        queue(track("1001", "Song One", "1001"), track("9001", "Song Two", "9001"))
        assertTrue(near(middle(pictureFor("Song One")), red))
        Hub.command("next", "", "the test")
        val second = pictureFor("Song Two")
        assertFalse("the car was still given the first song's cover", near(middle(second), red))
        assertTrue("ought to be the plain square: ${describe(second)}", ArtLoader.isNoCover(second))
    }

    @Test fun aCoverTooSlowToWaitForBecomesAPlainSquare() {
        queue(track("1001", "Song One", "1001"), track("9002", "Song Two", "9002"))
        assertTrue(near(middle(pictureFor("Song One")), red))
        Hub.command("next", "", "the test")
        val second = pictureFor("Song Two", ArtLoader.BUDGET_MS + 15_000)
        assertFalse("the car was still given the first song's cover", near(middle(second), red))
        assertTrue("ought to be the plain square: ${describe(second)}", ArtLoader.isNoCover(second))
    }

    @Test fun aSongWithNoCoverAtAllGetsThePlainSquare() {
        queue(track("1001", "Song One", "1001"), track("1003", "Song Two", null))
        assertTrue(near(middle(pictureFor("Song One")), red))
        Hub.command("next", "", "the test")
        val second = pictureFor("Song Two")
        assertFalse("the car was still given the first song's cover", near(middle(second), red))
        assertTrue("ought to be the plain square: ${describe(second)}", ArtLoader.isNoCover(second))
    }

    @Test fun anAnswerThatIsntAPictureIsNeverKeptAsACover() {
        // (an error page or an empty answer kept as "<album>_480.jpg" would be a cover that can
        // never be shown for as long as the file is there)
        queue(track("9001", "Song One", "9001"))
        val shown = pictureFor("Song One")
        assertTrue("ought to be the plain square: ${describe(shown)}", ArtLoader.isNoCover(shown))
        val kept = File(ctx.cacheDir, "art").listFiles()?.map { it.name } ?: emptyList()
        assertFalse("nothing for 9001 ought to have been kept, but: $kept", kept.any { it.startsWith("9001_") })
    }

    @Test fun theCoversOfDownloadedPlaylistsAreKeptBesideTheSongs() {
        // what the screens hand over when a playlist is downloaded (Downloads.setLists)
        val lists = JSONArray().put(JSONObject().put("id", "pl-7").put("title", "Kept").put("kind", "playlist")
            .put("tracks", JSONArray().put(track("1001", "Song One", "1001"))))
        Downloads.setLists(lists.toString())
        val dir = File(ctx.filesDir, "art")
        val until = System.currentTimeMillis() + 20_000
        while (System.currentTimeMillis() < until && dir.listFiles()?.none { it.name == "1001_480.jpg" } != false) Thread.sleep(200)
        val kept = dir.listFiles()?.map { it.name }?.sorted() ?: emptyList()
        assertTrue("the cover ought to be kept beside the songs, but: $kept", kept.contains("1001_480.jpg"))
        // and a playlist no longer downloaded loses its own
        Downloads.setLists(JSONArray().toString())
        val gone = System.currentTimeMillis() + 20_000
        while (System.currentTimeMillis() < gone && File(dir, "1001_480.jpg").isFile) Thread.sleep(200)
        assertNotNull(dir.listFiles())
        assertFalse("1001_480.jpg ought to have gone", File(dir, "1001_480.jpg").isFile)
    }
}
