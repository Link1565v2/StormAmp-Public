package io.github.stormamp.wear

import android.app.NotificationChannel
import android.app.NotificationManager
import android.app.PendingIntent
import android.content.Context
import android.content.Intent
import android.util.Log
import androidx.core.app.NotificationCompat
import androidx.wear.ongoing.OngoingActivity
import androidx.wear.ongoing.Status
import org.json.JSONObject

/**
 * The phone started playing (WearLibrary.started, after a minute or more without): the watch shows
 * StormAmp's player, as YouTube Music's watch app does. Straight away where Wear OS lets an app open
 * itself; and always StormAmp's icon on the watch face (an "ongoing activity") to tap for it, there
 * until the player's been opened or a while has gone by. Settings in the Library turn it off.
 */
object Popup {
    private const val TAG = "StormAmpWatch"
    private const val NOTE = 0x5A52
    @Volatile var visible = false                            // (the player's on screen: MainActivity)

    fun enabled(c: Context) = c.getSharedPreferences("players", Context.MODE_PRIVATE).getBoolean("popup", true)
    fun setEnabled(c: Context, on: Boolean) { c.getSharedPreferences("players", Context.MODE_PRIVATE).edit().putBoolean("popup", on).apply() }

    fun started(c: Context, o: JSONObject) {
        if (!enabled(c) || visible || Players.onWatch(c)) return
        val open = Intent(c, MainActivity::class.java).addFlags(Intent.FLAG_ACTIVITY_NEW_TASK or Intent.FLAG_ACTIVITY_SINGLE_TOP)
        runCatching { c.startActivity(open) }.onFailure { Log.i(TAG, "Wear OS didn't let the player open itself: $it") }
        val tap = PendingIntent.getActivity(c, 2, open, PendingIntent.FLAG_IMMUTABLE or PendingIntent.FLAG_UPDATE_CURRENT)
        val nm = c.getSystemService(NotificationManager::class.java) ?: return
        nm.createNotificationChannel(NotificationChannel("playing", "Playing on your phone", NotificationManager.IMPORTANCE_LOW))
        val title = o.optString("t").ifEmpty { "Playing on your phone" }
        val b = NotificationCompat.Builder(c, "playing").setSmallIcon(R.drawable.ic_play)
            .setContentTitle(title).setContentText(o.optString("a")).setContentIntent(tap)
            .setOngoing(true).setCategory(NotificationCompat.CATEGORY_TRANSPORT).setTimeoutAfter(15 * 60_000L)
        runCatching {
            OngoingActivity.Builder(c, NOTE, b).setStaticIcon(R.drawable.ic_play).setTouchIntent(tap)
                .setStatus(Status.Builder().addTemplate(title).build()).build().apply(c)
        }
        runCatching { nm.notify(NOTE, b.build()) }.onFailure { Log.w(TAG, "No notification: $it") }
    }

    /** The player's opened: the icon's done its job. */
    fun done(c: Context) { c.getSystemService(NotificationManager::class.java)?.cancel(NOTE) }
}
