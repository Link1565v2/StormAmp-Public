package io.github.stormamp

import android.content.Context
import android.content.pm.ApplicationInfo
import android.content.pm.PackageManager
import android.os.Build
import android.os.Process
import android.util.Log

/**
 * Which other apps may use StormAmp's player and library (PlaybackService's media session:
 * play, skip, browse, search, ♥) and its covers (ArtProvider). Not any app on the phone: only
 * the phone's own parts (the notification and lock screen, Bluetooth, the car's Android
 * Auto, the Assistant, a watch) and StormAmp itself. Every app the phone came with counts (they
 * can't be swapped for another app), and a few Google apps that may have been installed from
 * the Play Store: Android Auto on phones from before Android 10, a watch's companion app.
 * One turned away is logged (tag StormAmpCallers), once each.
 *
 * (audit 2026-11-20) A name alone isn't taken on trust: when Android says which app is asking (its
 * uid), the name must be one of that app's, so another app can't call itself Android Auto; and one of
 * the Google names must also be the real thing - an app the phone came with, one from the Play Store,
 * or one signed like Google Play services. When the uid isn't known (some older Androids), it's as before.
 *
 * (audit 2026-11-30, 18) When Android gives a uid but won't say which app it is, the name can't be checked
 * against it. That used to count as "yes, it's that app" for every name, StormAmp's own too. Now a caller
 * using StormAmp's own name is turned away then: StormAmp itself never needs its name, it has its own uid.
 * Every other name is treated exactly as before, the Google ones too (still to be the real thing): with
 * StormAmp in a work profile or Secure Folder, Android Auto calls from the phone's main user, whose apps
 * Android won't name from in here, and the car must not be locked out. (An ordinary app in another user can't
 * reach this player at all without a permission only the phone's own parts have.)
 */
object Callers {
    private const val TAG = "StormAmpCallers"
    private val GOOGLE = setOf(
        "com.google.android.projection.gearhead",          // Android Auto
        "com.google.android.googlequicksearchbox",         // the Assistant
        "com.google.android.carassistant",
        "com.google.android.wearable.app",                 // Wear OS's companion app
        "com.google.android.apps.wear.companion",
        "com.google.android.apps.automotive.templates.host",
    )
    private const val PLAY_STORE = "com.android.vending"
    private const val PLAY_SERVICES = "com.google.android.gms"
    // (Android before 9 doesn't say which app a media controller is: its own controllers,
    // e.g. a Bluetooth headset's buttons, come as this, with no uid. Let in, or they'd stop working there.
    // Only with no uid (2026-11-21): the media library gives this name, uid -1, to a controller Android
    // didn't name - and never otherwise (media3 1.10.1 MediaSessionCompat's callback). An app connecting the
    // newer way says its own name while Android says its uid (MediaSessionStub.connect), so one calling
    // itself this was let in whatever it was. From Android 9 the phone's own controllers come under their
    // real names and uids, and are let in as system apps.)
    private const val UNNAMED = "android.media.session.MediaController"
    private val refused = java.util.Collections.newSetFromMap(java.util.concurrent.ConcurrentHashMap<String, Boolean>())

    /** May this app (by package; `uid` if known; `trusted`: Android says it may control media)? */
    fun allowed(c: Context, pkg: String?, uid: Int = -1, trusted: Boolean = false): Boolean {
        val ok = rule(pkg, uid, trusted, Process.myUid(), c.packageName,
            names = { u ->
                (try { c.packageManager.getPackagesForUid(u) } catch (e: Exception) { null })?.toList()
                    .also { if (it == null && refused.add("unknown/$u")) Log.i(TAG, "Can't tell which app uid $u is (said to be $pkg)") }
            },
            system = { system(c, it) }, google = { google(c, it) })
        if (!ok && refused.add("${pkg ?: "?"}/$uid")) {
            Log.i(TAG, "Turned away ${pkg ?: "an unnamed app"} (uid $uid)")
            // (to the server's log too, 2026-12-01: Android Auto dropped StormAmp from the car, and the phone's
            // own log is gone by the time anyone looks - this says whether StormAmp was the one saying no)
            PlayLog.add("turned away: ${pkg ?: "an unnamed app"} (uid $uid, trusted $trusted)")
        }
        return ok
    }

    /**
     * The rule itself, apart from Android so it can be tested (CallersRuleTest). `names`: the apps Android says
     * have that uid, or null when it won't say; `system`: an app the phone came with; `google`: shown to be Google's.
     *
     * Let in without looking at the name: a controller Android says may control media (`trusted`: the notification
     * and lock screen, Bluetooth, Android Auto and a watch's companion app are, by the permission or the
     * notification access they hold), StormAmp's own uid (its notification, its own screens), the system's uid,
     * and the unnamed controller of Androids before 9 (no uid).
     *
     * Otherwise by name. With a uid, the name must be one of that uid's apps. When Android won't say whose the
     * uid is, it's as it always was - a name that came with the phone, or a Google name that's the real thing -
     * but for StormAmp's own name, which nothing then shows the caller to be (and StormAmp never needs: its uid
     * is its own).
     */
    internal fun rule(pkg: String?, uid: Int, trusted: Boolean, myUid: Int, self: String,
                      names: (Int) -> List<String>?, system: (String) -> Boolean, google: (String) -> Boolean): Boolean {
        if (trusted || uid == myUid || uid == SYSTEM_UID || (pkg == UNNAMED && uid < 0)) return true
        if (pkg == null) return false
        if (uid < 0) return pkg == self || system(pkg) || pkg in GOOGLE     // (no uid to check against: as before)
        val owners = names(uid)
            ?: return pkg != self && (system(pkg) || (pkg in GOOGLE && google(pkg)))   // (Android won't say whose uid it is)
        if (pkg !in owners) return false                                   // (calling itself another app)
        return pkg == self || system(pkg) || (pkg in GOOGLE && google(pkg))
    }
    /** Process.SYSTEM_UID (written out: the rule is tested with no Android about). */
    private const val SYSTEM_UID = 1000

    private fun system(c: Context, pkg: String): Boolean = try {
        val f = c.packageManager.getApplicationInfo(pkg, 0).flags
        f and (ApplicationInfo.FLAG_SYSTEM or ApplicationInfo.FLAG_UPDATED_SYSTEM_APP) != 0
    } catch (e: Exception) { false }   // (not one it can see: not one that came with the phone)

    /** One of the Google names that didn't come with the phone: from the Play Store, or signed as Play services is. */
    private fun google(c: Context, pkg: String): Boolean {
        val pm = c.packageManager
        val installer = try {
            if (Build.VERSION.SDK_INT >= 30) pm.getInstallSourceInfo(pkg).installingPackageName
            else @Suppress("DEPRECATION") pm.getInstallerPackageName(pkg)
        } catch (e: Exception) { null }
        if (installer == PLAY_STORE) return true
        return try { pm.checkSignatures(pkg, PLAY_SERVICES) == PackageManager.SIGNATURE_MATCH } catch (e: Exception) { false }
    }
}
