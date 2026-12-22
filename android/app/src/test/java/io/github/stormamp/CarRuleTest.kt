package io.github.stormamp

import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertTrue
import org.junit.Test

/**
 * What the car is answered (PlaybackService.kt CarRule; audit 2026-11-30, 11 and 12): a plain JVM test, no phone.
 */
class CarRuleTest {
    @Test fun playMusicWithNoWords() {
        assertEquals("playing already: left alone", CarRule.Blank.LEAVE, CarRule.blank(looked = true, playing = true, queued = 12, ended = false))
        assertEquals("a queue there, paused or remembered from before: carried on from where it was",
            CarRule.Blank.RESUME, CarRule.blank(looked = true, playing = false, queued = 12, ended = false))
        assertEquals("a queue that has run out: from its top (from where it was, nothing would play)",
            CarRule.Blank.RESTART, CarRule.blank(looked = true, playing = false, queued = 12, ended = true))
        assertEquals("nothing queued: the favourite", CarRule.Blank.FAVOURITE, CarRule.blank(looked = true, playing = false, queued = 0, ended = false))
        assertEquals("nothing queued, whatever else: the favourite", CarRule.Blank.FAVOURITE, CarRule.blank(looked = true, playing = false, queued = 0, ended = true))
    }

    @Test fun whenWhatIsThereCouldNotBeLookedAtNothingIsTouched() {
        // (never the favourite put over a queue that might be there, and never both)
        for (playing in listOf(false, true)) for (queued in listOf(0, 5)) for (ended in listOf(false, true))
            assertEquals(CarRule.Blank.BUSY, CarRule.blank(looked = false, playing = playing, queued = queued, ended = ended))
    }

    @Test fun theCarIsAlwaysToldHowManyASearchFound() {
        assertEquals(7, CarRule.found(7))
        assertEquals(0, CarRule.found(0))
        assertEquals("the search failed: none, not silence", 0, CarRule.found(null))
    }

    @Test fun aSearchThatJustFailedIsNotRunAgainForItsResults() {
        val failed = "metallica" to 1_000L
        assertTrue(CarRule.noneStill(failed, "metallica", now = 5_000, ms = 15_000))
        assertFalse("other words", CarRule.noneStill(failed, "kiss", now = 5_000, ms = 15_000))
        assertFalse("a while later: searched for properly", CarRule.noneStill(failed, "metallica", now = 16_000, ms = 15_000))
        assertFalse("nothing failed", CarRule.noneStill(null, "metallica", now = 5_000, ms = 15_000))
    }
}
