package io.github.stormamp.wear

import androidx.media3.common.Player
import org.junit.Assert.assertEquals
import org.junit.Assert.assertTrue
import org.junit.Test

/**
 * The player as the watch shows it (Link.kt, WatchPlayer.kt, MainActivity.kt, PlayerTile.kt, RecentTile.kt): where the
 * phone's song has got to, the queue's window, Repeat's order, the bezel's volume steps, the artist line while the
 * phone controls another player, covers' ids on the link and the Recent tile's playlists. A plain JVM test.
 */
class PlayerRulesTest {
    @Test fun aPlayingSongHasMovedOnSinceThePhoneSaid() {
        assertEquals(15_000L, positionNow(10_000, 200_000, playing = true, buffering = false, since = 5_000))
    }

    @Test fun aPausedOrBufferingSongHasNotMoved() {
        assertEquals(10_000L, positionNow(10_000, 200_000, playing = false, buffering = false, since = 5_000))
        assertEquals(10_000L, positionNow(10_000, 200_000, playing = true, buffering = true, since = 5_000))
    }

    @Test fun aSongNeverGoesPastItsEnd() {
        assertEquals(200_000L, positionNow(198_000, 200_000, playing = true, buffering = false, since = 5_000))
    }

    @Test fun aSongWithNoLengthIsNotHeldBack() {
        assertEquals(15_000L, positionNow(10_000, 0, playing = true, buffering = false, since = 5_000))
    }

    @Test fun theQueueStarts20BeforeTheSongPlaying() {
        assertEquals(80 to 380, queueWindow(100, 1000))
        assertEquals(0 to 10, queueWindow(5, 10))
        assertEquals(970 to 1000, queueWindow(990, 1000))
    }

    @Test fun theQueueSendsAtMost300() {
        val (from, to) = queueWindow(500, 5000)
        assertEquals(300, to - from)
    }

    @Test fun anEmptyQueueSendsNothing() {
        assertEquals(0 to 0, queueWindow(0, 0))
    }

    @Test fun repeatGoesOffThenAllThenOneThenOff() {
        assertEquals(Player.REPEAT_MODE_ALL, nextRepeat(Player.REPEAT_MODE_OFF))
        assertEquals(Player.REPEAT_MODE_ONE, nextRepeat(Player.REPEAT_MODE_ALL))
        assertEquals(Player.REPEAT_MODE_OFF, nextRepeat(Player.REPEAT_MODE_ONE))
    }

    @Test fun repeatIsNamedAsThePhoneNamesIt() {
        assertEquals("off", repeatName(Player.REPEAT_MODE_OFF))
        assertEquals("all", repeatName(Player.REPEAT_MODE_ALL))
        assertEquals("one", repeatName(Player.REPEAT_MODE_ONE))
    }

    @Test fun aBezelClickIsOneVolumeStep() {
        assertEquals(listOf(1) to 0f, volumeSteps(1f))
        assertEquals(listOf(-1) to 0f, volumeSteps(-1f))
    }

    @Test fun aCrownsSmallTurnsAddUp() {
        val (none, left) = volumeSteps(0.3f)
        assertEquals(emptyList<Int>(), none)
        val (one, rest) = volumeSteps(left + 0.3f)
        assertEquals(listOf(1), one)
        assertEquals(-0.4f, rest, 1e-5f)
    }

    @Test fun aFastTurnIsSeveralSteps() {
        val (up, left) = volumeSteps(2.2f)
        assertEquals(listOf(1, 1), up)
        assertEquals(0.2f, left, 1e-5f)
        assertEquals(listOf(-1, -1, -1), volumeSteps(-3f).first)
        assertEquals(listOf(1) to -0.5f, volumeSteps(0.5f))   // (exactly half: one step up, not up and back down)
    }

    @Test fun theArtistLineLeavesOutTheOtherPlayerShownAbove() {
        assertEquals("Alice", artistShown("Alice · on Kitchen", "Kitchen"))
        assertEquals("", artistShown("on Kitchen", "Kitchen"))            // (a song with no artist)
        assertEquals("Alice", artistShown("Alice", ""))
        assertEquals("Salon Kitchen", artistShown("Salon Kitchen · on Kitchen", "Kitchen"))   // (its own name ends "on Kitchen")
        assertEquals("Salon Kitchen", artistShown("Salon Kitchen", "Kitchen"))
    }

    @Test fun theTileSaysTheOtherPlayerOnce() {
        assertEquals("Alice · on Kitchen", tileArtist("Alice · on Kitchen", "Kitchen"))
        assertEquals("Alice · on Kitchen", tileArtist("Alice", "Kitchen"))
        assertEquals("Alice", tileArtist("Alice", ""))
        assertEquals("on Kitchen", tileArtist("on Kitchen", "Kitchen"))   // (a song with no artist: once, not twice)
    }

    @Test fun aCoversIdIsItsAddressHashedAsThePhoneDoes() {
        // (the phone's WearLibrary.thumbId and WearLink's art id: String.hashCode as an unsigned number, in hex)
        assertEquals("0", thumbId(""))
        assertEquals("17862", thumbId("abc"))
        assertEquals("80000000", thumbId("polygenelubricants"))      // (hashCode Int.MIN_VALUE: never a minus sign)
        val u = "content://media/external/audio/albumart/42"
        assertEquals(u.hashCode().toUInt().toString(16), thumbId(u))
        assertTrue(thumbId(u).all { it in "0123456789abcdef" })
    }

    @Test fun aRecentPlaylistIsKnownByItsPlexNumber() {
        assertEquals("123", Recent.pid("fav:123"))
        assertEquals("45", Recent.pid("shuf:45:extra"))
        assertEquals("77", Recent.pid("plt:77"))
        assertEquals("99", Recent.pid("99"))
    }

    /** The watch's own player only lets in the watch's own parts and StormAmp (WatchCallers; audit 2026-11-27, L25). */
    private class Fake(val apps: Map<Int, List<String>>, val system: Set<String> = emptySet(),
                       val store: Set<String> = emptySet(), val gms: Set<String> = emptySet()) : CallerFacts {
        override val myUid = 10_100
        override val myPackage = "io.github.stormamp.wear"
        override fun packagesFor(uid: Int) = apps[uid]
        override fun isSystem(pkg: String) = pkg in system
        override fun fromPlayStore(pkg: String) = pkg in store
        override fun signedAsPlayServices(pkg: String) = pkg in gms
    }

    @Test fun theWatchPlayerLetsInOnlyItsOwn() {
        val f = Fake(mapOf(10_100 to listOf("io.github.stormamp.wear"), 10_050 to listOf("com.google.android.wearable.media"),
                           10_200 to listOf("com.example.sneaky"), 10_300 to listOf("com.google.android.googlequicksearchbox")),
                     system = setOf("com.google.android.wearable.media"))
        assertTrue(callerAllowed(f, "io.github.stormamp.wear", 10_100, false))                 // (StormAmp itself)
        assertTrue(callerAllowed(f, "com.google.android.wearable.media", 10_050, false))       // (the watch's media controls)
        assertTrue(callerAllowed(f, "anything", 1000, false))                                   // (Android itself)
        assertTrue(callerAllowed(f, "com.example.sneaky", 10_200, true))                        // (Android says it may control media)
        assertTrue(!callerAllowed(f, "com.example.sneaky", 10_200, false))                      // any other app: no
        assertTrue(!callerAllowed(f, "com.google.android.wearable.media", 10_200, false))       // calling itself another: no
        assertTrue(!callerAllowed(f, "io.github.stormamp.wear", 10_200, false))                 // nor StormAmp
        assertTrue(!callerAllowed(f, null, 10_200, false))
        // a Google name: only the real thing (from the Play Store, or signed as Play services)
        assertTrue(!callerAllowed(f, "com.google.android.googlequicksearchbox", 10_300, false))
        assertTrue(callerAllowed(Fake(f.apps, store = setOf("com.google.android.googlequicksearchbox")),
            "com.google.android.googlequicksearchbox", 10_300, false))
        // a controller Android didn't name, with no uid: as on the phone
        assertTrue(callerAllowed(f, "android.media.session.MediaController", -1, false))
        assertTrue(!callerAllowed(f, "android.media.session.MediaController", 10_200, false))
    }
}
