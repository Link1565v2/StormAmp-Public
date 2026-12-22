package io.github.stormamp

import android.media.AudioAttributes
import androidx.media3.common.MediaItem
import androidx.media3.exoplayer.ExoPlayer
import androidx.test.ext.junit.runners.AndroidJUnit4
import androidx.test.platform.app.InstrumentationRegistry
import org.json.JSONObject
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertTrue
import org.junit.Test
import org.junit.runner.RunWith
import java.io.File
import java.net.ServerSocket
import java.nio.ByteBuffer
import java.nio.ByteOrder
import kotlin.concurrent.thread

/**
 * PlayLog writes down what the player does: a song made here (a tone, 30 s) is played and
 * jumped in, and the lines must say the sound's way out opened, the jump and why, and the
 * way out closed and opened again (the short silence heard in the car, 2026-11-19). A song
 * on the phone is never named. The lines reach a stand-in server's /api/diag. No StormAmp
 * server or Plex is needed.
 */
@RunWith(AndroidJUnit4::class)
class PlayLogTest {
    private val inst = InstrumentationRegistry.getInstrumentation()
    private val ctx = inst.targetContext

    private fun tone(seconds: Int): File {
        val rate = 44100; val n = rate * seconds
        val f = File(ctx.cacheDir, "playlog-tone.wav")
        val b = ByteBuffer.allocate(44 + n * 4).order(ByteOrder.LITTLE_ENDIAN)
        b.put("RIFF".toByteArray()).putInt(36 + n * 4).put("WAVE".toByteArray()).put("fmt ".toByteArray())
            .putInt(16).putShort(1).putShort(2).putInt(rate).putInt(rate * 4).putShort(4).putShort(16)
            .put("data".toByteArray()).putInt(n * 4)
        for (i in 0 until n) { val s = (Math.sin(i * 2 * Math.PI * 440 / rate) * 3000).toInt().toShort(); b.putShort(s).putShort(s) }
        f.writeBytes(b.array())
        return f
    }

    private fun waitFor(what: String, ms: Long = 15000, ok: () -> Boolean) {
        val until = System.currentTimeMillis() + ms
        while (System.currentTimeMillis() < until) { if (ok()) return; Thread.sleep(100) }
        throw AssertionError("never: $what\n" + PlayLog.recent(60).joinToString("\n"))
    }
    private fun count(part: String) = PlayLog.recent().count { it.contains(part) }

    @org.junit.Before fun loggingOn() = PlayLog.setOn(ctx, true)
    @org.junit.After fun loggingOff() = PlayLog.setOn(ctx, false)

    @Test fun offUnlessTurnedOnAndThenNothingIsWritten() {
        val fresh = ctx.getSharedPreferences("playlog-test-fresh", android.content.Context.MODE_PRIVATE)
        fresh.edit().clear().commit()
        assertFalse("off on a new install", PlayLog.saved(fresh))
        PlayLog.setOn(ctx, false)
        val line = "should not be written ${System.nanoTime()}"
        PlayLog.add(line)
        assertEquals(0, count(line))
        assertFalse(File(ctx.filesDir, "playlog.txt").readText().contains(line))
    }

    @Test fun nothingOfAPhoneSongGetsIntoALine() {
        val path = PlayLog.clean("error /storage/emulated/0/Music/My Private Song.flac | 3 at 1.0")
        assertFalse(path, path.contains("Private"))
        assertTrue(path, path.contains("| 3 at 1.0"))
        val link = PlayLog.clean("error content://media/external/audio/media/42")
        assertFalse(link, link.contains("media/42"))
        assertEquals(" 20.5", PlayLog.arg("20.5"))
        assertEquals("", PlayLog.arg("My Private Song"))
        val json = PlayLog.arg("{\"index\":3,\"title\":\"My Private Song\"}")
        assertFalse(json, json.contains("Private"))
        assertTrue(json, json.contains("index=3"))
    }

    @Test fun aJumpIsWrittenDownWithTheSoundsWayOutClosedAndOpened() {
        PlayLog.init(ctx)
        val f = tone(30)
        lateinit var p: ExoPlayer
        inst.runOnMainSync {
            p = ExoPlayer.Builder(ctx).build()
            p.addAnalyticsListener(PlayLog.listener)
            p.setMediaItem(MediaItem.fromUri(android.net.Uri.fromFile(f)))
            p.prepare(); p.play()
        }
        try {
            val opened = count("sound out opened")
            waitFor("the sound's way out opened") { count("sound out opened") > opened || count("sound going") > 0 }
            waitFor("playing") { count("sound going") > 0 }
            Thread.sleep(1500)
            val closedBefore = count("sound out closed"); val openedBefore = count("sound out opened")
            inst.runOnMainSync { PlayLog.add("command seek 20.0 by the test | ${PlayLog.where(p)}"); p.seekTo(20_000) }
            waitFor("the jump, and why") { count("jump (a seek)") > 0 }
            waitFor("the way out closed for it") { count("sound out closed") > closedBefore }
            waitFor("and opened again") { count("sound out opened") > openedBefore }
            val lines = PlayLog.recent(40)
            val jump = lines.indexOfLast { it.contains("jump (a seek)") }
            assertTrue("who asked comes before the jump", lines.subList(0, jump).any { it.contains("command seek 20.0 by the test") })
            assertTrue(lines[jump], lines[jump].contains("-> 0 at 20.0"))
        } finally { inst.runOnMainSync { p.release() } }
        // kept on the phone
        assertTrue(File(ctx.filesDir, "playlog.txt").readText().contains("jump (a seek)"))
    }

    @Test fun aSongOnThePhoneIsNeverNamed() {
        val phone = Track(JSONObject().put("ratingKey", LocalMusic.PREFIX + "42").put("local", true).put("title", "My Private Recording")
            .put("uri", "content://media/external/audio/media/42"))
        assertEquals("a song on this phone", PlayLog.song(phone))
        assertFalse(PlayLog.song(phone).contains("Private"))
        val library = Track(JSONObject().put("ratingKey", "411080").put("title", "Crashed"))
        assertEquals("\"Crashed\" (411080)", PlayLog.song(library))
    }

    @Test fun theLinesReachTheServer() {
        PlayLog.init(ctx)
        val got = StringBuilder()
        val server = ServerSocket(0)
        val t = thread {
            runCatching {
                while (true) server.accept().use { s ->
                    val inp = s.getInputStream(); val head = StringBuilder()
                    while (!head.endsWith("\r\n\r\n")) { val c = inp.read(); if (c < 0) break; head.append(c.toChar()) }
                    val len = Regex("(?i)content-length: (\\d+)").find(head)?.groupValues?.get(1)?.toInt() ?: 0
                    val body = ByteArray(len); var k = 0
                    while (k < len) { val r = inp.read(body, k, len - k); if (r < 0) break; k += r }
                    synchronized(got) { got.append(head.lines().first()).append("\n").append(String(body)).append("\n") }
                    val out = "{\"ok\": true}"
                    s.getOutputStream().write("HTTP/1.1 200 OK\r\nContent-Type: application/json\r\nContent-Length: ${out.length}\r\nConnection: close\r\n\r\n$out".toByteArray())
                }
            }
        }
        try {
            Server.init(ctx)
            Server.base = "http://127.0.0.1:${server.localPort}"
            val mark = "test line ${System.nanoTime()}"
            PlayLog.add(mark)
            waitFor("the line at the server (sent 15 s after it's written)", 40000) { synchronized(got) { got.contains(mark) } }
            val all = synchronized(got) { got.toString() }
            assertTrue(all, all.contains("POST /api/diag"))
            assertTrue(all, all.contains("android "))
            // a line waiting when logging is turned off is never sent, even once it's back on
            val dropped = "dropped line ${System.nanoTime()}"
            PlayLog.add(dropped)
            PlayLog.setOn(ctx, false); PlayLog.setOn(ctx, true)
            val after = "after line ${System.nanoTime()}"
            PlayLog.add(after)
            waitFor("the line after it at the server", 40000) { synchronized(got) { got.contains(after) } }
            assertFalse(synchronized(got) { got.contains(dropped) })
        } finally { server.close(); t.interrupt() }
    }
}
