package io.github.stormamp

import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertTrue
import org.junit.Test

/**
 * The updater's rules (Updater.kt UpdateRule; audit 2026-11-30, 13): a plain JVM test, no phone. What Settings is
 * told while Android has an install waiting for the person's yes, when Android's question is put to them again,
 * which of Android's answers are listened to, and when an install is taken back.
 */
class UpdateRuleTest {
    private val grace = UpdateRule.GRACE_MS
    private fun shown(last: String, hasReady: Boolean = true, asking: Boolean = false, sinceShown: Long? = null, stillWaiting: Boolean = false) =
        UpdateRule.shown(last, hasReady, asking, sinceShown) { stillWaiting }.let { it.state to it.confirm }

    @Test fun theInstallMadeLastIsTheOneListenedTo() {
        // (the updater lets go of any earlier install before it makes a new one, and each answers "aborted")
        assertTrue(UpdateRule.mine(about = 41, now = 41))
        assertFalse("an earlier one, let go", UpdateRule.mine(about = 40, now = 41))
        assertFalse("one let go while the new one is still being made", UpdateRule.mine(about = 40, now = -1))
    }

    @Test fun anAnswerThatDoesNotSayWhichIsTakenAsBefore() {
        assertTrue(UpdateRule.mine(about = -1, now = 41))
        assertTrue(UpdateRule.mine(about = -1, now = -1))
    }

    @Test fun afterTheQuestionIsPutItSaysInstallingForAWhile() {
        // (they may have said yes: the install is still with Android while it goes in. It said "ready" then,
        // with Install Now, and a TV put the question again over it)
        assertEquals("installing" to false, shown("installing", asking = true, sinceShown = 0, stillWaiting = true))
        assertEquals("installing" to false, shown("installing", asking = true, sinceShown = grace - 1, stillWaiting = true))
        assertEquals("...whatever a check in between left it at", "installing" to false, shown("ready", asking = true, sinceShown = 5_000, stillWaiting = true))
    }

    @Test fun withNoAnswerByThenAndAndroidStillWaitingItIsReadyToConfirm() {
        assertEquals("ready" to true, shown("installing", asking = true, sinceShown = grace, stillWaiting = true))
        assertEquals("ready" to true, shown("ready", asking = true, sinceShown = grace * 10, stillWaiting = true))
    }

    @Test fun withAndroidGettingOnWithItItStaysInstalling() {
        assertEquals("installing" to false, shown("installing", asking = true, sinceShown = grace * 3, stillWaiting = false))
    }

    @Test fun confirmIsOnlyEverSaidWithReady() {
        for (last in listOf("idle", "checking", "current", "available", "downloading", "wifi", "ready", "installing", "error"))
            for (hasReady in listOf(false, true)) for (asking in listOf(false, true))
                for (since in listOf<Long?>(null, 0, grace)) for (waiting in listOf(false, true)) {
                    val (state, confirm) = shown(last, hasReady, asking, since, waiting)
                    if (confirm) assertEquals("$last/$hasReady/$asking/$since/$waiting", "ready", state)
                    if (!asking) assertFalse(confirm)
                }
    }

    @Test fun withNothingWaitingOnThePersonItIsAsItWas() {
        assertEquals("ready" to false, shown("idle"))
        assertEquals("ready" to false, shown("error"))
        assertEquals("installing" to false, shown("installing"))
        assertEquals("downloading" to false, shown("downloading"))
        assertEquals("current" to false, shown("current", hasReady = false))
        assertEquals("a check going on is said as it is", "checking" to false, shown("checking", hasReady = false, asking = true, sinceShown = grace, stillWaiting = true))
    }

    @Test fun androidsWordOnAnInstall() {
        assertTrue("still listed, and not being worked on", UpdateRule.stillWaiting(listed = true, active = false))
        assertFalse("being worked on: they said yes", UpdateRule.stillWaiting(listed = true, active = true))
        assertFalse("gone", UpdateRule.stillWaiting(listed = false, active = false))
    }

    @Test fun theQuestionIsNeverPutAgainByItself() {
        // a TV's app coming to the front again and again, the same install waiting: put once
        var shownForThis = false
        var times = 0
        repeat(5) { if (UpdateRule.putAgain(byPerson = false, shownForThis = shownForThis)) { times++; shownForThis = true } }
        assertEquals(1, times)
        assertTrue("the person pressing Install Now: again", UpdateRule.putAgain(byPerson = true, shownForThis = true))
        assertTrue("a new install: once for that one", UpdateRule.putAgain(byPerson = false, shownForThis = false))
    }

    @Test fun anInstallThatFailedBeingHandedOverIsTakenBack() {
        assertTrue("written part way", UpdateRule.takeBack(id = 41, handed = false))
        assertFalse("handed over whole: Android's to finish or fail", UpdateRule.takeBack(id = 41, handed = true))
        assertFalse("never got as far as having one", UpdateRule.takeBack(id = -1, handed = false))
    }

    // ---- audit 4 Dec 2026, 36 and 37

    @Test fun theInstalledVersionsOwnFileIsNotKept() {
        // (it's the server's newest until the next release: by its name alone it stayed all that time)
        assertTrue("installed now", UpdateRule.stale("StormAmp-50.apk", newest = 50, have = 50))
        assertTrue("older than what's installed", UpdateRule.stale("StormAmp-50.apk", newest = 50, have = 51))
        assertFalse("downloaded, waiting to go in", UpdateRule.stale("StormAmp-50.apk", newest = 50, have = 49))
        assertTrue("an older one", UpdateRule.stale("StormAmp-48.apk", newest = 50, have = 49))
        assertTrue("a download cut short", UpdateRule.stale("StormAmp-50.part", newest = 50, have = 49))
    }

    @Test fun oneNotificationForAVersion() {
        assertTrue("a newer one, not told of", UpdateRule.tellAvailable(v = 50, have = 49, told = 48, notified = 48))
        assertFalse("told already", UpdateRule.tellAvailable(v = 50, have = 49, told = 50, notified = 0))
        assertFalse("its 'update ready' notification has been shown", UpdateRule.tellAvailable(v = 50, have = 49, told = 0, notified = 50))
        assertFalse("nothing newer", UpdateRule.tellAvailable(v = 50, have = 50, told = 0, notified = 0))
    }
}
