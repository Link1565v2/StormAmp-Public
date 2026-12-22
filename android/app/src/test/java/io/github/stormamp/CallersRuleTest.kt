package io.github.stormamp

import org.junit.Assert.assertFalse
import org.junit.Assert.assertTrue
import org.junit.Test

/**
 * Which apps may use StormAmp's player (Callers.rule; audit 2026-11-30, 18): a plain JVM test, no phone.
 * Stand-ins for what Android says: which apps have a uid (or that it won't say), which apps came with the
 * phone, and which Google names are shown to be Google's.
 */
class CallersRuleTest {
    private val me = 10123
    private val self = "io.github.stormamp"
    private val auto = "com.google.android.projection.gearhead"
    private val watch = "com.google.android.wearable.app"
    private val unnamed = "android.media.session.MediaController"

    // uid -> its apps (a uid not here: Android won't say)
    private val owners = mapOf(
        me to listOf(self), 10200 to listOf(auto), 10201 to listOf("com.android.systemui"), 1002 to listOf("com.android.bluetooth"),
        10300 to listOf("com.some.other.app"), 10301 to listOf(watch),
    )
    private val cameWithPhone = setOf("com.android.systemui", "com.android.bluetooth")
    private var realGoogle = setOf(auto, watch)

    private fun ok(pkg: String?, uid: Int, trusted: Boolean = false) = Callers.rule(pkg, uid, trusted, me, self,
        names = { owners[it] }, system = { it in cameWithPhone }, google = { it in realGoogle })

    private fun okWith(pkg: String, uid: Int, cameWithPhone: Boolean, google: Boolean) = Callers.rule(pkg, uid, false, me, self,
        names = { owners[it] }, system = { cameWithPhone }, google = { google })

    @Test fun thePhonesOwnPartsStillComeIn() {
        assertTrue("StormAmp itself, by its uid (its notification, its screens)", ok(self, me))
        assertTrue("the system's uid, whatever it's called", ok("android", 1000))
        assertTrue("a controller Android trusts (the notification, Bluetooth, Android Auto, a watch's app)", ok("com.android.systemui", 10201, trusted = true))
        assertTrue("...even one whose uid Android won't name", ok(auto, 10999, trusted = true))
        assertTrue("the unnamed controller of Androids before 9 (no uid)", ok(unnamed, -1))
        assertTrue("Android Auto, by its name and uid, shown to be Google's", ok(auto, 10200))
        assertTrue("a watch's companion app, the same way", ok(watch, 10301))
        assertTrue("Bluetooth, by its name and uid: it came with the phone", ok("com.android.bluetooth", 1002))
        assertTrue("the notification's app, the same way", ok("com.android.systemui", 10201))
    }

    @Test fun aNameAloneIsNotEnoughWhenAndroidWontSayWhoseUidItIs() {
        // (the bug: "can't tell" counted as "yes, it's that app")
        assertFalse("calling itself StormAmp", ok(self, 10999))
        assertFalse("...whatever else is so: came with the phone, a real Google app", okWith(self, 10999, cameWithPhone = true, google = true))
        assertTrue("StormAmp itself comes by its own uid, not its name", ok(self, me))
        assertFalse("any other app doesn't get in then either, as before", ok("com.some.other.app", 10999))
    }

    @Test fun androidAutoIsLetInAsItAlwaysWas() {
        assertTrue("installed from the Play Store, named by Android", ok(auto, 10200))
        assertTrue("come with the phone, named by Android", okWith(auto, 10200, cameWithPhone = true, google = false))
        // (StormAmp in a work profile or Secure Folder: the car calls from the phone's main user, and Android
        // won't name that uid from in here. Let in before, and still)
        assertTrue("with a uid Android won't name: the real thing", ok(auto, 10999))
        assertTrue("...or come with the phone", okWith(auto, 10999, cameWithPhone = true, google = false))
        assertTrue("the watch's app, the same", ok(watch, 10999))
        assertTrue("Bluetooth, the same: it came with the phone", ok("com.android.bluetooth", 10999))
        assertFalse("a Google name that isn't the real thing, with a uid Android won't name: no, as before",
            okWith(auto, 10999, cameWithPhone = false, google = false))
    }

    @Test fun anAppCallingItselfAnotherIsTurnedAway() {
        assertFalse("another app calling itself StormAmp", ok(self, 10300))
        assertFalse("another app calling itself Android Auto", ok(auto, 10300))
        assertFalse("another app calling itself the notification's", ok("com.android.systemui", 10300))
        assertFalse("another app under its own name", ok("com.some.other.app", 10300))
        assertFalse("the unnamed controller's name with a uid: an app saying so itself", ok(unnamed, 10300))
        assertFalse("no name at all", ok(null, 10300))
    }

    @Test fun aGoogleNameMustBeTheRealThing() {
        realGoogle = emptySet()                       // (an app of that name put on the phone by hand)
        assertFalse(ok(auto, 10200))
        assertTrue("...unless Android trusts it", ok(auto, 10200, trusted = true))
    }

    @Test fun withNoUidAtAllItIsAsBefore() {
        // (older Androids don't say: nothing to check a name against)
        assertTrue(ok(self, -1))
        assertTrue(ok(auto, -1))
        assertTrue(ok("com.android.bluetooth", -1))
        assertFalse(ok("com.some.other.app", -1))
        assertFalse(ok(null, -1))
    }
}
