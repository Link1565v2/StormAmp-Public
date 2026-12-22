package io.github.stormamp.wear

import android.app.PendingIntent
import android.content.BroadcastReceiver
import android.content.Context
import android.content.Intent
import android.content.pm.PackageInstaller
import android.net.Uri
import android.os.Build
import android.os.Handler
import android.os.Looper
import android.provider.Settings
import android.util.Log
import org.json.JSONObject
import java.io.File
import java.security.MessageDigest

/**
 * The watch updates itself from StormAmp (2026-11-13): the server offers the newest watch app (/api/app/watch, from
 * `gradlew :wear:publishWearApk`); the watch fetches it with its own sign-in, checks its size and SHA-256, and hands it
 * to Android's package installer, which asks on the watch's screen ("Update this app?"). The first time, Android also
 * asks for StormAmp to be allowed to install apps (Settings › Install unknown apps), which the watch's owner allows.
 *
 * Shown in the Library's Settings: "Check for Updates" (looked at by itself at most every 6 hours while the Library is
 * open). Nothing installs without a tap on the watch. Only a newer version is offered; the signing key must match, as
 * Android insists anyway.
 */
object WatchUpdate {
    private const val TAG = "StormAmpWatchUpdate"
    private const val ACTION = "io.github.stormamp.wear.UPDATE_STATUS"
    private val main = Handler(Looper.getMainLooper())

    /** idle, checking, latest, available, downloading, waiting (the installer's asking), allow (the permission's needed), error */
    @Volatile var phase = "idle"; private set
    @Volatile var detail = ""; private set
    @Volatile private var offer: JSONObject? = null
    @Volatile private var checkedAt = 0L
    var changed: (() -> Unit)? = null
    /** The Library while it's showing: Android's confirmation is started from it (an app in front may start it). */
    var front: android.app.Activity? = null

    private fun set(p: String, d: String = "") { phase = p; detail = d; main.post { changed?.invoke() } }

    fun installedCode(c: Context): Long = runCatching {
        c.packageManager.getPackageInfo(c.packageName, 0).longVersionCode
    }.getOrDefault(0L)
    fun installedName(c: Context): String = runCatching { c.packageManager.getPackageInfo(c.packageName, 0).versionName }.getOrNull() ?: ""

    /** For the Settings row: its title and line, and whether it stands out. */
    fun row(c: Context): Triple<String, String, Boolean> = updateRow(phase, detail, installedName(c))

    /** By itself, while the Library's open: at most every 6 hours, signed in only. */
    fun maybeCheck(c: Context) {
        if (!Account.signedIn(c) || phase in setOf("checking", "downloading", "waiting")) return
        if (System.currentTimeMillis() - checkedAt < 6 * 3600_000L) return
        check(c, quiet = true)
    }

    /** The row's tap: check; or, with a newer one found, install it. */
    fun tap(c: Context) {
        when (phase) {
            "available", "allow" -> install(c)
            "checking", "downloading", "waiting" -> {}
            else -> if (!Account.signedIn(c)) set("error", "Sign in first (Playlists, with your phone)") else check(c, quiet = false)
        }
    }

    /** The update notification's tap (UpdateJob): ask again, and install what's newer straight away (Android still asks). */
    fun checkThenInstall(c: Context) {
        if (phase in setOf("checking", "downloading", "waiting")) return
        if (!Account.signedIn(c)) return set("error", "Sign in first (Playlists, with your phone)")
        check(c, quiet = false) { install(c) }
    }

    private fun check(c: Context, quiet: Boolean, then: (() -> Unit)? = null) {
        val a = c.applicationContext
        set("checking")
        Store.io.execute {
            try {
                val o = JSONObject(Account.get(a, "/api/app/watch"))
                checkedAt = System.currentTimeMillis()
                if (o.optLong("versionCode") > installedCode(a)) { offer = o; set("available", o.optString("versionName")); then?.let { main.post(it) } }
                else { offer = null; set(if (quiet) "idle" else "latest") }
            } catch (e: Throwable) {
                Log.w(TAG, "check failed", e)
                set(if (quiet) "idle" else "error", if (e is NotSignedIn) "Sign in again with your phone" else "Can't reach StormAmp from the watch")
            }
        }
    }

    private fun install(c: Context) {
        val a = c.applicationContext
        val o = offer ?: return check(a, quiet = false)
        if (!a.packageManager.canRequestPackageInstalls()) {
            set("allow")
            val i = Intent(Settings.ACTION_MANAGE_UNKNOWN_APP_SOURCES, Uri.parse("package:" + a.packageName)).addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)
            runCatching { (front ?: a).startActivity(i) }.onFailure { set("error", "This watch has no setting to allow it: install updates from your phone instead") }
            return
        }
        val v = o.optLong("versionCode"); val name = o.optString("versionName")
        set("downloading", name)
        Store.io.execute {
            val (net, cb) = Account.fast(a)
            try {
                val dir = File(a.cacheDir, "update").apply { mkdirs() }
                dir.listFiles()?.forEach { if (it.name != "StormAmpWatch-$v.apk") it.delete() }
                val apk = File(dir, "StormAmpWatch-$v.apk")
                if (!apk.isFile || !matches(apk, o)) {
                    apk.delete()
                    Account.download(a, "/api/app/watch.apk?v=$v", apk, net)
                    if (!matches(apk, o)) { apk.delete(); throw java.io.IOException("The download didn't match StormAmp's copy: try again") }
                }
                val pi = a.packageManager.packageInstaller
                val params = PackageInstaller.SessionParams(PackageInstaller.SessionParams.MODE_FULL_INSTALL).apply {
                    setAppPackageName(a.packageName); setSize(apk.length())
                }
                val id = pi.createSession(params)
                pi.openSession(id).use { s ->
                    s.openWrite("StormAmpWatch.apk", 0, apk.length()).use { out -> apk.inputStream().use { it.copyTo(out, 64 * 1024) }; s.fsync(out) }
                    val back = PendingIntent.getBroadcast(a, id, Intent(a, UpdateReceiver::class.java).setAction(ACTION),
                        PendingIntent.FLAG_UPDATE_CURRENT or (if (Build.VERSION.SDK_INT >= 31) PendingIntent.FLAG_MUTABLE else 0))
                    s.commit(back.intentSender)
                }
                Log.i(TAG, "handed $name to the installer")
            } catch (e: Throwable) {
                Log.w(TAG, "update failed", e)
                set("error", if (e is NotSignedIn) "Sign in again with your phone" else "Couldn't update: " + (e.message ?: e.javaClass.simpleName))
            } finally { Account.release(a, cb) }
        }
    }

    /** The installer's answers (UpdateReceiver). */
    fun status(c: Context, i: Intent) {
        val st = i.getIntExtra(PackageInstaller.EXTRA_STATUS, PackageInstaller.STATUS_FAILURE)
        val msg = i.getStringExtra(PackageInstaller.EXTRA_STATUS_MESSAGE).orEmpty()
        Log.i(TAG, "installer: $st $msg")
        when (st) {
            PackageInstaller.STATUS_PENDING_USER_ACTION -> {
                @Suppress("DEPRECATION")
                val ask = (if (Build.VERSION.SDK_INT >= 33) i.getParcelableExtra(Intent.EXTRA_INTENT, Intent::class.java) else i.getParcelableExtra(Intent.EXTRA_INTENT)) ?: return
                set("waiting", detail)
                val f = front
                runCatching { if (f != null) f.startActivity(ask) else c.startActivity(ask.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)) }
                    .onFailure { Log.w(TAG, "couldn't show the installer's question", it); set("available", detail) }
            }
            PackageInstaller.STATUS_SUCCESS -> { set("latest"); reopen(c) }  // (heard by the new version: the update ended the old one)
            PackageInstaller.STATUS_FAILURE_ABORTED -> set("available", offer?.optString("versionName") ?: detail)
            PackageInstaller.STATUS_FAILURE_CONFLICT, PackageInstaller.STATUS_FAILURE_INCOMPATIBLE ->
                set("error", "Android refused it (signed with a different key?): install it from your phone instead")
            PackageInstaller.STATUS_FAILURE_STORAGE -> set("error", "Not enough room on the watch for the update")
            else -> set("error", "Couldn't update" + if (msg.isNotEmpty()) ": $msg" else "")
        }
    }

    /** After updating, the new version opens again: Android doesn't do it, and may not let an app in the background
     *  start itself, so a notification says it's updated too (tap: opens it; StormAmp opening clears it). */
    private const val NOTE = 7301
    private fun reopen(c: Context) {
        val open = Intent(c, MainActivity::class.java).addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)
        runCatching {
            val nm = c.getSystemService(android.app.NotificationManager::class.java)
            nm.createNotificationChannel(android.app.NotificationChannel("updates", "Updates", android.app.NotificationManager.IMPORTANCE_DEFAULT))
            nm.notify(NOTE, android.app.Notification.Builder(c, "updates").setSmallIcon(android.R.drawable.stat_sys_download_done)
                .setContentTitle("StormAmp updated").setContentText("Version ${installedName(c)}: tap to open").setAutoCancel(true)
                .setContentIntent(PendingIntent.getActivity(c, NOTE, open, PendingIntent.FLAG_IMMUTABLE or PendingIntent.FLAG_UPDATE_CURRENT)).build())
        }.onFailure { Log.w(TAG, "no notification", it) }
        runCatching { c.startActivity(open) }.onFailure { Log.w(TAG, "couldn't reopen", it) }
    }
    fun opened(c: Context) { runCatching { c.getSystemService(android.app.NotificationManager::class.java).cancel(NOTE) } }

    // ---- noticed in the background (2026-11-13): UpdateJob asks the server about twice a day, whenever there's a
    // connection, and a newer version is notified once ("StormAmp update: version X is ready, tap to install").
    private const val JOB_ID = 7303
    private const val ASK_NOTE = 7304
    const val EXTRA = "watchUpdate"

    /** From MainActivity, each time it opens (a job that's already there is kept). */
    fun schedule(c: Context) {
        val js = c.getSystemService(android.app.job.JobScheduler::class.java) ?: return
        if (js.getPendingJob(JOB_ID) != null) return
        js.schedule(android.app.job.JobInfo.Builder(JOB_ID, android.content.ComponentName(c, UpdateJob::class.java))
            .setRequiredNetworkType(android.app.job.JobInfo.NETWORK_TYPE_ANY)
            .setPeriodic(12 * 3600_000L)
            .build())
    }

    /** (off the main thread) */
    fun backgroundCheck(c: Context) {
        if (!Account.signedIn(c)) return
        val o = JSONObject(Account.get(c, "/api/app/watch"))
        val v = o.optLong("versionCode")
        val prefs = c.getSharedPreferences("update", Context.MODE_PRIVATE)
        if (!shouldTell(v, installedCode(c), prefs.getLong("told", 0))) return
        prefs.edit().putLong("told", v).apply()
        val name = o.optString("versionName")
        Log.i(TAG, "telling about $name")
        val nm = c.getSystemService(android.app.NotificationManager::class.java) ?: return
        nm.createNotificationChannel(android.app.NotificationChannel("updates", "Updates", android.app.NotificationManager.IMPORTANCE_DEFAULT))
        val open = Intent(c, LibraryActivity::class.java).putExtra(EXTRA, true).addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)
        runCatching {
            nm.notify(ASK_NOTE, android.app.Notification.Builder(c, "updates").setSmallIcon(android.R.drawable.stat_sys_download)
                .setContentTitle("StormAmp update").setContentText("Version $name is ready: tap to install").setAutoCancel(true)
                .setContentIntent(PendingIntent.getActivity(c, ASK_NOTE, open, PendingIntent.FLAG_IMMUTABLE or PendingIntent.FLAG_UPDATE_CURRENT)).build())
        }
    }
    fun asked(c: Context) { runCatching { c.getSystemService(android.app.NotificationManager::class.java).cancel(ASK_NOTE) } }

    private fun matches(f: File, r: JSONObject): Boolean = apkMatches(f, r.optLong("size"), r.optString("sha256"))
}

// ---- WatchUpdate's rules on their own (no Android in them: WatchUpdateRulesTest)

/** The Settings row for an update phase: its title, its line, and whether it stands out. `mine`: the version installed. */
internal fun updateRow(phase: String, detail: String, mine: String): Triple<String, String, Boolean> = when (phase) {
    "checking" -> Triple("Check for Updates", "Asking StormAmp…", false)
    "latest" -> Triple("Check for Updates", "Up to date: version $mine", false)
    "available" -> Triple("Update the Watch App", "Version $detail is ready: tap to install", true)
    "downloading" -> Triple("Update the Watch App", "Getting version $detail…", false)
    "waiting" -> Triple("Update the Watch App", "Tap Update on the watch's question", true)
    "allow" -> Triple("Update the Watch App", "Allow StormAmp to install apps, then tap here again", true)
    "error" -> Triple("Check for Updates", detail, false)
    else -> Triple("Check for Updates", "Version $mine", false)
}

/** The background check notifies a version only if it's newer than the one installed, and only once (`told`: the last notified). */
internal fun shouldTell(offered: Long, installed: Long, told: Long) = !(offered <= installed || told == offered)

/** A downloaded APK is StormAmp's copy: the size the server gave, and its SHA-256 (any case). */
internal fun apkMatches(f: File, size: Long, sha256: String): Boolean {
    if (f.length() != size) return false
    val md = MessageDigest.getInstance("SHA-256")
    f.inputStream().use { s -> val b = ByteArray(65536); while (true) { val n = s.read(b); if (n < 0) break; md.update(b, 0, n) } }
    return md.digest().joinToString("") { "%02x".format(it) }.equals(sha256, ignoreCase = true)
}

/** WatchUpdate's background check (about twice a day, with a connection). */
class UpdateJob : android.app.job.JobService() {
    override fun onStartJob(p: android.app.job.JobParameters): Boolean {
        Thread {
            val again = try { WatchUpdate.backgroundCheck(applicationContext); false }
                catch (e: NotSignedIn) { false } catch (e: Exception) { Log.w("StormAmpWatchUpdate", "background check: $e"); true }
            jobFinished(p, again)
        }.start()
        return true
    }
    override fun onStopJob(p: android.app.job.JobParameters) = true
}

/** Where the package installer reports back (WatchUpdate's commit). Not exported: only our own PendingIntent reaches it. */
class UpdateReceiver : BroadcastReceiver() {
    override fun onReceive(c: Context, i: Intent) = WatchUpdate.status(c, i)
}
