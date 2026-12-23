package io.github.stormamp

import io.github.stormamp.SavedServers.Saved
import org.junit.Assert.assertEquals
import org.junit.Test

/** The servers this phone has used (SavedServers.kt): a plain JVM test, no phone. */
class SavedServersTest {
    private val a = Saved("https://a.example", "http://192.168.1.10:8765")
    private val b = Saved("https://b.example", "")

    @Test fun keptAndReadBack() = assertEquals(listOf(a, b), SavedServers.read(SavedServers.write(listOf(a, b))))
    @Test fun nothingKeptYet() {
        assertEquals(emptyList<Saved>(), SavedServers.read(null))
        assertEquals(emptyList<Saved>(), SavedServers.read("\nrubbish\n\t\n"))
    }
    @Test fun theLastUsedIsFirstAndOnlyOnce() {
        assertEquals(listOf(a, b), SavedServers.used(listOf(b, a), "https://A.example/", a.home).map { if (it.web.equals(a.web, true)) a else it })
        assertEquals(2, SavedServers.used(listOf(b, a), "https://A.example", "").size)
    }
    @Test fun itsHomeAddressIsTheLatestOne() =
        assertEquals(Saved("https://a.example", "http://10.0.0.9:8765"), SavedServers.used(listOf(a), a.web, "http://10.0.0.9:8765")[0])
    @Test fun noAddressChangesNothing() = assertEquals(listOf(a), SavedServers.used(listOf(a), "", ""))
    @Test fun onlySoMany() {
        var l = emptyList<Saved>()
        for (i in 1..20) l = SavedServers.used(l, "https://s$i.example", "")
        assertEquals(SavedServers.MAX, l.size)
        assertEquals("https://s20.example", l[0].web)
    }
    @Test fun forgotten() = assertEquals(listOf(b), SavedServers.without(listOf(a, b), "https://a.example"))
}
