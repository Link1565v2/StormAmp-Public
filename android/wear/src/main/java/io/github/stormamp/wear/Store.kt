package io.github.stormamp.wear

import android.app.Notification
import android.app.NotificationChannel
import android.app.NotificationManager
import android.app.PendingIntent
import android.app.Service
import android.content.Context
import android.content.Intent
import android.content.pm.ServiceInfo
import android.graphics.Bitmap
import android.graphics.BitmapFactory
import android.os.Build
import android.os.Handler
import android.os.IBinder
import android.os.Looper
import android.os.StatFs
import android.os.SystemClock
import android.util.Log
import org.json.JSONArray
import org.json.JSONObject
import java.io.File
import java.util.concurrent.Executors

/**
 * Music kept on the watch (2026-11-11), to play with the phone left behind: whole playlists, as MP3s
 * (192 kbps: a watch's room is small), with their covers. [lists] is what's kept; [DownloadService]
 * fetches, one playlist after another, over Wi-Fi when the watch can get it.
 */
object Store {
    private const val TAG = "StormAmpWatch"
    const val KBPS = "192"
    /** Room the download service leaves free on the watch. */
    const val SPARE = 150L * 1024 * 1024
    private val main = Handler(Looper.getMainLooper())
    val io = Executors.newSingleThreadExecutor()
    private val listeners = LinkedHashSet<() -> Unit>()
    fun listen(f: () -> Unit) { listeners.add(f) }
    fun unlisten(f: () -> Unit) { listeners.remove(f) }
    fun changed() = main.post { listeners.toList().forEach { it() } }

    fun dir(c: Context) = File(c.filesDir, "music").apply { mkdirs() }
    private fun index(c: Context) = File(dir(c), "lists.json")
    fun file(c: Context, rk: String) = if (aside(c)) null else File(dir(c), "$rk.mp3").takeIf { it.isFile }
    fun cover(c: Context, albumKey: String) = if (aside(c)) null else File(dir(c), "a_$albumKey.jpg").takeIf { it.isFile }

    /** What's kept: [{id, title, tracks: [the server's tracks]}], newest first. None while it's set aside ([aside]). */
    fun lists(c: Context): List<JSONObject> = if (aside(c)) emptyList() else allLists(c)
    @Synchronized private fun allLists(c: Context): List<JSONObject> = runCatching {
        val a = JSONArray(index(c).readText()); (0 until a.length()).map { a.getJSONObject(it) }
    }.getOrDefault(emptyList())

    // ---- music kept from another Plex server (2026-11-20; as the phone's, static/offline.js forServer)
    // A song and a playlist are known by Plex's numbers for them, and another Plex server uses the same numbers for
    // others. The watch notes which server its music came from ("server") and which StormAmp uses now ("serverNow",
    // from /api/session whenever it's reached). While they differ, what's kept is set aside: not listed, not played
    // (a song streams instead), nothing fetched over it, and not deleted - going back to that server has it again.
    // Library > On this watch says so and offers Remove Old Music; nothing new is kept until then.
    private fun prefs(c: Context) = c.getSharedPreferences("store", Context.MODE_PRIVATE)
    fun aside(c: Context): Boolean {
        val from = prefs(c).getString("server", "").orEmpty(); val now = prefs(c).getString("serverNow", "").orEmpty()
        return isAside(from, now)
    }

    /** Ask the server which Plex server it uses now (off the main thread; no answer: as it was). */
    fun checkServer(c: Context, net: android.net.Network? = null) {
        val id = runCatching { JSONObject(Account.get(c, "/api/session", net)).optJSONObject("plex")?.optString("id").orEmpty() }
            .getOrDefault("").takeIf { it.isNotEmpty() && it != "null" } ?: return
        val was = aside(c)
        val e = prefs(c).edit().putString("serverNow", id)
        // (nothing marked yet, or nothing kept: what's here is this server's)
        if (prefs(c).getString("server", "").isNullOrEmpty() || allLists(c).isEmpty()) e.putString("server", id)
        e.apply()
        if (aside(c) != was) changed()
    }

    /** What's set aside, gone for good: the watch's music is this server's from now. */
    fun removeOld(c: Context) {
        io.execute {
            if (!aside(c)) return@execute
            save(c, emptyList())
            dir(c).listFiles()?.forEach { if (it.name != "lists.json") it.delete() }
            prefs(c).edit().putString("server", prefs(c).getString("serverNow", "")).apply()
            changed()
        }
    }

    @Synchronized private fun save(c: Context, l: List<JSONObject>) { index(c).writeText(JSONArray(l).toString()) }

    fun list(c: Context, id: String) = lists(c).firstOrNull { it.optString("id") == id }

    /** How many of a kept list's songs are on the watch. */
    fun have(c: Context, o: JSONObject): Int {
        val t = o.optJSONArray("tracks") ?: return 0
        return (0 until t.length()).count { file(c, t.getJSONObject(it).optString("ratingKey")) != null }
    }

    /** Kept lists with songs still to get (a download cut short: no Wi-Fi, the watch restarted, ...). */
    fun unfinished(c: Context) = lists(c).filter { o -> (o.optJSONArray("tracks")?.length() ?: 0).let { isUnfinished(it) { have(c, o) } } }

    /** A playlist to keep: noted now, fetched by the download service. */
    fun keep(c: Context, id: String, title: String) {
        if (aside(c)) return                                 // (it would go in over the old server's: removed first)
        val l = lists(c).filter { it.optString("id") != id }.toMutableList()
        l.add(0, list(c, id) ?: JSONObject().put("id", id).put("title", title).put("tracks", JSONArray()))
        save(c, l)
        changed()
        DownloadService.start(c)
    }

    /** A playlist off the watch, and its songs (those no other kept playlist has). */
    fun remove(c: Context, id: String) {
        if (aside(c)) return                                 // (all of it then: removeOld)
        val l = lists(c).filter { it.optString("id") != id }
        save(c, l)
        DownloadService.stopping(id)
        io.execute {
            val needed = HashSet<String>()
            for (o in l) o.optJSONArray("tracks")?.let { t ->
                for (i in 0 until t.length()) t.getJSONObject(i).let { needed.add(it.optString("ratingKey")); needed.add("a_" + it.optString("albumKey")) }
            }
            dir(c).listFiles()?.forEach { f -> if (!stillNeeded(f.name, needed)) f.delete() }
            changed()
        }
    }

    /** The newest of a kept list's songs, from the server (the download service, as it starts on it). */
    fun refreshed(c: Context, id: String, title: String, tracks: JSONArray) {
        if (aside(c)) return
        val l = lists(c).map { if (it.optString("id") == id) JSONObject().put("id", id).put("title", title).put("tracks", tracks) else it }
        save(c, l)
        changed()
    }

    fun freeBytes(c: Context) = runCatching { StatFs(c.filesDir.path).availableBytes }.getOrDefault(0L)

    /** About how much room these songs (the server's tracks) take, those not on the watch yet: by their length, at [KBPS]. */
    fun estimate(c: Context, tracks: List<JSONObject>): Long = tracks.sumOf { t ->
        if (file(c, t.optString("ratingKey")) != null) 0L
        else estimateBytes(t.optLong("duration"))
    }

    /** "1.2 GB", "340 MB". */
    fun size(b: Long) = sizeText(b)

    /** Why the last download stopped short (the watch full, the sign-in gone), kept until the next one starts. */
    fun problem(c: Context) = c.getSharedPreferences("store", Context.MODE_PRIVATE).getString("problem", "").orEmpty()
    fun setProblem(c: Context, p: String) { c.getSharedPreferences("store", Context.MODE_PRIVATE).edit().putString("problem", p).apply(); changed() }

    // ---- covers off the server, small, for the lists (kept in the cache folder)
    private val thumbs = object : LinkedHashMap<String, Bitmap>(64, 0.75f, true) {
        override fun removeEldestEntry(e: MutableMap.MutableEntry<String, Bitmap>?) = size > 60
    }
    private val asked = HashSet<String>()
    private val failed = HashMap<String, Long>()               // (main thread) path -> when it failed: not asked again for 10 minutes

    /** A cover by its server path (/api/thumb?...): kept, or fetched (null meanwhile; [changed] once it's here). */
    fun thumb(c: Context, path: String): Bitmap? {
        if (path.isEmpty()) return null
        thumbs[path]?.let { return it }
        failed[path]?.let { if (SystemClock.elapsedRealtime() - it < 10 * 60_000L) return null }
        if (!asked.add(path)) return null
        io.execute {
            val f = File(c.cacheDir, "t_" + path.hashCode().toUInt().toString(16) + ".jpg")
            val b = runCatching {
                if (!f.isFile) f.writeBytes(Account.bytes(c, path))
                BitmapFactory.decodeFile(f.path)
            }.getOrNull()
            main.post {
                asked.remove(path)
                if (b != null) { thumbs[path] = b; failed.remove(path); changed() } else failed[path] = SystemClock.elapsedRealtime()
            }
        }
        return null
    }
}

// ---- Store's rules on their own (no Android in them: StoreRulesTest)

/** Kept music is set aside while it came from another Plex server than the one StormAmp uses now (both known). */
internal fun isAside(from: String, now: String) = from.isNotEmpty() && now.isNotEmpty() && from != now

/** A kept list with songs still to get: none listed yet, or fewer on the watch than it has (`have` only asked when it has some). */
internal fun isUnfinished(total: Int, have: () -> Int) = total == 0 || have() < total

/** A song of the library (a Plex number), which the watch can keep and stream; not Tidal's or the phone's. */
internal fun isLibraryTrack(ratingKey: String) = ratingKey.all(Char::isDigit) && ratingKey.isNotEmpty()

/** A file in the music folder is kept by Store.remove: the index, or a song ("<ratingKey>.mp3") or cover
 *  ("a_<albumKey>.jpg"), finished or ".part", that a kept list still has (`needed`: ratingKeys and "a_" + albumKeys). */
internal fun stillNeeded(name: String, needed: Set<String>): Boolean {
    if (name == "lists.json") return true
    return name.removeSuffix(".part").substringBeforeLast('.') in needed
}

/** About how many bytes a song takes at Store.KBPS, by its length (ms; none known: 4 minutes). */
internal fun estimateBytes(durationMs: Long): Long = (durationMs.takeIf { it > 0 } ?: 240_000L) / 1000 * (Store.KBPS.toLong() * 1000 / 8)

/** "1.2 GB", "340 MB" (never under 1 MB). */
internal fun sizeText(b: Long) = if (b >= 1_000_000_000L) String.format(java.util.Locale.ROOT, "%.1f GB", b / 1e9) else "${(b / 1_000_000L).coerceAtLeast(1)} MB"

/**
 * Fetches the kept playlists' songs, one after another, with its progress in a notification.
 * Started again while it's at work, it goes round once more when done (so a playlist kept
 * meanwhile is never missed), and it only stops for the latest start ([stopSelf] with its id).
 * Stopped short (the watch full, the sign-in gone), it says why in a notification that stays,
 * and in the Library (Store.problem) until the next download.
 */
class DownloadService : Service() {
    companion object {
        private const val TAG = "StormAmpWatch"
        private const val NOTE = 0x5A51
        private const val NOTE_PROBLEM = 0x5A53
        private val lock = Any()
        private var running = false
        private var again = false
        private var lastStart = 0
        @Volatile private var stopId: String? = null
        @Volatile var now: String = ""; private set          // (what it's doing, for the screens)
        fun start(c: Context) {
            val i = Intent(c, DownloadService::class.java)
            if (Build.VERSION.SDK_INT >= 26) c.startForegroundService(i) else c.startService(i)
        }
        fun stopping(id: String) { stopId = id }
        val busy: Boolean get() = synchronized(lock) { running }
    }

    override fun onBind(i: Intent?): IBinder? = null

    override fun onStartCommand(intent: Intent?, flags: Int, startId: Int): Int {
        note("Getting ready…", 0, 0)
        Store.setProblem(this, "")
        getSystemService(NotificationManager::class.java)?.cancel(NOTE_PROBLEM)
        synchronized(lock) {
            lastStart = startId
            again = true
            if (running) return START_NOT_STICKY
            running = true
        }
        Thread {
            try {
                while (true) {
                    synchronized(lock) { again = false }
                    val problem = runCatching { run() }.onFailure { Log.w(TAG, "Downloads: $it") }.getOrDefault("")
                    synchronized(lock) {
                        if (again && problem.isEmpty()) return@synchronized      // (started again meanwhile: once more)
                        running = false
                        now = ""
                        if (problem.isNotEmpty()) told(problem)
                        Store.changed()
                        stopForeground(STOP_FOREGROUND_REMOVE)
                        stopSelf(lastStart)                                     // (not if it's been started since)
                        return@Thread
                    }
                }
            } catch (e: Throwable) {
                Log.w(TAG, "Downloads stopped: $e")
                synchronized(lock) { running = false; now = ""; stopSelf(lastStart) }
                Store.changed()
            }
        }.start()
        return START_NOT_STICKY
    }

    private fun channel(): String {
        getSystemService(NotificationManager::class.java)?.createNotificationChannel(
            NotificationChannel("downloads", "Downloads", NotificationManager.IMPORTANCE_LOW))
        return "downloads"
    }

    private fun openLibrary() = PendingIntent.getActivity(this, 1, Intent(this, LibraryActivity::class.java).putExtra("mode", "watch"),
        PendingIntent.FLAG_IMMUTABLE or PendingIntent.FLAG_UPDATE_CURRENT)

    private fun note(text: String, done: Int, total: Int) {
        val n = Notification.Builder(this, channel()).setSmallIcon(android.R.drawable.stat_sys_download)
            .setContentTitle("StormAmp").setContentText(text).setOngoing(true).setContentIntent(openLibrary())
            .setProgress(total, done, total == 0).build()
        if (Build.VERSION.SDK_INT >= 29) startForeground(NOTE, n, ServiceInfo.FOREGROUND_SERVICE_TYPE_DATA_SYNC)
        else startForeground(NOTE, n)
        now = text; Store.changed()
    }

    /** Why it stopped short: kept for the Library, and a notification that stays. */
    private fun told(problem: String) {
        Store.setProblem(this, problem)
        val n = Notification.Builder(this, channel()).setSmallIcon(android.R.drawable.stat_sys_warning)
            .setContentTitle("StormAmp downloads stopped").setContentText(problem).setStyle(Notification.BigTextStyle().bigText(problem))
            .setAutoCancel(true).setContentIntent(openLibrary()).build()
        runCatching { getSystemService(NotificationManager::class.java)?.notify(NOTE_PROBLEM, n) }
    }

    /** One pass over the kept lists (each song tried up to three times over): "", or why it stopped short. */
    private fun run(): String {
        val (net, cb) = Account.fast(this)
        try {
            Store.checkServer(this, net)                    // (another Plex server now: what's kept is set aside, nothing fetched)
            var round = 0
            while (round++ < 3) {
                var any = false
                for (l in Store.lists(this)) {
                    val id = l.optString("id")
                    stopId = null
                    // the playlist's songs as they are now (only the library's: not Tidal's)
                    val o = try { JSONObject(Account.get(this, "/api/playlists/$id", net)) }
                        catch (e: NotSignedIn) { return SIGNED_OUT }
                        catch (e: Exception) { Log.w(TAG, "Couldn't read playlist $id: $e"); any = true; continue }
                    if (Store.list(this, id) == null) continue      // (removed meanwhile)
                    val items = o.optJSONArray("items") ?: JSONArray()
                    val tracks = JSONArray()
                    for (i in 0 until items.length()) items.getJSONObject(i).let { if (isLibraryTrack(it.optString("ratingKey"))) tracks.put(it) }
                    val title = o.optJSONObject("playlist")?.optString("title") ?: l.optString("title")
                    Store.refreshed(this, id, title, tracks)
                    val n = tracks.length()
                    for (i in 0 until n) {
                        if (stopId == id || Store.list(this, id) == null) break
                        val t = tracks.getJSONObject(i)
                        val rk = t.optString("ratingKey")
                        if (Store.file(this, rk) == null) {
                            if (Store.freeBytes(this) < Store.SPARE) return "The watch is full: some of “$title” isn't on it. Remove a playlist to make room."
                            note("$title: ${i + 1} of $n", i, n)
                            any = true
                            try { Account.download(this, "/api/stream/$rk?fmt=mp3&kbps=${Store.KBPS}&whole=1", File(Store.dir(this), "$rk.mp3"), net) }
                            catch (e: NotSignedIn) { return SIGNED_OUT }
                            catch (e: Exception) { Log.w(TAG, "Couldn't get $rk: $e") }
                        }
                        val ak = t.optString("albumKey")
                        if (ak.isNotEmpty() && Store.cover(this, ak) == null)
                            runCatching { File(Store.dir(this), "a_$ak.jpg").writeBytes(Account.bytes(this, "/api/thumb?a=$ak&s=240", net)) }
                    }
                }
                if (!any) break
            }
            return ""
        } finally { Account.release(this, cb) }
    }

    private val SIGNED_OUT = "The watch's sign-in has ended: sign in again in the Library"
}
