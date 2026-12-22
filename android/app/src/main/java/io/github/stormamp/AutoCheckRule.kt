package io.github.stormamp

/**
 * When to say "Android Auto didn't pick up StormAmp" (AutoCheck, 2026-11-30). Apart from Android so it can be
 * tested with made-up drives (AutoCheckRuleTest).
 *
 * StormAmp can't read Android Auto's "Unknown sources" switch: Android Auto keeps it to itself. What it can see
 * is Android Auto's own "a car is connected" (the provider CarLink reads) and whether Android Auto then connects
 * to StormAmp's player (PlaybackService.onConnect). On a drive where it would be expected to and doesn't within
 * [GRACE], something has hidden StormAmp from the car: Unknown sources turned off, StormAmp unticked in
 * Customise launcher, or Android Auto losing its list of apps. Which of them, it can't tell.
 *
 * Expected when:
 *  - Android Auto has never connected to StormAmp on this phone ([Ask.NEVER]: a new phone, or never set up), or
 *  - it connected on the last drive, or a warning is still standing from an earlier one ([Ask.LOST]).
 * Not expected when it has connected before but not on the last drive: then something else was playing in the
 * car, and Android Auto only connects to the app it last played.
 */
object AutoCheckRule {
    /** How long after the car connects Android Auto has to pick StormAmp up (it's seconds when it works). */
    const val GRACE_MS = 2 * 60_000L
    /** How long after Bluetooth connects to wait for Android Auto to start, before giving up (not a car). */
    const val WAIT_FOR_CAR_MS = 3 * 60_000L
    /** Android Auto already on when the check starts (another Bluetooth device joining mid-drive, or plugged in
     *  first): a check that ended within this long counts as this drive's, so nothing is said twice... */
    const val SAME_DRIVE_MS = 4 * 3600_000L
    /** ...and otherwise the drive is taken to have started this long before, so a connection just before counts. */
    const val LOOK_BACK_MS = 5 * 60_000L
    /** A drive seen starting is taken to have started this long before (audit 4 Dec, 11): the car is looked for
     *  every 5 seconds, so Android Auto can connect to StormAmp a few seconds before the look that notices the
     *  car. With the start put after that connection, a good drive counted as "not picked up" and was warned of. */
    const val START_MARGIN_MS = 30_000L

    enum class Ask { NEVER, LOST }

    /** What's kept between drives (AutoCheck's prefs). Times are wall-clock ms, 0 for never. */
    data class State(
        val on: Boolean = true,              // Settings' Check Each Drive
        val boundAt: Long = 0,               // when Android Auto last connected to StormAmp
        val lastDrivePicked: Boolean = false, // ...and whether that was during the last drive
        val driveStart: Long = 0,            // the current (or last) drive, as this check saw it
        val decidedAt: Long = 0,             // when the last drive's check ended
        val standing: Boolean = false,       // warned, and Android Auto hasn't connected since (asks again next drive)
        val dismissedNever: Boolean = false, // Dismiss on the "never" warning
        val dismissedVersion: Long = -1,     // Dismiss on the "lost" warning: for this Android Auto version
    )

    /** Android Auto connected to StormAmp's player: whatever was standing is answered. */
    fun bound(s: State, now: Long) = s.copy(boundAt = now, standing = false)

    /**
     * Android Auto was seen connected to a car for the first time in this check. `alreadyOn`: it was on at the
     * check's very first look. Returns the new state, or null when this is a drive already checked.
     */
    fun startDrive(s: State, now: Long, alreadyOn: Boolean): State? {
        if (alreadyOn && s.decidedAt > 0 && now - s.decidedAt < SAME_DRIVE_MS && s.decidedAt >= s.driveStart) return null
        val picked = s.driveStart > 0 && s.boundAt >= s.driveStart
        return s.copy(driveStart = now - (if (alreadyOn) LOOK_BACK_MS else START_MARGIN_MS), lastDrivePicked = picked)
    }

    /**
     * A look during the drive. `connectedNow`: Android Auto is connected to StormAmp's player at this moment
     * (audit 4 Dec, 11). That is picked up, as much as a new connection is: one it kept from before the drive
     * (no new connect to see), or made just before the car was noticed. Noted as [bound], so this drive counts
     * as picked up for the next one too.
     * (Review 5 Dec 2026, M4: the caller now says so only for a connection made since this drive started,
     * [connectedThisDrive] - one kept from before can't be told from one that ended without a word.)
     */
    fun look(s: State, now: Long, connectedNow: Boolean) = if (connectedNow) bound(s, now) else s

    /**
     * What "connected right now" may rest on (review 5 Dec 2026, M4). [connects]: when each of Android Auto's
     * connections to the player that still shows as open was made. Android Auto's connection is never
     * reported as ended, so one from an earlier drive stayed "open" for as long as the player's service
     * lived, and every later drive counted as picked up. Only a connection made since this drive started
     * counts ([driveStart] is already put a little before the car was noticed: [START_MARGIN_MS], [LOOK_BACK_MS]).
     */
    fun connectedThisDrive(connects: Collection<Long>, driveStart: Long): Boolean =
        driveStart > 0 && connects.any { it >= driveStart }

    /**
     * Mid-drive: null to keep waiting, else what to warn of (or nothing, [Done.Quiet]). `carFor`: how long
     * Android Auto has been connected to the car in this check. `autoVersion`: Android Auto's versionCode.
     * `connectedNow`: as for [look].
     */
    fun decide(s: State, carFor: Long, autoVersion: Long, connectedNow: Boolean = false): Done? {
        if (!s.on) return Done.Quiet
        if (connectedNow) return Done.Quiet                                              // (it's there right now)
        if (s.boundAt > 0 && s.boundAt >= s.driveStart) return Done.Quiet                // (picked up: all's well)
        if (carFor < GRACE_MS) return null
        val everBound = s.boundAt > 0
        return when {
            !everBound -> if (s.dismissedNever) Done.Quiet else Done.Warn(Ask.NEVER)
            s.lastDrivePicked || s.standing -> if (s.dismissedVersion == autoVersion) Done.Quiet else Done.Warn(Ask.LOST)
            else -> Done.Quiet
        }
    }

    sealed class Done {
        object Quiet : Done()
        data class Warn(val ask: Ask) : Done()
    }

    /** The check for this drive is over (warned or not). */
    fun decided(s: State, now: Long, warned: Boolean) = s.copy(decidedAt = now, standing = s.standing || warned)

    /** Dismiss on a warning. */
    fun dismiss(s: State, ask: Ask, autoVersion: Long) = when (ask) {
        Ask.NEVER -> s.copy(dismissedNever = true, standing = false)
        Ask.LOST -> s.copy(dismissedVersion = autoVersion, standing = false)
    }

    /** Settings' switch. Turned (back) on, every Dismiss is forgotten. */
    fun setOn(s: State, on: Boolean) =
        if (on) s.copy(on = true, dismissedNever = false, dismissedVersion = -1) else s.copy(on = false, standing = false)
}
