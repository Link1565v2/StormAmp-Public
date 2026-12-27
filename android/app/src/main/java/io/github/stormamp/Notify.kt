package io.github.stormamp

import android.app.NotificationChannel
import android.app.NotificationManager
import android.app.PendingIntent
import android.content.Context
import android.content.Intent
import android.os.Build
import android.os.Looper
import android.util.Log
import androidx.core.app.NotificationCompat
import com.google.android.gms.tasks.Tasks
import com.google.firebase.FirebaseApp
import com.google.firebase.FirebaseOptions
import com.google.firebase.messaging.FirebaseMessaging
import com.google.firebase.messaging.FirebaseMessagingService
import com.google.firebase.messaging.RemoteMessage
import org.json.JSONArray
import org.json.JSONObject
import java.util.concurrent.TimeUnit

/**
 * Notifications of the server's jobs (2026-11-11): Tidal downloads, YouTube Music uploads, playlist
 * syncs and backups, Audible downloads, read-along text; each with how far it's got, each with its
 * own switch (Settings > Notifications in the page, [prefs] and [set]; the app-update and new-release
 * notifications' switches are kept here too: UpdateCheck, FollowCheck).
 *
 * Through Google's push (Firebase Cloud Messaging), so nothing runs here until there's news: the
 * server (push.py, app.py notify_watch) sends a blank nudge when one of this person's jobs changes,
 * and the app then asks StormAmp itself for the list (/api/notify) and draws it. No names go through
 * Google. The Firebase project is the server owner's: its details come from the server
 * (/api/push/config) and are kept, so the app is built with none in it; with none set up there,
 * nothing here does anything.
 */
object Notify {
    private const val TAG = "StormAmpNotify"
    /** The server's kinds (push.py KINDS), and what each is called. */
    val KINDS = linkedMapOf(
        "tidarr" to "Tidal downloads", "upload" to "YouTube Music uploads", "sync" to "Playlist syncs",
        "backup" to "Playlist backups", "audible" to "Audible downloads", "readalong" to "Read-along text",
        "tidalpay" to "Pay Back on Tidal", "yearvideo" to "Year videos",
        "aihelper" to "AI Helper")
    /** The app's own, asked for in the background (not pushed). */
    val OWN = linkedMapOf("releases" to "New releases", "update" to "App updates")

    private fun prefs(c: Context) = c.getSharedPreferences("notify", Context.MODE_PRIVATE)

    fun on(c: Context, kind: String) = prefs(c).getBoolean("on_$kind", true)

    /** The switches, for the page: {"kinds": [{id, name, on}], "push": is Google's push set up}. */
    fun prefsJson(c: Context): String {
        val p = prefs(c)
        val allowed = (p.getString("allowed", null) ?: "").split(",").filter { it.isNotEmpty() }
        val list = JSONArray()
        for ((k, name) in KINDS) if (k in allowed) list.put(JSONObject().put("id", k).put("name", name).put("on", on(c, k)))
        for ((k, name) in OWN) list.put(JSONObject().put("id", k).put("name", name).put("on", on(c, k)))
        return JSONObject().put("kinds", list).put("push", p.getString("config", null) != null).toString()
    }

    fun set(c: Context, kind: String, on: Boolean) {
        if (kind !in KINDS && kind !in OWN) return
        prefs(c).edit().putBoolean("on_$kind", on).apply()
        if (kind in KINDS) {
            if (!on) clear(c, kind)
            start(c)                                  // (the server's told which kinds this phone wants)
        }
    }

    /** At the app's start (ArtProvider, before anything else): Firebase, with the details kept from last time. */
    fun init(c: Context) {
        val cfg = prefs(c).getString("config", null) ?: return
        runCatching { firebase(c, JSONObject(cfg)) }.onFailure { Log.w(TAG, "Couldn't start push: $it") }
    }

    /** Firebase with this server's project. Already going with another server's (Saved Servers, or Change
     *  Server): that one's push address is let go, so its server drops this phone at its next nudge, and
     *  Firebase starts again with this one (2026-12-23); before, the old address was handed to the new
     *  server, whose nudges then failed until the app was next started. */
    private fun firebase(c: Context, o: JSONObject) {
        if (FirebaseApp.getApps(c).isNotEmpty()) {
            val now = FirebaseApp.getInstance()
            if (now.options.applicationId == o.getString("appId")) return
            if (Looper.myLooper() != Looper.getMainLooper())
                runCatching { Tasks.await(FirebaseMessaging.getInstance().deleteToken(), 10, TimeUnit.SECONDS) }
                    .onFailure { Log.w(TAG, "Couldn't let go of the last server's push address: $it") }
            now.delete()
            Log.i(TAG, "The server's Firebase project changed: started again with this one")
        }
        FirebaseApp.initializeApp(c, FirebaseOptions.Builder()
            .setProjectId(o.getString("projectId")).setApplicationId(o.getString("appId"))
            .setApiKey(o.getString("apiKey")).setGcmSenderId(o.getString("senderId")).build())
    }

    /** When the app opens, the person changes or a switch does: the server's details, then this phone's
     *  push address to it, with the kinds wanted. Off the main thread; quietly nothing if push isn't set up. */
    fun start(c: Context) {
        val app = c.applicationContext
        Thread {
            try {
                Server.init(app)
                if (Server.base.isEmpty()) return@Thread
                val r = Server.getObject("/api/push/config")
                val kinds = r.optJSONArray("kinds") ?: JSONArray()
                prefs(app).edit().putString("allowed", (0 until kinds.length()).joinToString(",") { kinds.optString(it) }).apply()
                val cfg = r.optJSONObject("config")
                if (cfg == null) { prefs(app).edit().remove("config").apply(); return@Thread }
                prefs(app).edit().putString("config", cfg.toString()).apply()
                firebase(app, cfg)
                FirebaseMessaging.getInstance().token
                    .addOnSuccessListener { t -> Thread { register(app, t) }.start() }
                    .addOnFailureListener { Log.w(TAG, "No push address: $it") }
            } catch (e: SignInNeeded) {
            } catch (e: Exception) { Log.w(TAG, "Couldn't set up push: $e") }
        }.start()
    }

    fun register(c: Context, token: String) {
        try {
            val want = JSONArray(KINDS.keys.filter { on(c, it) })
            Server.post("/api/push/register", JSONObject().put("device", Server.deviceId).put("token", token).put("kinds", want))
        } catch (e: Exception) { Log.w(TAG, "Couldn't register for push: $e") }
    }

    // ---- drawing them
    private fun channel(c: Context, kind: String): String {
        val id = "job_$kind"
        if (Build.VERSION.SDK_INT >= 26)
            c.getSystemService(NotificationManager::class.java)?.createNotificationChannel(
                NotificationChannel(id, KINDS[kind] ?: kind, NotificationManager.IMPORTANCE_DEFAULT))
        return id
    }

    private fun noteId(jobId: String) = 0x5A000000 or (jobId.hashCode() and 0x00FFFFFF)

    private fun clear(c: Context, kind: String) {
        val nm = c.getSystemService(NotificationManager::class.java) ?: return
        val p = prefs(c)
        val live = p.getStringSet("live", emptySet()) ?: emptySet()
        val gone = live.filter { it.substringBefore('|') == kind }
        gone.forEach { nm.cancel(noteId(it.substringAfter('|'))) }
        p.edit().putStringSet("live", live - gone.toSet()).apply()
    }

    /** A nudge came (or the app opened): the person's jobs from StormAmp, drawn. One going: its own
     *  notification, silent, with its bar, there until it ends or goes. One ended: told once. */
    @Synchronized fun refresh(c: Context) {
        val nm = c.getSystemService(NotificationManager::class.java) ?: return
        val jobs = try {
            Server.init(c)
            if (Server.base.isEmpty()) return
            Server.getObject("/api/notify").getJSONArray("jobs")
        } catch (e: Exception) { Log.w(TAG, "Couldn't ask about jobs: $e"); return }
        val p = prefs(c)
        val was = p.getStringSet("live", emptySet()) ?: emptySet()
        val told = (p.getString("told", "") ?: "").split("\n").filter { it.isNotEmpty() }.toMutableList()
        val live = HashSet<String>()
        val open = PendingIntent.getActivity(c, 0x5A01, Intent(c, MainActivity::class.java)
            .addFlags(Intent.FLAG_ACTIVITY_NEW_TASK or Intent.FLAG_ACTIVITY_CLEAR_TOP),
            PendingIntent.FLAG_UPDATE_CURRENT or PendingIntent.FLAG_IMMUTABLE)
        for (i in 0 until jobs.length()) {
            val j = jobs.optJSONObject(i) ?: continue
            val kind = j.optString("kind"); val id = j.optString("id"); val state = j.optString("state")
            if (kind !in KINDS || id.isEmpty() || !on(c, kind)) continue
            val b = NotificationCompat.Builder(c, channel(c, kind))
                .setContentTitle(j.optString("title")).setContentText(j.optString("text"))
                .setStyle(NotificationCompat.BigTextStyle().bigText(j.optString("text")))
                .setContentIntent(open)
            if (state == "running") {
                val total = j.optInt("total"); val done = j.optInt("done")
                b.setSmallIcon(android.R.drawable.stat_sys_download).setOngoing(true).setOnlyAlertOnce(true).setSilent(true)
                    .setProgress(if (total > 0) total else 0, if (total > 0) done.coerceIn(0, total) else 0, total <= 0)
                runCatching { nm.notify(noteId(id), b.build()) }
                live.add("$kind|$id")
            } else if (id !in told) {
                told.add(id)
                nm.cancel(noteId(id.substringBeforeLast(':')))          // (its "going" one, if it's still up)
                b.setSmallIcon(if (state == "failed") android.R.drawable.stat_notify_error else android.R.drawable.stat_sys_download_done)
                    .setAutoCancel(true).setWhen(j.optLong("at") * 1000)
                runCatching { nm.notify(noteId(id), b.build()) }
            }
        }
        for (x in was - live) nm.cancel(noteId(x.substringAfter('|')))  // (gone from the list: stopped, or over)
        p.edit().putStringSet("live", live).putString("told", told.takeLast(200).joinToString("\n")).apply()
    }
}

/** Google's push, arriving: a new address for this phone, or a nudge to ask StormAmp what's changed. */
class PushService : FirebaseMessagingService() {
    override fun onNewToken(token: String) { Thread { Notify.register(applicationContext, token) }.start() }

    override fun onMessageReceived(message: RemoteMessage) {
        if (message.data["t"] == "jobs") Notify.refresh(applicationContext)   // (on Firebase's own thread: it may wait)
    }
}
