package io.github.stormamp.wear

import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertTrue
import org.junit.Test
import java.io.File
import java.security.MessageDigest

/**
 * The watch updating itself (WatchUpdate.kt): which versions the background check tells about, that a downloaded
 * APK is only installed when it's StormAmp's copy, and what the Settings row says in each phase. A plain JVM test.
 */
class WatchUpdateRulesTest {
    @Test fun aNewerVersionIsToldAbout() {
        assertTrue(shouldTell(offered = 10, installed = 9, told = 0))
    }

    @Test fun theSameOrAnOlderVersionIsNotToldAbout() {
        assertFalse(shouldTell(offered = 10, installed = 10, told = 0))
        assertFalse(shouldTell(offered = 10, installed = 11, told = 0))
        assertFalse(shouldTell(offered = 0, installed = 0, told = 0))      // (the server has none to offer)
    }

    @Test fun aVersionIsToldAboutOnlyOnce() {
        assertFalse(shouldTell(offered = 10, installed = 9, told = 10))
        assertTrue(shouldTell(offered = 11, installed = 9, told = 10))     // (a newer one since: told again)
    }

    private fun temp(bytes: ByteArray) = File.createTempFile("stormamp-watch", ".apk").apply { deleteOnExit(); writeBytes(bytes) }

    @Test fun anApkWithTheRightSizeAndHashMatches() {
        val f = temp("hello".toByteArray())
        val sum = "2cf24dba5fb0a30e26e83b2ac5b9e29e1b161e5c1fa7425e73043362938b9824"
        assertTrue(apkMatches(f, 5, sum))
        assertTrue(apkMatches(f, 5, sum.uppercase()))
        f.delete()
    }

    @Test fun anApkWithTheWrongSizeOrHashDoesNotMatch() {
        val f = temp("hello".toByteArray())
        val sum = "2cf24dba5fb0a30e26e83b2ac5b9e29e1b161e5c1fa7425e73043362938b9824"
        assertFalse(apkMatches(f, 6, sum))
        assertFalse(apkMatches(f, 5, sum.replaceFirst('2', '3')))
        assertFalse(apkMatches(f, 5, ""))                                 // (the server said no hash)
        f.delete()
    }

    @Test fun aBigApkIsHashedWhole() {
        val bytes = ByteArray(200_000) { (it * 31 % 251).toByte() }       // (over three of its 64 KB reads)
        val f = temp(bytes)
        val sum = MessageDigest.getInstance("SHA-256").digest(bytes).joinToString("") { "%02x".format(it) }
        assertTrue(apkMatches(f, bytes.size.toLong(), sum))
        val cut = MessageDigest.getInstance("SHA-256").digest(bytes.copyOf(65_536)).joinToString("") { "%02x".format(it) }
        assertFalse(apkMatches(f, bytes.size.toLong(), cut))
        f.delete()
    }

    @Test fun theSettingsRowSaysWhatsHappening() {
        assertEquals(Triple("Check for Updates", "Version 1.261127.0900", false), updateRow("idle", "", "1.261127.0900"))
        assertEquals(Triple("Check for Updates", "Asking StormAmp…", false), updateRow("checking", "", "1.0"))
        assertEquals(Triple("Check for Updates", "Up to date: version 1.0", false), updateRow("latest", "", "1.0"))
        assertEquals(Triple("Update the Watch App", "Version 1.2 is ready: tap to install", true), updateRow("available", "1.2", "1.0"))
        assertEquals(Triple("Update the Watch App", "Getting version 1.2…", false), updateRow("downloading", "1.2", "1.0"))
        assertEquals(Triple("Update the Watch App", "Tap Update on the watch's question", true), updateRow("waiting", "1.2", "1.0"))
        assertEquals(Triple("Update the Watch App", "Allow StormAmp to install apps, then tap here again", true), updateRow("allow", "", "1.0"))
        assertEquals(Triple("Check for Updates", "Can't reach StormAmp from the watch", false), updateRow("error", "Can't reach StormAmp from the watch", "1.0"))
    }

    @Test fun theSettingsRowsTitlesAreTitleCase() {
        for (p in listOf("idle", "checking", "latest", "available", "downloading", "waiting", "allow", "error")) {
            val t = updateRow(p, "x", "1.0").first
            assertTrue("$p: $t", t.split(' ').all { w -> w in setOf("for", "the") || w[0].isUpperCase() })
        }
    }
}
