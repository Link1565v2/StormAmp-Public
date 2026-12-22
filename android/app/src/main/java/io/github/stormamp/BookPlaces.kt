package io.github.stormamp

import android.content.Context
import org.json.JSONObject
import java.io.IOException

/**
 * Where someone's up to in an audiobook, kept while the player's reports can't reach the
 * server (no connection, or it's away), one per book: the latest. Sent once a report gets
 * through again, each with when it was ("when"), so Audiobookshelf takes it only if it has
 * nothing newer for the book (from another device since: audiobooks.py report). The web
 * screens read them (MainActivity bridge bookPlaces) to resume a downloaded book offline.
 * Used from [Hub]'s one reports thread.
 */
object BookPlaces {
    private val prefs by lazy { Server.app.getSharedPreferences("bookplaces", Context.MODE_PRIVATE) }

    private fun bookOf(rk: String) = Regex("abs-\\d+-(.+)").matchEntire(rk)?.groupValues?.get(1)

    /** A failed report worth keeping: the server out of reach, or Audiobookshelf (503), or
     *  signed out (sent once they've signed in again); not one turned away (a 4xx). */
    fun keepable(e: Throwable) = e is IOException && (e !is HttpError || e.code >= 500)

    fun keep(rk: String, timeMs: Long, durationMs: Long) {
        val book = bookOf(rk) ?: return
        val o = JSONObject().put("rk", rk).put("time", timeMs).put("duration", durationMs).put("when", System.currentTimeMillis())
        prefs.edit().putString(book, o.toString()).apply()
    }

    /** A report for this book got through: what was kept for it is older, so it's done with. */
    fun forget(rk: String) { bookOf(rk)?.let { prefs.edit().remove(it).apply() } }

    /** Those kept, to the server (each with when it was): stops at the first that can't get there. */
    fun flush() {
        for ((book, v) in prefs.all) {
            val o = runCatching { JSONObject(v as String) }.getOrNull()
            if (o != null) {
                val body = JSONObject().put("ratingKey", o.optString("rk")).put("state", "stopped")
                    .put("time", o.optLong("time")).put("duration", o.optLong("duration")).put("when", o.optLong("when"))
                    .put("device", Server.deviceId).put("name", "StormAmp on ${android.os.Build.MODEL}").put("platform", "Android")
                val e = runCatching { Server.post("/api/timeline", body) }.exceptionOrNull()
                if (e != null && keepable(e)) return
            }
            prefs.edit().remove(book).apply()
        }
    }

    /** {ratingKey: {time, when}}, for the web screens. */
    fun json(): String {
        val out = JSONObject()
        for ((_, v) in prefs.all) runCatching {
            val o = JSONObject(v as String)
            out.put(o.getString("rk"), JSONObject().put("time", o.optLong("time")).put("when", o.optLong("when")))
        }
        return out.toString()
    }
}
