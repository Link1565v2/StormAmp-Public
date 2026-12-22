package io.github.stormamp

import android.content.ComponentName
import android.media.browse.MediaBrowser
import android.media.session.MediaController
import android.os.Handler
import android.os.HandlerThread
import androidx.test.ext.junit.runners.AndroidJUnit4
import androidx.test.platform.app.InstrumentationRegistry
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertTrue
import org.junit.Test
import org.junit.runner.RunWith
import java.util.concurrent.CompletableFuture
import java.util.concurrent.TimeUnit

/**
 * The car link's lines, from made-up readings, and Mark Glitch as Android Auto gets it: through
 * Android's own MediaController, shown only during a drive. No car or StormAmp server needed.
 */
@RunWith(AndroidJUnit4::class)
class CarLinkTest {
    private val inst = InstrumentationRegistry.getInstrumentation()
    private val ctx = inst.targetContext
    private fun good(rssi: Int = -52) = CarLink.Reading(rssi, 263, 234, 5765)

    @Test fun aSteadyLinkIsOneLineEvery30Seconds() {
        val w = CarLink.Watch()
        val lines = (1..30).flatMap { w.add(good(if (it == 7) -60 else -52), true) }
        assertEquals(lines.toString(), 2, lines.size)
        assertTrue(lines[0], lines[0].startsWith("car link 30 s: signal -52 dBm (worst -60)"))
        assertTrue(lines[0], lines[0].contains("0 of 15 readings without Wi-Fi"))
    }

    @Test fun nothingIsSummedUpWhilePaused() {
        val w = CarLink.Watch()
        assertTrue((1..40).flatMap { w.add(good(), false) }.isEmpty())
    }

    @Test fun losingTheLinkAndWeakSignalAreSaidOnceAtOnce() {
        val w = CarLink.Watch()
        w.add(good(), false)
        assertEquals(listOf("car link LOST: no Wi-Fi"), w.add(null, false))
        assertTrue(w.add(null, false).isEmpty())
        assertTrue(w.add(good(), false).single().startsWith("car link back"))
        assertTrue(w.add(good(-76), false).single().startsWith("car link WEAK: -76"))
        assertTrue("no repeat while it stays weak", w.add(good(-73), false).isEmpty())
        assertEquals(listOf("car link fine again: -69 dBm"), w.add(good(-69), false))
    }

    @Test fun byCableThereIsNothingToSay() {
        val w = CarLink.Watch()
        assertTrue((1..40).flatMap { w.add(null, true) }.isEmpty())
    }

    @Test fun aMarkSaysTheLastTenSeconds() {
        val w = CarLink.Watch()
        listOf(-50, -71, -55).forEach { w.add(good(it), true) }
        w.add(null, true)
        val now = w.now()
        assertTrue(now, now.contains("worst in 10 s -71"))
        assertTrue(now, now.contains("1 of 4 readings without Wi-Fi"))
    }

    /** With no location permission, Android must still give these numbers for a connected Wi-Fi. */
    @Test fun theRealWifiCanBeRead() {
        val cm = ctx.getSystemService(android.net.ConnectivityManager::class.java)
        val onWifi = cm.allNetworks.any { cm.getNetworkCapabilities(it)?.hasTransport(android.net.NetworkCapabilities.TRANSPORT_WIFI) == true }
        org.junit.Assume.assumeTrue("this device has no Wi-Fi connected", onWifi)
        val r = CarLink.read(ctx)
        assertTrue("no reading", r != null)
        assertTrue(r.toString(), r!!.rssi in -126..0 && r.mhz > 0)
    }

    @Test fun markGlitchIsThereOnlyDuringADrive() {
        PlayLog.setOn(ctx, true)
        Thread.sleep(500)      // (any check the switch set off, with no car here, is done before the made-up drive)
        Server.init(ctx)
        Hub.report = false
        val thread = HandlerThread("car-test").apply { start() }
        val handler = Handler(thread.looper)
        lateinit var browser: MediaBrowser
        val done = CompletableFuture<Unit>()
        handler.post {
            browser = MediaBrowser(ctx, ComponentName(ctx, PlaybackService::class.java), object : MediaBrowser.ConnectionCallback() {
                override fun onConnected() { done.complete(Unit) }
                override fun onConnectionFailed() { done.completeExceptionally(AssertionError("connection failed")) }
            }, null)
            browser.connect()
        }
        done.get(20, TimeUnit.SECONDS)
        val car = MediaController(ctx, browser.sessionToken)
        fun mark() = car.playbackState?.customActions?.firstOrNull { it.name == "Mark Glitch" }
        fun waitFor(what: String, ok: () -> Boolean) {
            val until = System.currentTimeMillis() + 10_000
            while (!ok()) { if (System.currentTimeMillis() > until) throw AssertionError("never: $what"); Thread.sleep(100) }
        }
        try {
            assertFalse("not on the phone alone", mark() != null)
            inst.runOnMainSync { CarLink.set(true) }
            waitFor("the button in the car") { mark() != null }
            val before = PlayLog.recent().count { it.contains("GLITCH MARKED") }
            car.transportControls.sendCustomAction(mark()!!, null)
            waitFor("the mark written down") { PlayLog.recent().count { it.contains("GLITCH MARKED") } > before }
            inst.runOnMainSync { CarLink.set(false) }
            waitFor("the button gone after the drive") { mark() == null }
            // with Playback Logging off, a drive has no button and no readings
            PlayLog.setOn(ctx, false)
            inst.runOnMainSync { CarLink.set(true) }
            assertFalse(CarLink.inCar)
            Thread.sleep(1000)
            assertFalse("no button with logging off", mark() != null)
        } finally {
            inst.runOnMainSync { CarLink.set(false) }
            PlayLog.setOn(ctx, false)
            handler.post { browser.disconnect() }
            thread.quitSafely()
        }
    }
}
