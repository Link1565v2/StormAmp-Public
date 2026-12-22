package io.github.stormamp

import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertTrue
import org.junit.Test
import java.util.concurrent.atomic.AtomicInteger

/**
 * The spare wake lock's rule (Downloads.kt SpareHold; review 2026-11-27): a plain JVM test, no phone. Stand-ins
 * for the wake lock and for how many tracks a run still has. tests/check_dlspare.py runs it.
 */
class SpareHoldTest {
    private class Lock { @Volatile var on = true }

    private val left = AtomicInteger(0)
    private val taken = mutableListOf<Lock>()
    private var asked: (() -> Unit)? = null          // (run once, in the middle of the next "how many left?")
    private val spare = SpareHold(
        left = { asked?.also { asked = null }?.invoke(); left.get() },
        take = { Lock().also { synchronized(taken) { taken.add(it) } } },
        held = { it.on }, letGo = { it.on = false },
    )
    private fun held() = synchronized(taken) { taken.count { it.on } }

    @Test fun notTakenWhenTheRunHasAlreadyEnded() {
        // (the service couldn't be a foreground one, and by then the last track was done: nothing would ever let
        // it go, so it kept the phone awake for six hours)
        left.set(0)
        spare.hold()
        assertEquals(0, taken.size)
    }

    @Test fun takenOnceForARunAndLetGoAtItsEnd() {
        left.set(3)
        spare.hold()
        spare.hold()
        assertEquals(1, taken.size)
        spare.endOfRun()                              // (not the end: something's still to fetch)
        assertEquals(1, held())
        left.set(0)
        spare.endOfRun()
        assertEquals(0, held())
        spare.endOfRun()                              // (and again does no harm)
        left.set(1)
        spare.hold()                                  // (the next run has one of its own)
        assertEquals(2, taken.size)
        assertEquals(1, held())
    }

    @Test fun oneThatRanOutIsTakenAgain() {
        left.set(1)
        spare.hold()
        taken[0].on = false                           // (its six hours ended)
        spare.hold()
        assertEquals(2, taken.size)
        assertEquals(1, held())
    }

    @Test fun aRunStartingAsTheLastOneEndsKeepsItsOwn() {
        // The old run's end has just found nothing left; before it lets the wake lock go, a new run starts and
        // takes it. The new run must end up holding one (it was let go: "nothing left" was looked at, and the
        // lock dropped, as two steps).
        left.set(1)
        spare.hold()                                  // (the old run's)
        left.set(0)
        var newRun: Thread? = null
        asked = {
            newRun = Thread { left.set(1); spare.hold() }.also { it.start() }
            // (given every chance to get in first: it waits for the old run's end to be over)
            val until = System.currentTimeMillis() + 3000
            while (newRun!!.state != Thread.State.BLOCKED && newRun!!.isAlive && System.currentTimeMillis() < until) Thread.sleep(5)
            left.set(0)                               // (what the old run's end saw: nothing left)
        }
        spare.endOfRun()
        left.set(1)                                   // (the new run's track)
        newRun!!.join(5000)
        assertFalse(newRun!!.isAlive)
        assertEquals("the new run holds a wake lock", 1, held())
        assertTrue(taken.size == 2 && !taken[0].on)
    }
}
