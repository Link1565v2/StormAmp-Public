package io.github.stormamp

import org.junit.Assert.assertEquals
import org.junit.Assert.assertNotEquals
import org.junit.Test

/**
 * The microphone's "is this StormAmp's own page?" (MainActivity.ownPage) compares ports through portOf: an address
 * typed with its scheme's own port (https://host:443) is the same page as one with none, which is how the web view
 * gives the origin (audit 2026-12-11, 41). A plain JVM test, no phone.
 */
class OwnPagePortTest {
    @Test fun aDefaultPortTypedIsTheSameAsNone() {
        assertEquals(portOf("https", -1), portOf("https", 443))
        assertEquals(portOf("http", -1), portOf("http", 80))
        assertEquals(portOf("HTTPS", -1), portOf("https", 443))
    }

    @Test fun anyOtherPortStillDiffers() {
        assertNotEquals(portOf("https", -1), portOf("https", 8443))
        assertNotEquals(portOf("http", -1), portOf("http", 8765))
        assertNotEquals(portOf("https", 80), portOf("http", 443))
        assertEquals(8765, portOf("http", 8765))
    }
}
