package io.github.stormamp

import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Test

/**
 * A download cancelled, then asked for again (Downloads.kt CancelDesk; audit 2026-11-30, 14): a plain JVM test,
 * no phone. The downloader's part is played by hand: taken() is its look at the cancel, stopped() its end.
 */
class CancelDeskTest {
    private val desk = CancelDesk()

    @Test fun aCancelStopsTheTrackOnce() {
        desk.cancel("7")
        assertTrue(desk.taken("7"))
        assertFalse("acted on once", desk.taken("7"))
        assertNull("not asked for again: left stopped", desk.stopped("7"))
    }

    @Test fun askedAgainBeforeTheDownloaderLookedTheCancelIsTakenBack() {
        // (still waiting its turn: it was dropped quietly when its turn came)
        desk.cancel("7")
        desk.askedAgain("7", "320")
        assertFalse(desk.taken("7"))
    }

    @Test fun askedAgainWhileItIsStoppingItGoesBackInTheQueue() {
        // (the downloader had acted on the cancel, the track still down as "running": it reported "stopped")
        desk.cancel("7")
        assertTrue(desk.taken("7"))
        desk.askedAgain("7", "192")
        assertEquals("fetched again, at the quality asked for", "192", desk.stopped("7"))
        assertFalse("and not stopped again when its turn comes", desk.taken("7"))
        assertNull("once", desk.stopped("7"))
    }

    @Test fun cancelledAgainAfterThatItIsStoppedWhenItsTurnComes() {
        desk.cancel("7"); desk.taken("7")
        desk.askedAgain("7", "320")
        desk.cancel("7")
        assertEquals("320", desk.stopped("7"))             // (back in the queue...)
        assertTrue("...and stopped there: the last word was a cancel", desk.taken("7"))
        assertNull(desk.stopped("7"))
    }

    @Test fun aFreshAskStartsClean() {
        desk.cancel("7")                                   // (a cancel that came as the track finished)
        desk.fresh("7")
        assertFalse(desk.taken("7"))
    }

    @Test fun oneTracksCancelIsNotAnothers() {
        desk.cancel("7")
        desk.askedAgain("8", "320")
        assertFalse(desk.taken("8"))
        assertTrue(desk.taken("7"))
    }
}
