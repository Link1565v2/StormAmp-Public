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
import org.json.JSONObject

/**
 * New releases from the artists the person follows (app.py /api/follow, follows.py), asked
 * for in the background every few hours (Android's JobScheduler, when there's a connection)
 * and notified: each release once (it keeps when the newest it told of was found), a few
 * together as one. Tapping one opens StormAmp at Library › Following (MainActivity: the page's
 * ppeReleases). The first time, it only notes what's there (no flood of old ones).
 * Someone who may not browse Tidal (403), or isn't signed in, is just not told of anything.
 */
class FollowCheck : JobService() {
    override fun onStartJob(params: JobParameters): Boolean {
        Thread {
            val again = try { check(applicationContext); false }
                catch (e: SignInNeeded) { false } catch (e: HttpError) { false }
                catch (e: Exception) { Log.w(TAG, "Couldn't ask about new releases: $e"); true }
            jobFinished(params, again)
        }.start()
        return true
    }

    override fun onStopJob(params: JobParameters) = true

    companion object {
        private const val TAG = "StormAmpFollow"
        private const val JOB_ID = 7101
        private const val CHANNEL = "releases"
        private const val NOTE_ID = 7200      // (7200 + n: one per release, up to MAX)
        private const val EVERY_MS = 3 * 3600_000L
        private const val MAX = 4             // more than this: one notification for them all
        const val EXTRA = "releases"

        /** From MainActivity, each time it opens: the background check, if it isn't set yet. */
        fun schedule(c: Context) {
            val js = c.getSystemService(JobScheduler::class.java) ?: return
            if (js.getPendingJob(JOB_ID) != null) return
            js.schedule(JobInfo.Builder(JOB_ID, ComponentName(c, FollowCheck::class.java))
                .setRequiredNetworkType(JobInfo.NETWORK_TYPE_ANY)
                .setPeriodic(EVERY_MS)
                .build())
        }

        /** Ask the server, and notify of what's new since last time. */
        fun check(c: Context) {
            Server.init(c)
            if (Server.base.isEmpty()) return
            val d = Server.getObject("/api/follow")
            val prefs = c.getSharedPreferences("follow", Context.MODE_PRIVATE)
            val news = d.optJSONArray("news") ?: return
            val all = (0 until news.length()).map { news.getJSONObject(it) }
            val newest = all.maxOfOrNull { (it.optDouble("found", 0.0) * 1000).toLong() } ?: 0L
            if (!prefs.contains("last")) { prefs.edit().putLong("last", newest).apply(); return }
            val last = prefs.getLong("last", 0L)
            val fresh = all.filter { !it.optBoolean("seen") && (it.optDouble("found", 0.0) * 1000).toLong() > last }
            if (newest > last) prefs.edit().putLong("last", newest).apply()
            if (fresh.isNotEmpty()) notify(c, fresh)
        }

        private fun notify(c: Context, list: List<JSONObject>) {
            if (!Notify.on(c, "releases")) return       // (its switch is off: Settings > Notifications)
            val nm = c.getSystemService(NotificationManager::class.java) ?: return
            if (Build.VERSION.SDK_INT >= 26)
                nm.createNotificationChannel(NotificationChannel(CHANNEL, "New releases", NotificationManager.IMPORTANCE_DEFAULT)
                    .apply { description = "New releases on Tidal and YouTube Music from artists you follow" })
            val open = PendingIntent.getActivity(c, NOTE_ID,
                Intent(c, MainActivity::class.java).putExtra(EXTRA, true).addFlags(Intent.FLAG_ACTIVITY_NEW_TASK or Intent.FLAG_ACTIVITY_CLEAR_TOP),
                PendingIntent.FLAG_UPDATE_CURRENT or PendingIntent.FLAG_IMMUTABLE)
            fun base() = NotificationCompat.Builder(c, CHANNEL)
                .setSmallIcon(R.drawable.ic_new_release)
                .setContentIntent(open).setAutoCancel(true)
                .setCategory(NotificationCompat.CATEGORY_RECOMMENDATION)
            fun kind(r: JSONObject) = when (r.optString("type")) { "SINGLE" -> "single"; "EP" -> "EP"; else -> "album" }
            runCatching {
                if (list.size <= MAX) list.forEachIndexed { i, r ->
                    val svc = if (r.optString("src") == "ytm") "YouTube Music" else "Tidal"
                    // (nowOn: told before from a service they put lower, now on the one they put first - Settings ›
                    // New Releases, follows.py; 2026-12-18)
                    nm.notify(NOTE_ID + i, base()
                        .setContentTitle(if (r.optBoolean("nowOn")) "Now on $svc: ${r.optString("artistName", r.optString("artist"))}"
                            else "New from ${r.optString("artistName", r.optString("artist"))}")
                        .setContentText(if (r.optBoolean("nowOn")) "“${r.optString("title")}”, the ${kind(r)} you heard about, is on $svc now"
                            else "“${r.optString("title")}”, a new ${kind(r)} on $svc")
                        .build())
                } else nm.notify(NOTE_ID, base()
                    .setContentTitle("${list.size} new releases from artists you follow")
                    .setContentText(list.take(3).joinToString(", ") { r -> "${r.optString("artistName")}: ${r.optString("title")}" } + "…")
                    .setStyle(NotificationCompat.InboxStyle().also { s ->
                        list.take(6).forEach { r -> s.addLine("${r.optString("artistName")}: ${r.optString("title")}") }
                    })
                    .build())
            }   // (notifications turned off for StormAmp: nothing to do)
        }
    }
}
