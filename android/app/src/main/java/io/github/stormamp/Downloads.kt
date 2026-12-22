package io.github.stormamp

import android.app.Notification
import android.app.NotificationChannel
import android.app.NotificationManager
import android.app.PendingIntent
import android.app.Service
import android.content.Context
import android.content.Intent
import android.content.pm.ServiceInfo
import android.net.ConnectivityManager
import android.net.NetworkCapabilities
import android.os.Build
import android.os.IBinder
import android.os.PowerManager
import androidx.core.app.NotificationCompat
import androidx.core.content.ContextCompat
import org.json.JSONArray
import org.json.JSONObject
import java.io.File
import java.io.FileOutputStream
import java.io.IOException
import java.net.HttpURLConnection
import java.net.URL
import java.util.concurrent.ConcurrentHashMap
import java.util.concurrent.Executors

/**
 * Downloaded tracks, as files the player plays instead of streaming (Hub resolves a track's
 * stream address to its file). The web screens run the downloads (static/offline.js: which
 * playlists, progress, artwork, lyrics) and hand the tracks' audio to fetch here: a whole
 * playlist's at once ([saveAll]), or one at a time ([save]), checking on each with [status].
 *
 * They're fetched one after another by the app itself, in a foreground service
 * ([DownloadService], with a "Downloading songs" notification) holding a wake lock, so they
 * carry on with the screen off or the app in the background (when Android pauses the web
 * screens). A track whose connection drops waits for a connection and carries on from where
 * it stopped (Range), up to [TRIES] times, before it counts as failed.
 *
 * They also hand over the downloaded playlists and albums ([setLists]), so Android Auto can
 * list them without a connection.
 */
object Downloads {
    private val dir: File by lazy { File(Server.app.filesDir, "downloads").apply { mkdirs() } }
    private val exec = Executors.newSingleThreadExecutor()
    private val listsExec = Executors.newSingleThreadExecutor()  // not stuck behind a long download
    /** rk -> "queued", "running", "done:<size>" or "error:<name>:<message>" (name as the web's errors) */
    private val states = ConcurrentHashMap<String, String>()
    /** Cancels, and tracks asked for again after one: [CancelDesk]. Its lock is held wherever a track's
     *  state and its cancel are decided together ([enqueue], and as the downloader ends one it stopped). */
    private val desk = CancelDesk()
    /** Below this much free space, a download stops as "storage full". */
    private const val KEEP_FREE = 500_000_000L
    /** Goes at a track before it counts as failed; between them, waits for a connection. */
    const val TRIES = 6
    /** How long a try waits for a connection to come back. */
    private const val NETWORK_WAIT_MS = 10 * 60_000L
    /** How long a track waits for the server to come back (restarting, the PC off) before it
     *  counts as failed: tries while it can't be reached don't count. */
    private const val SERVER_WAIT_MS = 30 * 60_000L

    // (for the notification: this run of downloads, from when there were none; under runLock,
    // so one handed over just as the last finishes isn't lost from the count)
    private val runLock = Any()
    private var pending = 0
    private var runDone = 0
    private var runTotal = 0
    @Volatile var waitingForNetwork = false; private set
    @Volatile var waitingForServer = false; private set

    // (a song's ratingKey, or an audiobook file's: "abs-<file>-<book>")
    private fun safe(rk: String) = rk.isNotEmpty() && rk.length <= 100 && rk.first().isLetterOrDigit() &&
        rk.all { it.isLetterOrDigit() || it == '-' || it == '_' }
    /** A downloaded track's file, to play: not one set aside as another Plex server's ([setAside]). */
    fun file(rk: String): File? = if (rk in asideNow()) null else kept(rk)
    /** ...whether or not it's set aside (it's still on the phone: not fetched again over it). */
    private fun kept(rk: String): File? = if (safe(rk)) File(dir, rk).takeIf { it.isFile } else null

    // ---- downloads set aside (2026-11-20; static/offline.js forServer)
    // A song is known by Plex's number for it, and another Plex server uses the same numbers for other songs. Once
    // StormAmp is on a different Plex server, the web screens set this phone's downloads aside (not listed, not
    // played, not deleted) and say which here, so the player and Android Auto - which play a downloaded file by
    // its number, whatever the screens show - leave them alone too. Kept in a file: it holds with the screens shut.
    private val asideFile get() = File(dir, "aside.json")
    @Volatile private var aside: Set<String>? = null
    private fun asideNow(): Set<String> = aside ?: runCatching {
        JSONArray(asideFile.readText()).let { a -> (0 until a.length()).map { a.getString(it) }.toSet() }
    }.getOrDefault(emptySet()).also { aside = it }

    /** ["ratingKey", ...] set aside now (none: []), from the web screens whenever it changes. */
    fun setAside(json: String) {
        val a = runCatching { JSONArray(json) }.getOrNull() ?: return
        val now = (0 until a.length()).map { a.optString(it) }.filter { safe(it) }.toSet()
        if (now == asideNow()) return
        aside = now
        listsExec.execute { runCatching { File(dir, "aside.json.tmp").apply { writeText(JSONArray(now.toList()).toString()) }.renameTo(asideFile) } }
    }

    /** Start fetching a track's audio ("original", or an MP3 bitrate: see [mp3Query]); see [status]. */
    fun save(rk: String, quality: String) {
        if (!safe(rk)) { states[rk] = "error:Error:bad track"; return }
        enqueue(rk, quality)
    }

    /** A playlist's tracks (a JSON array of ratingKeys), fetched in that order; see [status] for each. */
    fun saveAll(json: String, quality: String) {
        val a = runCatching { JSONArray(json) }.getOrNull() ?: return
        for (i in 0 until a.length()) save(a.optString(i), quality)
    }

    private fun enqueue(rk: String, quality: String) {
        synchronized(desk) {
            val now = states[rk]
            // (already on its way. Asked for again after a Cancel means it's wanted after all, or it was dropped
            // quietly and never fetched: audit 2026-11-30, 14. CancelDesk says what becomes of the cancel.)
            if (now == "queued" || now == "running") { desk.askedAgain(rk, quality); return }
            // (already here: fetched while the page was away, then asked for again as it carried on)
            kept(rk)?.let { states[rk] = "done:${it.length()}"; return }
            desk.fresh(rk)
            states[rk] = "queued"
        }
        start(rk, quality)
    }

    private fun start(rk: String, quality: String) {
        val first = synchronized(runLock) { runTotal++; pending++ == 0 }
        if (first) DownloadService.start()
        exec.execute {
            try {
                val end = try {
                    if (desk.taken(rk)) throw InterruptedException()
                    states[rk] = "running"
                    DownloadService.update()
                    "done:" + fetchWithRetries(rk, quality)
                } catch (e: InterruptedException) {
                    null
                } catch (e: Full) {
                    "error:QuotaExceededError:storage full"
                } catch (e: Exception) {
                    "error:Error:${e.message ?: e.javaClass.simpleName}"
                }
                synchronized(desk) {
                    // (stopped by a Cancel, and asked for again while it was stopping: back in the queue. Counted
                    // before this one is counted out below, so the run doesn't end in between.)
                    val again = if (end == null) desk.stopped(rk) else null
                    if (again != null) { states[rk] = "queued"; start(rk, again) }
                    else states[rk] = end ?: "error:AbortError:stopped"
                }
            } finally {
                val last = synchronized(runLock) {
                    runDone++
                    if (--pending == 0) { runDone = 0; runTotal = 0; true } else false
                }
                if (last) DownloadService.stop() else DownloadService.update()
            }
        }
    }

    private class Full : IOException()
    /** The home address (Server.home) stopped answering part way: the web one from now on. */
    private class HomeAway : IOException()
    /** The server answered with this status: worth trying again only if it's a passing one. */
    private class Status(val code: Int) : IOException("HTTP $code") {
        val passing get() = code >= 500 || code == 408 || code == 429
    }

    private fun fetchWithRetries(rk: String, quality: String): Long {
        val part = File(dir, "$rk.part")
        part.delete()                               // (a stale one from before: start afresh)
        try {
            var tries = 0
            var awaySince = 0L
            while (true) {
                try {
                    return fetch(rk, quality, part)
                } catch (e: HomeAway) {
                    android.util.Log.i("Downloads", "$rk: the home address didn't answer: at the web one")
                    continue                                // (not counted: straight on at the web address)
                } catch (e: IOException) {
                    if (e is Full || e is SignInNeeded || (e is Status && !e.passing)) throw e
                    waitForNetwork(rk)
                    // the server out of reach (restarting, the PC off): wait for it, not counted
                    if (connected() && !serverUp()) {
                        if (awaySince == 0L) awaySince = System.currentTimeMillis()
                        android.util.Log.i("Downloads", "$rk: the server's out of reach (${e.message}): waiting for it")
                        waitForServer(rk, awaySince + SERVER_WAIT_MS)
                        if (serverUp()) continue
                        throw e
                    }
                    awaySince = 0L
                    if (++tries >= TRIES) throw e
                    android.util.Log.i("Downloads", "$rk: try $tries failed (${e.message}): trying again")
                    pause(rk, minOf(30_000L, 2_000L shl (tries - 1)))
                }
            }
        } finally {
            part.delete()
        }
    }

    private fun connected(): Boolean {
        val cm = Server.app.getSystemService(ConnectivityManager::class.java) ?: return true
        val caps = cm.getNetworkCapabilities(cm.activeNetwork ?: return false) ?: return false
        return caps.hasCapability(NetworkCapabilities.NET_CAPABILITY_INTERNET)
    }

    /** Whether the server answers at all (its status page): a track's failure while it does is
     *  that track's, and counts as a try. */
    private fun serverUp(): Boolean = runCatching {
        val c = URL(Server.direct(Server.base + "/api/status")).openConnection() as HttpURLConnection
        try {
            c.connectTimeout = 5000; c.readTimeout = 8000
            Server.cookie()?.let { c.setRequestProperty("Cookie", it) }
            c.responseCode < 500
        } finally { c.disconnect() }
    }.getOrDefault(false)

    /** Until the server answers again, or `until`. */
    private fun waitForServer(rk: String, until: Long) {
        waitingForServer = true
        DownloadService.update()
        try {
            while (System.currentTimeMillis() < until && !serverUp()) pause(rk, 5_000)
        } finally {
            waitingForServer = false
            DownloadService.update()
        }
    }

    /** Until there's a connection again (or [NETWORK_WAIT_MS]: then it's tried anyway). */
    private fun waitForNetwork(rk: String) {
        val until = System.currentTimeMillis() + NETWORK_WAIT_MS
        if (connected()) return
        waitingForNetwork = true
        DownloadService.update()
        try {
            while (!connected() && System.currentTimeMillis() < until) pause(rk, 2_000)
        } finally {
            waitingForNetwork = false
            DownloadService.update()
        }
    }

    private fun pause(rk: String, ms: Long) {
        val until = System.currentTimeMillis() + ms
        while (System.currentTimeMillis() < until) {
            if (desk.taken(rk)) throw InterruptedException()
            Thread.sleep(minOf(250L, until - System.currentTimeMillis()).coerceAtLeast(1))
        }
    }

    /** One go at it, carrying on from what's already in `part` (if the server does Range). */
    private fun fetch(rk: String, quality: String, part: File): Long {
        if (dir.usableSpace < KEEP_FREE) throw Full()
        val had = part.length()
        val url = Server.direct(Server.streamUrl(rk) + if (quality != "original") "?${mp3Query(quality)}&whole=1" else "")
        val c = URL(url).openConnection() as HttpURLConnection
        try {
            return fetchFrom(c, rk, part, had)
        } catch (e: java.net.ConnectException) { if (Server.failed(url)) throw HomeAway() else throw e }
        catch (e: java.net.NoRouteToHostException) { if (Server.failed(url)) throw HomeAway() else throw e }
        catch (e: java.net.SocketTimeoutException) { if (Server.failed(url)) throw HomeAway() else throw e }
        catch (e: java.net.SocketException) { if (Server.failed(url)) throw HomeAway() else throw e }   // (the Wi-Fi gone mid-way)
        finally {
            c.disconnect()
        }
    }

    private fun fetchFrom(c: HttpURLConnection, rk: String, part: File, had: Long): Long {
        run {
            c.connectTimeout = 15000
            c.readTimeout = 120000  // converting to MP3 takes a few seconds before anything comes
            Server.cookie()?.let { c.setRequestProperty("Cookie", it) }
            c.setRequestProperty("User-Agent", "StormAmp Android")
            // (a download, wanted whole: a song the server converts as it sends has no length to check it by, so
            // the server then sends it in chunks and only ends them properly once the conversion really finished.
            // Cut short, the reading below fails instead of ending as if that were all: audit 2026-11-30, 8.
            // A server from before that takes no notice, and it's as it was.)
            c.setRequestProperty("X-StormAmp-Whole", "1")
            if (had > 0) c.setRequestProperty("Range", "bytes=$had-")
            val code = c.responseCode
            if (code == 401) throw SignInNeeded()
            if (code == 416) { part.delete(); throw IOException("couldn't carry on: starting again") }
            if (code !in 200..299) throw Status(code)
            val resumed = had > 0 && code == 206
            // (carrying on: only from where it stopped, or it would be put together wrong)
            if (resumed && c.getHeaderField("Content-Range")?.startsWith("bytes $had-") == false) {
                part.delete(); throw IOException("carried on from the wrong place: starting again")
            }
            var n = if (resumed) had else 0L
            val expect = if (c.contentLengthLong > 0) c.contentLengthLong + (if (resumed) had else 0L) else -1L
            try {
                c.inputStream.use { inp ->
                    FileOutputStream(part, resumed).use { out ->
                        val buf = ByteArray(64 * 1024)
                        while (true) {
                            val k = inp.read(buf)
                            if (k < 0) break
                            out.write(buf, 0, k)
                            n += k
                            if (desk.taken(rk)) throw InterruptedException()
                            if (n % (16L * 1024 * 1024) < k && dir.usableSpace < KEEP_FREE) throw Full()
                        }
                    }
                }
            } catch (e: IOException) {
                // (no length stated: it's being converted as it's sent, and can't be carried on from part way.
                // What came is thrown away, so the next try asks for it from the start, with no Range)
                if (expect < 0) part.delete()
                throw e
            }
            if (n == 0L) throw IOException("empty file")
            if (expect > 0 && n != expect) throw IOException("cut short ($n of $expect bytes)")
            if (!part.renameTo(File(dir, rk))) throw IOException("couldn't keep the file")
            return n
        }
    }

    /** "running" (or waiting its turn), "done:<size>", "error:<name>:<message>", or "" if never
     *  asked for. Once finished, the answer is given once. */
    fun status(rk: String): String {
        val s = states[rk] ?: return ""
        if (s == "queued") return "running"
        if (s != "running") states.remove(rk)
        return s
    }

    /** [status] for many at once (a JSON array of ratingKeys), in one call from the page rather
     *  than one each: {ratingKey: status} for those no longer running (finished ones given once,
     *  "" for one never asked for). A long playlist's thousands of calls every look held the page up. */
    fun statuses(json: String): String {
        val rks = runCatching { JSONArray(json) }.getOrNull() ?: return "{}"
        val out = JSONObject()
        for (i in 0 until rks.length()) {
            val rk = rks.optString(i)
            val s = status(rk)
            if (s != "running") out.put(rk, s)
        }
        return out.toString()
    }

    fun cancel(rk: String) { val s = states[rk]; if (s == "running" || s == "queued") desk.cancel(rk) }

    /** [cancel] for many (a JSON array of ratingKeys). */
    fun cancelMany(json: String) {
        val rks = runCatching { JSONArray(json) }.getOrNull() ?: return
        for (i in 0 until rks.length()) cancel(rks.optString(i))
    }

    /** All of them (the notification's Stop): each then reports "error:AbortError:stopped". */
    fun cancelAll() { for ((rk, s) in states) if (s == "running" || s == "queued") desk.cancel(rk) }

    fun delete(rk: String) { if (safe(rk)) File(dir, rk).delete() }

    /** The tracks with a file, as a JSON array of ratingKeys. */
    fun saved(): String = JSONArray(files().map { it.name }).toString()

    /** The tracks with a file and their sizes, as a JSON object {ratingKey: bytes}. */
    fun savedSizes(): String = JSONObject().apply { files().forEach { put(it.name, it.length()) } }.toString()

    private fun files() = dir.listFiles()?.filter { it.isFile && safe(it.name) } ?: emptyList()

    fun freeSpace(): Long = (dir.usableSpace - KEEP_FREE).coerceAtLeast(0)

    /** For the notification: (fetched, of how many) in this run of downloads. */
    fun progress(): Pair<Int, Int> = synchronized(runLock) { runDone to runTotal }

    // ---- the downloaded playlists and albums, for Android Auto
    private val listsFile get() = File(dir, "lists.json")

    /** [{id, title, kind, tracks: [track JSON]}], from the web screens whenever they change. */
    fun setLists(json: String) {
        runCatching { JSONArray(json) }.getOrNull() ?: return
        listsExec.execute {
            runCatching { File(dir, "lists.json.tmp").apply { writeText(json) }.renameTo(listsFile) }
            // their covers too, kept beside the songs: a downloaded playlist then has its
            // pictures in the car with no connection at all (ArtProvider.keepFor)
            runCatching { ArtProvider.keepFor(Server.app, lists()) }
        }
    }

    fun lists(): List<JSONObject> = runCatching {
        val a = JSONArray(listsFile.readText())
        (0 until a.length()).map { a.getJSONObject(it) }
    }.getOrDefault(emptyList())
}

/** What to add to a track's stream address for Plex's MP3 of `quality` ("320" … "96"; "mp3",
 *  from before there was a choice, and anything else is "320"). */
fun mp3Query(quality: String): String =
    "fmt=mp3&kbps=" + (if (quality in listOf("320", "256", "192", "128", "96")) quality else "320")

/**
 * Cancels of downloads, and what becomes of one when its track is asked for again (audit 2026-11-30, 14), apart
 * from Android so it can be tested (CancelDeskTest). A cancel is a note the downloader acts on when it next looks
 * ([taken]: before a track's turn, between pieces of it, while it waits to try again). Asked for again:
 *  - before the downloader has looked, the note is torn up: the track just carries on, or takes its turn;
 *  - after it has looked, while the track is stopping (still down as "running"), it's noted to go again: the
 *    downloader puts it back in the queue once it has stopped ([stopped] gives the quality to fetch).
 * Before, the first was dropped quietly when its turn came, and the second reported "stopped".
 */
internal class CancelDesk {
    private val cancelled = HashSet<String>()
    private val stopping = HashSet<String>()
    private val again = HashMap<String, String>()

    @Synchronized fun cancel(rk: String) { cancelled.add(rk) }
    /** The downloader's look: has this track been cancelled? (It then stops it.) */
    @Synchronized fun taken(rk: String): Boolean = cancelled.remove(rk).also { if (it) stopping.add(rk) }
    /** Asked for again while queued or running. */
    @Synchronized fun askedAgain(rk: String, quality: String) { if (rk in stopping) again[rk] = quality else cancelled.remove(rk) }
    /** The downloader has stopped a cancelled track: the quality to fetch it again at, or null to leave it stopped. */
    @Synchronized fun stopped(rk: String): String? { stopping.remove(rk); return again.remove(rk) }
    /** Asked for with nothing of it on its way: nothing left over from before counts. */
    @Synchronized fun fresh(rk: String) { cancelled.remove(rk); again.remove(rk) }
}

/**
 * When a run of downloads has a spare wake lock (DownloadService, where Android wouldn't let the service be a
 * foreground one), apart from Android so its rule can be tested (SpareHoldTest). It's taken only while there's
 * something `left` to fetch: taken after the run had ended, nothing was ever going to let it go, and the phone
 * was kept awake for six hours. And "nothing left? then let it go" (endOfRun) is one step, under the lock taking
 * it is under: a new run that started in the middle of it lost the wake lock it had just taken.
 */
internal class SpareHold<T : Any>(
    private val left: () -> Int, private val take: () -> T?, private val held: (T) -> Boolean, private val letGo: (T) -> Unit,
) {
    private var lock: T? = null
    @Synchronized fun hold() {
        if (lock?.let(held) == true || left() == 0) return
        lock = take()
    }
    /** A run's last track is done (and no service is running to finish). */
    @Synchronized fun endOfRun() { if (left() == 0) drop() }
    @Synchronized fun drop() {
        lock?.let { if (held(it)) letGo(it) }
        lock = null
    }
}

/**
 * Keeps the app going while [Downloads] has tracks to fetch: a foreground service (so Android
 * lets it use the network with the screen off or the app in the background) with a
 * notification saying how far it's got, and a wake lock. Stops when they're all done.
 */
class DownloadService : Service() {
    companion object {
        private const val CHANNEL = "downloads"
        private const val NOTE_ID = 4721
        private const val CHECK_MS = 3000L
        const val STOP = "io.github.stormamp.STOP_DOWNLOADS"
        @Volatile private var running: DownloadService? = null

        fun start() {
            val c = Server.app
            // (Android may refuse while the app's in the background: they still download, as before, now with a wake
            // lock of their own so the phone doesn't sleep part way: audit 2026-11-27, L25)
            runCatching { ContextCompat.startForegroundService(c, Intent(c, DownloadService::class.java)) }
                .onFailure { android.util.Log.w("Downloads", "no foreground service: ${it.message}"); holdSpare() }
        }

        // The wake lock a run has when Android wouldn't start the service (or let it be a foreground one): held
        // until the run ends (stop) or the service gets going after all, at most as long as the service's own.
        // (Only while something's still to fetch, and let go in step with that: SpareHold says why.)
        private val spare = SpareHold<PowerManager.WakeLock>(
            left = { Downloads.progress().second },
            take = {
                runCatching {
                    Server.app.getSystemService(PowerManager::class.java)?.newWakeLock(PowerManager.PARTIAL_WAKE_LOCK, "StormAmp:downloads-spare")
                        ?.apply { setReferenceCounted(false); acquire(6 * 3600_000L) }
                }.getOrNull()
            },
            held = { it.isHeld }, letGo = { it.release() },
        )
        private fun holdSpare() = spare.hold()
        private fun dropSpare() = spare.drop()

        // (at most twice a second: it was every track's start and end, on the main thread the
        // page draws on too, and Android drops most of a flood of them anyway)
        @Volatile private var showing = false
        fun update() {
            val s = running ?: return
            if (showing) return
            showing = true
            s.main.postDelayed({ showing = false; s.show() }, 500)
        }

        fun stop() {
            val s = running
            if (s != null) s.main.post { s.finish() }
            // (no service running: nothing to finish but the spare wake lock, once nothing's left to fetch)
            else spare.endOfRun()
        }
    }

    private val main by lazy { android.os.Handler(mainLooper) }
    private var wake: PowerManager.WakeLock? = null

    override fun onBind(intent: Intent?): IBinder? = null

    override fun onCreate() {
        super.onCreate()
        Server.init(this)
        val nm = getSystemService(NotificationManager::class.java)
        if (Build.VERSION.SDK_INT >= 26)
            nm?.createNotificationChannel(NotificationChannel(CHANNEL, "Downloads", NotificationManager.IMPORTANCE_LOW))
    }

    override fun onStartCommand(intent: Intent?, flags: Int, startId: Int): Int {
        if (intent?.action == STOP) {                       // (the notification's Stop)
            Downloads.cancelAll()
            if (running == null) stopSelf()
            return START_NOT_STICKY
        }
        val n = note()
        try {
            if (Build.VERSION.SDK_INT >= 29) startForeground(NOTE_ID, n, ServiceInfo.FOREGROUND_SERVICE_TYPE_DATA_SYNC)
            else startForeground(NOTE_ID, n)
        } catch (e: Exception) {
            // (from Android 12 it can be refused here too. The run carries on without it, with the spare wake lock,
            // if it hasn't ended already)
            android.util.Log.w("Downloads", "not a foreground service: ${e.message}")
            holdSpare()
            stopSelf()
            return START_NOT_STICKY
        }
        running = this
        if (wake == null)
            wake = getSystemService(PowerManager::class.java)?.newWakeLock(PowerManager.PARTIAL_WAKE_LOCK, "StormAmp:downloads")
                ?.apply { setReferenceCounted(false); acquire(6 * 3600_000L) }
        dropSpare()                                          // (its own wake lock now)
        main.removeCallbacks(check)
        main.postDelayed(check, CHECK_MS)
        if (Downloads.progress().second == 0) finish()      // (all done before it got going)
        return START_NOT_STICKY
    }

    // (2026-11-11: the notification was left up saying "0 of 0" after a song was added to a downloaded
    // playlist while the server restarted. It's closed by the one stop() the last track sends; whatever
    // order things happen in, it's now also looked at every CHECK_MS while it's up, and closed once
    // there's nothing left to fetch.)
    private val check = object : Runnable {
        override fun run() {
            if (running !== this@DownloadService) return
            if (Downloads.progress().second == 0) finish() else main.postDelayed(this, CHECK_MS)
        }
    }

    private fun note(): Notification {
        val (done, total) = Downloads.progress()
        val open = packageManager.getLaunchIntentForPackage(packageName)
            ?.let { PendingIntent.getActivity(this, NOTE_ID, it, PendingIntent.FLAG_UPDATE_CURRENT or PendingIntent.FLAG_IMMUTABLE) }
        return NotificationCompat.Builder(this, CHANNEL)
            .setSmallIcon(android.R.drawable.stat_sys_download)
            .setContentTitle("Downloading songs")
            .setContentText(when {
                total == 0 -> "Finishing…"                // (nothing left to fetch: about to close; never "0 of 0")
                Downloads.waitingForNetwork -> "Waiting for a connection ($done of $total)"
                Downloads.waitingForServer -> "Waiting for the server to come back ($done of $total)"
                else -> "$done of $total"
            })
            .setProgress(total.coerceAtLeast(1), done, false)
            .setOngoing(true).setOnlyAlertOnce(true).setSilent(true)
            .setContentIntent(open)
            .addAction(android.R.drawable.ic_menu_close_clear_cancel, "Stop",
                PendingIntent.getService(this, NOTE_ID + 1, Intent(this, DownloadService::class.java).setAction(STOP),
                    PendingIntent.FLAG_UPDATE_CURRENT or PendingIntent.FLAG_IMMUTABLE))
            .build()
    }

    private fun show() {
        if (running !== this) return
        if (Downloads.progress().second == 0) { finish(); return }   // (nothing left: closed, not redrawn)
        runCatching { getSystemService(NotificationManager::class.java)?.notify(NOTE_ID, note()) }
    }

    private fun finish(force: Boolean = false) {
        if (!force && Downloads.progress().second > 0) { show(); return }   // (more handed over meanwhile: carry on)
        running = null
        main.removeCallbacks(check)
        wake?.let { if (it.isHeld) it.release() }
        wake = null
        stopForeground(STOP_FOREGROUND_REMOVE)
        stopSelf()
    }

    /** (Android 15: a data-sync service gets 6 hours a day: then the rest carry on without it.) */
    override fun onTimeout(startId: Int, fgsType: Int) { finish(force = true) }

    override fun onDestroy() {
        if (running === this) running = null
        wake?.let { if (it.isHeld) it.release() }
        super.onDestroy()
    }
}
