package io.github.stormamp

import android.Manifest
import android.app.NotificationChannel
import android.app.NotificationManager
import android.app.PendingIntent
import android.app.job.JobInfo
import android.app.job.JobParameters
import android.app.job.JobScheduler
import android.app.job.JobService
import android.bluetooth.BluetoothDevice
import android.content.BroadcastReceiver
import android.content.ComponentName
import android.content.Context
import android.content.Intent
import android.content.pm.PackageManager
import android.net.Uri
import android.os.Build
import android.util.Log
import androidx.core.app.NotificationCompat

/**
 * "Android Auto didn't pick up StormAmp" (2026-11-30). StormAmp isn't from the Play Store, so Android Auto only
 * lists it with Unknown sources on in its developer settings, and an Android Auto update can turn that off, after
 * which StormAmp just isn't in the car. The switch itself can't be read (Android Auto keeps it to itself), so this
 * watches what can be seen: when a car connects, does Android Auto connect to StormAmp's player? When to warn is
 * [AutoCheckRule]'s; this is the phone's side.
 *
 * Woken by Bluetooth connecting ([CarBluetooth]; Android lets an app hear that while it isn't running, with the
 * Nearby devices permission from Android 12), since StormAmp is usually not running when it's been hidden from the
 * car. A short job ([AutoCheckJob]) then asks Android Auto's "is a car connected" provider every few seconds: for up
 * to [AutoCheckRule.WAIT_FOR_CAR_MS] for a car (headphones and watches go no further), then up to
 * [AutoCheckRule.GRACE_MS] for Android Auto to connect. The warning is quiet (no sound or buzz, a glance at most
 * while driving) with Open Instructions (Settings' StormAmp in the Car steps), Remind Me Later (asked again next drive)
 * and Dismiss (not again for this Android Auto version; the "never connected" one, not again). Settings' Check Each
 * Drive turns the whole check off; turned back on, every Dismiss is forgotten.
 */
object AutoCheck {
    private const val TAG = "StormAmpAutoCheck"
    const val AUTO = "com.google.android.projection.gearhead"
    private const val PROVIDER = "content://androidx.car.app.connection"
    private const val STATE = "CarConnectionState"
    private const val PROJECTION = 2
    private const val CHANNEL = "autocheck"
    private const val NOTE_ID = 7004
    const val JOB_ID = 7104
    const val EXTRA = "carHelp"
    const val LATER = "io.github.stormamp.autocheck.LATER"
    const val DISMISS = "io.github.stormamp.autocheck.DISMISS"
    private const val ASK = "ask"

    private fun prefs(c: Context) = c.getSharedPreferences("autocheck", Context.MODE_PRIVATE)

    @Synchronized fun state(c: Context): AutoCheckRule.State = prefs(c).let { p ->
        AutoCheckRule.State(
            on = p.getBoolean("on", true), boundAt = p.getLong("boundAt", 0), lastDrivePicked = p.getBoolean("lastPicked", false),
            driveStart = p.getLong("driveStart", 0), decidedAt = p.getLong("decidedAt", 0), standing = p.getBoolean("standing", false),
            dismissedNever = p.getBoolean("dismissedNever", false), dismissedVersion = p.getLong("dismissedVersion", -1))
    }

    @Synchronized fun update(c: Context, f: (AutoCheckRule.State) -> AutoCheckRule.State?): AutoCheckRule.State? {
        val s = f(state(c)) ?: return null
        prefs(c).edit().putBoolean("on", s.on).putLong("boundAt", s.boundAt).putBoolean("lastPicked", s.lastDrivePicked)
            .putLong("driveStart", s.driveStart).putLong("decidedAt", s.decidedAt).putBoolean("standing", s.standing)
            .putBoolean("dismissedNever", s.dismissedNever).putLong("dismissedVersion", s.dismissedVersion).apply()
        return s
    }

    /** Is Android Auto on this phone at all (its provider)? */
    fun present(c: Context) = runCatching { c.packageManager.resolveContentProvider("androidx.car.app.connection", 0) != null }.getOrDefault(false)

    /** May StormAmp hear Bluetooth connecting (Nearby devices, from Android 12)? */
    fun allowed(c: Context) = Build.VERSION.SDK_INT < 31 ||
        c.checkSelfPermission(Manifest.permission.BLUETOOTH_CONNECT) == PackageManager.PERMISSION_GRANTED

    fun on(c: Context) = state(c).on
    fun setOn(c: Context, on: Boolean) {
        update(c) { AutoCheckRule.setOn(it, on) }
        if (!on) cancel(c)
    }

    /** Android Auto connected to the player (PlaybackService): it's there, so any warning is answered. */
    fun bound(c: Context) {
        update(c) { AutoCheckRule.bound(it, System.currentTimeMillis()) }
        cancel(c)
    }

    /** Bluetooth connected: start a check, unless one's already going. */
    fun start(c: Context) {
        if (!state(c).on || !present(c)) return
        val js = c.getSystemService(JobScheduler::class.java) ?: return
        if (js.getPendingJob(JOB_ID) != null) return
        runCatching {
            js.schedule(JobInfo.Builder(JOB_ID, ComponentName(c, AutoCheckJob::class.java))
                .setOverrideDeadline(0).build())
        }.onFailure { Log.w(TAG, "Couldn't start the check: $it") }
    }

    /** Android Auto connected to a car just now? (False when it can't be asked.) */
    fun inCar(c: Context): Boolean = runCatching {
        c.contentResolver.query(Uri.parse(PROVIDER), arrayOf(STATE), null, null, null)?.use { q ->
            q.moveToFirst() && q.getInt(q.getColumnIndexOrThrow(STATE)) == PROJECTION
        } ?: false
    }.getOrDefault(false)

    fun autoVersion(c: Context): Long = runCatching {
        val pkg = c.packageManager.resolveContentProvider("androidx.car.app.connection", 0)?.packageName ?: AUTO
        val i = c.packageManager.getPackageInfo(pkg, 0)
        if (Build.VERSION.SDK_INT >= 28) i.longVersionCode else @Suppress("DEPRECATION") i.versionCode.toLong()
    }.getOrDefault(0L)

    /** The check itself, on the job's thread. `stopped`: the job was told to stop. */
    fun run(c: Context, stopped: () -> Boolean) {
        val began = System.currentTimeMillis()
        var carSince = 0L
        var first = true
        while (!stopped()) {
            val now = System.currentTimeMillis()
            val car = inCar(c)
            if (car && carSince == 0L) {
                if (update(c) { AutoCheckRule.startDrive(it, now, alreadyOn = first) } == null) return   // (checked already)
                carSince = now
            }
            first = false
            if (carSince == 0L) { if (now - began > AutoCheckRule.WAIT_FOR_CAR_MS) return }   // (not a car)
            else if (!car) { update(c) { AutoCheckRule.decided(it, now, false) }; return }    // (gone before the time was up)
            else {
                val v = autoVersion(c)
                // (audit 4 Dec, 11: connected to StormAmp's player right now counts as picked up - a connection
                // kept from before the drive shows no new connect - and is noted, so the next drive expects it)
                // (review 5 Dec 2026, M4: only a connection made since this drive started - Android Auto's is
                // never reported as ended, so one from an earlier drive showed as "there" on every later one)
                val there = AutoCheckRule.connectedThisDrive(PlaybackService.autoConnects(), state(c).driveStart)
                if (there) { update(c) { AutoCheckRule.look(it, now, true) }; cancel(c) }
                when (val d = AutoCheckRule.decide(state(c), now - carSince, v, connectedNow = there)) {
                    null -> {}
                    AutoCheckRule.Done.Quiet -> { update(c) { AutoCheckRule.decided(it, now, false) }; return }
                    is AutoCheckRule.Done.Warn -> {
                        update(c) { AutoCheckRule.decided(it, now, true) }
                        Log.i(TAG, "Android Auto hasn't connected to StormAmp (${d.ask}, Android Auto $v)")
                        PlayLog.init(c); PlayLog.add("car check: Android Auto hasn't connected after ${(now - carSince) / 1000} s (${d.ask})")
                        notify(c, d.ask)
                        return
                    }
                }
            }
            try { Thread.sleep(5_000) } catch (e: InterruptedException) { return }
        }
    }

    private fun notify(c: Context, ask: AutoCheckRule.Ask) {
        val nm = c.getSystemService(NotificationManager::class.java) ?: return
        if (Build.VERSION.SDK_INT >= 26)
            nm.createNotificationChannel(NotificationChannel(CHANNEL, "Android Auto check", NotificationManager.IMPORTANCE_LOW))
        val flags = PendingIntent.FLAG_UPDATE_CURRENT or PendingIntent.FLAG_IMMUTABLE
        val open = PendingIntent.getActivity(c, NOTE_ID,
            Intent(c, MainActivity::class.java).putExtra(EXTRA, true).addFlags(Intent.FLAG_ACTIVITY_NEW_TASK or Intent.FLAG_ACTIVITY_CLEAR_TOP), flags)
        fun action(a: String, code: Int) = PendingIntent.getBroadcast(c, code,
            Intent(c, AutoCheckAction::class.java).setAction(a).putExtra(ASK, ask.name), flags)
        val (title, text) = when (ask) {
            AutoCheckRule.Ask.NEVER -> "Android Auto hasn't picked up StormAmp yet" to
                "If StormAmp isn't in the car's app list, Unknown sources in Android Auto may be off. Check while parked."
            AutoCheckRule.Ask.LOST -> "Android Auto didn't pick up StormAmp" to
                "Unknown sources in Android Auto may have been turned off. Check while parked."
        }
        val n = NotificationCompat.Builder(c, CHANNEL)
            .setSmallIcon(android.R.drawable.stat_sys_warning)
            .setContentTitle(title).setContentText(text)
            .setStyle(NotificationCompat.BigTextStyle().bigText(text))
            .setPriority(NotificationCompat.PRIORITY_LOW).setSilent(true).setOnlyAlertOnce(true)
            .setContentIntent(open).setAutoCancel(true)
            .addAction(0, "Open Instructions", open)
            .addAction(0, "Remind Me Later", action(LATER, NOTE_ID + 1))
            .addAction(0, "Dismiss", action(DISMISS, NOTE_ID + 2))
            .build()
        runCatching { nm.notify(NOTE_ID, n) }   // (notifications turned off for StormAmp: nothing to do)
    }

    fun cancel(c: Context) { runCatching { c.getSystemService(NotificationManager::class.java)?.cancel(NOTE_ID) } }

    /** The notification's buttons. */
    fun act(c: Context, action: String, ask: String?) {
        cancel(c)
        if (action != DISMISS) return            // (Remind Me Later: still standing, so the next drive asks again)
        val a = runCatching { AutoCheckRule.Ask.valueOf(ask ?: "") }.getOrNull() ?: return
        val v = autoVersion(c)
        update(c) { AutoCheckRule.dismiss(it, a, v) }
    }
}

/** Bluetooth connected to something (maybe the car): the check starts. */
class CarBluetooth : BroadcastReceiver() {
    override fun onReceive(c: Context, i: Intent) {
        if (i.action == BluetoothDevice.ACTION_ACL_CONNECTED) AutoCheck.start(c.applicationContext)
    }
}

/** The notification's Remind Me Later and Dismiss. */
class AutoCheckAction : BroadcastReceiver() {
    override fun onReceive(c: Context, i: Intent) { AutoCheck.act(c.applicationContext, i.action ?: return, i.getStringExtra("ask")) }
}

class AutoCheckJob : JobService() {
    @Volatile private var stop = false
    override fun onStartJob(params: JobParameters): Boolean {
        stop = false
        Thread {
            runCatching { AutoCheck.run(applicationContext) { stop } }.onFailure { Log.w("StormAmpAutoCheck", "Check failed: $it") }
            jobFinished(params, false)
        }.start()
        return true
    }
    override fun onStopJob(params: JobParameters): Boolean { stop = true; return false }
}
