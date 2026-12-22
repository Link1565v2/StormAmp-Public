package io.github.stormamp

import android.app.NotificationChannel
import android.app.NotificationManager
import android.app.PendingIntent
import android.app.job.JobInfo
import android.app.job.JobParameters
import android.app.job.JobScheduler
import android.app.job.JobService
import android.content.ComponentName
import android.content.Context
import android.content.Intent
import android.os.Build
import android.util.Log
import androidx.core.app.NotificationCompat

/**
 * A new version of the app, noticed in the background (2026-11-10): the server
 * (app.py /api/app/android, what `gradlew publishApk` put there) asked every few hours
 * when there's a connection, like FollowCheck's new releases. A newer one than this is
 * notified once. Tapping it opens StormAmp, which asks "Download now?" even if Later
 * was pressed (Updater.asked; player.js updPrompt). Nothing is fetched until then.
 * While the app's open, the page asks itself, so no notification.
 */
class UpdateCheck : JobService() {
    override fun onStartJob(params: JobParameters): Boolean {
        Thread {
            val again = try { check(applicationContext); false }
                catch (e: SignInNeeded) { false } catch (e: HttpError) { false }
                catch (e: Exception) { Log.w(TAG, "Couldn't ask about updates: $e"); true }
            jobFinished(params, again)
        }.start()
        return true
    }

    override fun onStopJob(params: JobParameters) = true

    companion object {
        private const val TAG = "StormAmpUpdate"
        private const val JOB_ID = 7102
        private const val CHANNEL = "updates"          // (Updater's too: "App updates")
        private const val NOTE_ID = 7002
        private const val EVERY_MS = 6 * 3600_000L
        const val EXTRA = "appUpdate"

        /** From MainActivity, each time it opens (not on a TV: that updates itself). */
        fun schedule(c: Context) {
            val js = c.getSystemService(JobScheduler::class.java) ?: return
            if (js.getPendingJob(JOB_ID) != null) return
            js.schedule(JobInfo.Builder(JOB_ID, ComponentName(c, UpdateCheck::class.java))
                .setRequiredNetworkType(JobInfo.NETWORK_TYPE_ANY)
                .setPeriodic(EVERY_MS)
                .build())
        }

        fun check(c: Context) {
            Server.init(c)
            if (Server.base.isEmpty() || Updater.foreground) return
            val r = Server.getObject("/api/app/android")
            val v = r.optLong("versionCode", 0)
            val prefs = c.getSharedPreferences("update", Context.MODE_PRIVATE)
            // (audit 4 Dec, 36: nor when this version's "update ready" notification has been shown - downloaded
            // already, and that one installs it: there were two notifications for one version)
            if (!UpdateRule.tellAvailable(v, Updater.installed(c), prefs.getLong("told", 0), prefs.getLong("notified", 0))) return
            if (!Notify.on(c, "update")) return            // (its switch is off: Settings > Notifications; told once it's on again)
            prefs.edit().putLong("told", v).apply()
            notify(c, r.optString("versionName"))
        }

        /** The "update available" notification taken down (Updater: its "update ready" one is going up instead). */
        fun cancel(c: Context) { runCatching { c.getSystemService(NotificationManager::class.java)?.cancel(NOTE_ID) } }

        private fun notify(c: Context, name: String) {
            val nm = c.getSystemService(NotificationManager::class.java) ?: return
            if (Build.VERSION.SDK_INT >= 26)
                nm.createNotificationChannel(NotificationChannel(CHANNEL, "App updates", NotificationManager.IMPORTANCE_DEFAULT))
            val open = PendingIntent.getActivity(c, NOTE_ID,
                Intent(c, MainActivity::class.java).putExtra(EXTRA, true).addFlags(Intent.FLAG_ACTIVITY_NEW_TASK or Intent.FLAG_ACTIVITY_CLEAR_TOP),
                PendingIntent.FLAG_UPDATE_CURRENT or PendingIntent.FLAG_IMMUTABLE)
            val n = NotificationCompat.Builder(c, CHANNEL)
                .setSmallIcon(android.R.drawable.stat_sys_download)
                .setContentTitle("StormAmp update available")
                .setContentText("Tap to get ${name.ifEmpty { "the new version" }}")
                .setContentIntent(open).setAutoCancel(true).build()
            runCatching { nm.notify(NOTE_ID, n) }   // (notifications turned off for StormAmp: nothing to do)
        }
    }
}
