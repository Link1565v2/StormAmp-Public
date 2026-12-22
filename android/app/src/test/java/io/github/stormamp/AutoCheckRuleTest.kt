package io.github.stormamp

import io.github.stormamp.AutoCheckRule.Ask
import io.github.stormamp.AutoCheckRule.Done
import io.github.stormamp.AutoCheckRule.State
import org.junit.Assert.assertEquals
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Test

/**
 * The Android Auto check's rule (AutoCheckRule.kt, 2026-11-30): a plain JVM test with made-up drives, no phone or car.
 * When a car connects and Android Auto doesn't connect to StormAmp, is the person told, and which warning?
 */
class AutoCheckRuleTest {
    private val grace = AutoCheckRule.GRACE_MS
    private val hour = 3600_000L
    private val v = 1_000L                        // Android Auto's version

    /** A drive starting at `at`, with Android Auto connecting to StormAmp `bindAfter` ms in (null: never). Returns the
     *  state after the drive's check, and what it said. */
    private fun drive(s: State, at: Long, bindAfter: Long?, alreadyOn: Boolean = false, version: Long = v): Pair<State, Done?> {
        var st = AutoCheckRule.startDrive(s, at, alreadyOn) ?: return s to null
        var t = 0L
        while (t <= grace + 10_000) {
            if (bindAfter != null && t >= bindAfter && st.boundAt < st.driveStart.coerceAtLeast(1)) st = AutoCheckRule.bound(st, at + t)
            val d = AutoCheckRule.decide(st, t, version)
            if (d != null) return AutoCheckRule.decided(st, at + t, d is Done.Warn) to d
            t += 5_000
        }
        error("never decided")
    }

    @Test fun pickedUpPromptlyIsQuiet() {
        val (_, d) = drive(State(), 10 * hour, bindAfter = 5_000)
        assertEquals(Done.Quiet, d)
    }

    @Test fun neverConnectedBeforeWarnsTheNewKind() {
        val (s, d) = drive(State(), 10 * hour, bindAfter = null)
        assertEquals(Done.Warn(Ask.NEVER), d)
        assertTrue(s.standing)
    }

    @Test fun waitsTheWholeGraceBeforeSaying() {
        val s = AutoCheckRule.startDrive(State(), 10 * hour, false)!!
        assertNull(AutoCheckRule.decide(s, grace - 1, v))
        assertEquals(Done.Warn(Ask.NEVER), AutoCheckRule.decide(s, grace, v))
    }

    @Test fun slowWirelessBindJustInsideTheGraceIsQuiet() {
        val (_, d) = drive(State(), 10 * hour, bindAfter = grace - 5_000)
        assertEquals(Done.Quiet, d)
    }

    @Test fun workedLastDriveButNotThisOneWarnsLost() {
        val (s1, _) = drive(State(), 10 * hour, bindAfter = 3_000)
        val (_, d) = drive(s1, 20 * hour, bindAfter = null)
        assertEquals(Done.Warn(Ask.LOST), d)
    }

    @Test fun somethingElsePlayedLastDriveSoNothingIsExpected() {
        // (Android Auto only connects to the app it last played: after a drive where it didn't connect to StormAmp and
        // nothing is standing (dismissed, or that drive's check never ran), the next one says nothing)
        val before = State(boundAt = 5 * hour, driveStart = 20 * hour, decidedAt = 20 * hour + grace, standing = false)
        val (_, d) = drive(before, 30 * hour, bindAfter = null)
        assertEquals(Done.Quiet, d)
    }

    @Test fun remindMeLaterAsksAgainNextDrive() {
        val (s1, _) = drive(State(), 10 * hour, bindAfter = 3_000)
        val (s2, _) = drive(s1, 20 * hour, bindAfter = null)          // warned; Remind Me Later leaves it standing
        val (_, d) = drive(s2, 30 * hour, bindAfter = null)
        assertEquals(Done.Warn(Ask.LOST), d)
    }

    @Test fun pickedUpAgainAnswersTheWarning() {
        val (s1, _) = drive(State(), 10 * hour, bindAfter = 3_000)
        val (s2, _) = drive(s1, 20 * hour, bindAfter = null)
        val s3 = AutoCheckRule.bound(s2, 21 * hour)                      // (fixed mid-drive, or next time)
        assertTrue(!s3.standing)
        val (_, d) = drive(s3, 30 * hour, bindAfter = 4_000)
        assertEquals(Done.Quiet, d)
    }

    @Test fun dismissHoldsForThisAndroidAutoVersionOnly() {
        val (s1, _) = drive(State(), 10 * hour, bindAfter = 3_000)
        val (s2, _) = drive(s1, 20 * hour, bindAfter = null)
        val s3 = AutoCheckRule.dismiss(s2, Ask.LOST, v)
        val (s4, d) = drive(s3.copy(lastDrivePicked = true), 30 * hour, bindAfter = null)
        // (lastDrivePicked is worked out again at the drive's start: here the last drive wasn't picked up)
        assertEquals(Done.Quiet, d)
        // works again, then a new Android Auto (an update can turn Unknown sources off): asked again
        val (s5, _) = drive(s4, 40 * hour, bindAfter = 2_000)
        val (_, same) = drive(AutoCheckRule.dismiss(s5, Ask.LOST, v), 50 * hour, bindAfter = null, version = v)
        assertEquals(Done.Quiet, same)
        val (_, newer) = drive(AutoCheckRule.dismiss(s5, Ask.LOST, v), 50 * hour, bindAfter = null, version = v + 1)
        assertEquals(Done.Warn(Ask.LOST), newer)
    }

    @Test fun dismissingTheNeverWarningIsForGood() {
        val (s1, _) = drive(State(), 10 * hour, bindAfter = null)
        val s2 = AutoCheckRule.dismiss(s1, Ask.NEVER, v)
        val (_, d) = drive(s2, 20 * hour, bindAfter = null, version = v + 5)
        assertEquals(Done.Quiet, d)
    }

    @Test fun settingsSwitchOffIsQuietAndBackOnForgetsDismiss() {
        val (s1, _) = drive(State(), 10 * hour, bindAfter = null)
        val off = AutoCheckRule.setOn(AutoCheckRule.dismiss(s1, Ask.NEVER, v), false)
        assertEquals(Done.Quiet, drive(off, 20 * hour, bindAfter = null).second)
        val on = AutoCheckRule.setOn(off, true)
        assertEquals(Done.Warn(Ask.NEVER), drive(on, 30 * hour, bindAfter = null).second)
    }

    @Test fun anotherBluetoothDeviceMidDriveIsNotANewDrive() {
        // (the watch reconnects 20 min in: Android Auto is already on, and this drive was already checked)
        val (s1, _) = drive(State(), 10 * hour, bindAfter = 3_000)
        assertNull(AutoCheckRule.startDrive(s1, 10 * hour + 20 * 60_000, alreadyOn = true))
    }

    @Test fun alreadyOnAtTheFirstLookCountsAConnectionJustBefore() {
        // (plugged in by cable before the car's Bluetooth connected: Android Auto connected a minute before the check)
        val (s1, _) = drive(State(), 10 * hour, bindAfter = 3_000)
        val s2 = AutoCheckRule.bound(s1, 30 * hour - 60_000)
        val (_, d) = drive(s2, 30 * hour, bindAfter = null, alreadyOn = true)
        assertEquals(Done.Quiet, d)
    }

    // ---- audit 4 Dec 2026, 11: a good drive was warned of

    @Test fun connectingJustBeforeTheCarIsNoticedIsPickedUp() {
        // (the car is looked for every 5 seconds: Android Auto connected to StormAmp a few seconds before the look
        // that saw the car. The drive's start was put after that connection, so it warned at the end of the grace.)
        val (s1, _) = drive(State(), 10 * hour, bindAfter = 3_000)
        val s2 = AutoCheckRule.bound(s1, 20 * hour - 4_000)
        val (s3, d) = drive(s2, 20 * hour, bindAfter = null)
        assertEquals(Done.Quiet, d)
        // ...and with nothing connected before at all (the first drive ever)
        val (_, first) = drive(AutoCheckRule.bound(State(), 10 * hour - 4_000), 10 * hour, bindAfter = null)
        assertEquals(Done.Quiet, first)
        // the drive after it still expects StormAmp: lost then is said
        val (_, next) = drive(s3, 30 * hour, bindAfter = null)
        assertEquals(Done.Warn(Ask.LOST), next)
    }

    @Test fun theMarginIsShort() {
        // (a connection from well before the drive - the last drive's - isn't this drive's)
        val (s1, _) = drive(State(), 10 * hour, bindAfter = 3_000)
        val s2 = AutoCheckRule.bound(s1, 20 * hour - AutoCheckRule.START_MARGIN_MS - 1)
        val (_, d) = drive(s2.copy(driveStart = 19 * hour), 20 * hour, bindAfter = null)
        assertEquals(Done.Warn(Ask.LOST), d)
    }

    /** A drive on which Android Auto shows as connected to StormAmp at every look, with no new connect seen. */
    private fun connectedDrive(s: State, at: Long): Pair<State, Done?> {
        var st = AutoCheckRule.startDrive(s, at, false)!!
        st = AutoCheckRule.look(st, at, connectedNow = true)
        val d = AutoCheckRule.decide(st, 0, v, connectedNow = true)
        return AutoCheckRule.decided(st, at, d is Done.Warn) to d
    }

    @Test fun connectedRightNowIsPickedUp() {
        // (Android Auto kept its connection from the last drive: no new connect on this one)
        val (s1, _) = drive(State(), 10 * hour, bindAfter = 3_000)
        val (s2, d) = connectedDrive(s1, 20 * hour)
        assertEquals(Done.Quiet, d)
        assertTrue(s2.boundAt >= s2.driveStart)
        // on its own too, whatever the state says
        val s = AutoCheckRule.startDrive(s1, 20 * hour, false)!!
        assertEquals(Done.Quiet, AutoCheckRule.decide(s, grace, v, connectedNow = true))
        assertEquals(Done.Warn(Ask.LOST), AutoCheckRule.decide(s, grace, v, connectedNow = false))
        // never connected before, but there now (a long-time user's first drive with the check)
        assertEquals(Done.Quiet, connectedDrive(State(), 10 * hour).second)
    }

    @Test fun connectedRightNowCountsForTheNextDriveToo() {
        // (noted as a connection: a drive after it where StormAmp is gone is still warned of)
        val (s1, _) = connectedDrive(State(), 10 * hour)
        val (s2, _) = connectedDrive(s1, 20 * hour)
        val (_, d) = drive(s2, 30 * hour, bindAfter = null)
        assertEquals(Done.Warn(Ask.LOST), d)
    }

    @Test fun connectedRightNowAnswersAStandingWarning() {
        val (s1, _) = drive(State(), 10 * hour, bindAfter = null)       // warned: standing
        assertTrue(s1.standing)
        assertTrue(!AutoCheckRule.look(s1, 11 * hour, connectedNow = true).standing)
        assertEquals(s1, AutoCheckRule.look(s1, 11 * hour, connectedNow = false))
    }

    @Test fun aCarThatLeavesBeforeTheGraceSaysNothing() {
        // (decide is only asked while the car is still there; the job ends the drive quietly: decided(..., false))
        val s = AutoCheckRule.startDrive(State(), 10 * hour, false)!!
        assertNull(AutoCheckRule.decide(s, 30_000, v))
        assertTrue(!AutoCheckRule.decided(s, 10 * hour + 30_000, false).standing)
    }

    // ---- review 5 Dec 2026, M4: a connection from an earlier drive counted as "connected right now" for good

    /** A drive as the job runs it: "connected right now" worked out from when the connections still showing
     *  as open were made (Android Auto's are never reported closed), with no new connect on this drive. */
    private fun driveWithOpen(s: State, at: Long, connects: List<Long>): Pair<State, Done?> {
        var st = AutoCheckRule.startDrive(s, at, false)!!
        var t = 0L
        while (t <= grace + 10_000) {
            val there = AutoCheckRule.connectedThisDrive(connects, st.driveStart)
            st = AutoCheckRule.look(st, at + t, there)
            val d = AutoCheckRule.decide(st, t, v, connectedNow = there)
            if (d != null) return AutoCheckRule.decided(st, at + t, d is Done.Warn) to d
            t += 5_000
        }
        error("never decided")
    }

    @Test fun aConnectionLeftFromAnEarlierDriveIsNotThisDrives() {
        // (a good drive at 10 h; its connection is never reported closed. At 20 h StormAmp is gone from the car:
        // that was "connected right now" and quiet, and so was every drive after it.)
        val (s1, _) = drive(State(), 10 * hour, bindAfter = 3_000)
        val stale = listOf(10 * hour + 3_000)
        val (s2, d) = driveWithOpen(s1, 20 * hour, stale)
        assertEquals(Done.Warn(Ask.LOST), d)
        assertTrue(s2.standing)
        // ...and it's asked again on the next drive, the old connection still showing
        assertEquals(Done.Warn(Ask.LOST), driveWithOpen(s2, 30 * hour, stale).second)
    }

    @Test fun aConnectionMadeThisDriveStillCounts() {
        val (s1, _) = drive(State(), 10 * hour, bindAfter = 3_000)
        // made a few seconds before the car was noticed (inside the margin), with the old one still showing
        val (s2, d) = driveWithOpen(s1, 20 * hour, listOf(10 * hour + 3_000, 20 * hour - 4_000))
        assertEquals(Done.Quiet, d)
        assertTrue(s2.boundAt >= s2.driveStart)
        // made during the drive
        assertTrue(AutoCheckRule.connectedThisDrive(listOf(20 * hour + 9_000), 20 * hour - AutoCheckRule.START_MARGIN_MS))
        // just outside the margin, none at all, or no drive seen yet: not this drive's
        assertTrue(!AutoCheckRule.connectedThisDrive(listOf(20 * hour - AutoCheckRule.START_MARGIN_MS - 1), 20 * hour - AutoCheckRule.START_MARGIN_MS))
        assertTrue(!AutoCheckRule.connectedThisDrive(emptyList(), 20 * hour))
        assertTrue(!AutoCheckRule.connectedThisDrive(listOf(5 * hour), 0))
    }
}
