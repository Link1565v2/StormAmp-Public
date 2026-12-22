package io.github.stormamp.wear

import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertTrue
import org.junit.Test

/**
 * What the watch keeps (Store.kt): when kept music is set aside for another Plex server, which songs it keeps and
 * streams, which files Remove leaves, and the sizes it shows before a download. A plain JVM test (gradlew
 * :wear:testDebugUnitTest; tests/check_wear.py runs it).
 */
class StoreRulesTest {
    @Test fun musicFromAnotherPlexServerIsSetAside() {
        assertTrue(isAside("server-a", "server-b"))
        assertFalse(isAside("server-a", "server-a"))
    }

    @Test fun nothingIsSetAsideUntilBothServersAreKnown() {
        assertFalse(isAside("", ""))
        assertFalse(isAside("server-a", ""))       // (StormAmp not reached yet)
        assertFalse(isAside("", "server-b"))       // (nothing marked yet)
    }

    @Test fun aListWithNoSongsYetIsUnfinished() {
        assertTrue(isUnfinished(0) { throw AssertionError("not asked: there's nothing to count") })
    }

    @Test fun aListIsUnfinishedUntilEverySongIsOnTheWatch() {
        assertTrue(isUnfinished(5) { 4 })
        assertTrue(isUnfinished(5) { 0 })
        assertFalse(isUnfinished(5) { 5 })
    }

    @Test fun onlyTheLibrarysSongsAreKeptOrStreamed() {
        assertTrue(isLibraryTrack("123456"))
        assertTrue(isLibraryTrack("0"))
        assertFalse(isLibraryTrack(""))
        assertFalse(isLibraryTrack("tidal:123"))
        assertFalse(isLibraryTrack("12a"))
        assertFalse(isLibraryTrack("-1"))
        assertFalse(isLibraryTrack("local/5"))
    }

    @Test fun removeKeepsTheIndexAndWhatOtherListsStillHave() {
        val needed = setOf("101", "a_55")
        assertTrue(stillNeeded("lists.json", emptySet()))
        assertTrue(stillNeeded("101.mp3", needed))
        assertTrue(stillNeeded("a_55.jpg", needed))
        assertFalse(stillNeeded("102.mp3", needed))
        assertFalse(stillNeeded("a_56.jpg", needed))
    }

    @Test fun removeTreatsAHalfDownloadedFileAsItsSong() {
        val needed = setOf("101", "a_55")
        assertTrue(stillNeeded("101.mp3.part", needed))
        assertTrue(stillNeeded("a_55.jpg.part", needed))
        assertFalse(stillNeeded("102.mp3.part", needed))
    }

    @Test fun aSongsSizeIsItsLengthAt192Kbps() {
        assertEquals("192", Store.KBPS)
        assertEquals(180L * 24_000, estimateBytes(180_000))       // (3 minutes: 192 kbps is 24,000 bytes a second)
        assertEquals(1L * 24_000, estimateBytes(1_999))           // (whole seconds only)
    }

    @Test fun aSongWithNoLengthCountsAsFourMinutes() {
        assertEquals(240L * 24_000, estimateBytes(0))
        assertEquals(240L * 24_000, estimateBytes(-5))
    }

    @Test fun sizesReadAsMegabytesOrGigabytes() {
        assertEquals("340 MB", sizeText(340_000_000))
        assertEquals("999 MB", sizeText(999_999_999))
        assertEquals("1.0 GB", sizeText(1_000_000_000))
        assertEquals("1.2 GB", sizeText(1_234_567_890))
        assertEquals("12.3 GB", sizeText(12_340_000_000))
    }

    @Test fun aSizeIsNeverUnderOneMegabyte() {
        assertEquals("1 MB", sizeText(0))
        assertEquals("1 MB", sizeText(500_000))
    }

    @Test fun songCountsReadAsWords() {
        assertEquals("1 song", songs(1))
        assertEquals("0 songs", songs(0))
        assertEquals("12 songs", songs(12))
    }
}
