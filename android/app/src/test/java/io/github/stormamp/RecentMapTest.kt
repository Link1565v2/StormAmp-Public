package io.github.stormamp

import org.junit.Assert.assertEquals
import org.junit.Assert.assertNull
import org.junit.Test

/** RecentMap (audit 2026-11-27, L25: Android Auto's searches were kept for as long as the app ran). */
class RecentMapTest {
    @Test fun keepsOnlyTheLastUsed() {
        val m = RecentMap<String, Int>(3)
        for (i in 1..100) m["q$i"] = i
        assertEquals(3, m.size)
        assertNull(m["q97"])
        assertEquals(98, m["q98"])
        // q98 just used: q99 is now the oldest, and goes when another comes in
        m["new"] = 0
        assertNull(m["q99"])
        assertEquals(98, m["q98"])
        assertEquals(100, m["q100"])
        m.clear()
        assertEquals(0, m.size)
    }
}
