@file:androidx.annotation.OptIn(androidx.media3.common.util.UnstableApi::class)

package io.github.stormamp

import android.content.Context
import android.os.Build
import android.os.Handler
import android.os.Looper
import androidx.media3.common.AudioAttributes
import androidx.media3.common.C
import androidx.media3.common.MediaItem
import androidx.media3.common.PlaybackException
import androidx.media3.common.Player
import androidx.media3.common.Timeline
import androidx.media3.database.StandaloneDatabaseProvider
import androidx.media3.datasource.DataSpec
import androidx.media3.datasource.DefaultDataSource
import androidx.media3.datasource.DefaultHttpDataSource
import androidx.media3.datasource.HttpDataSource
import androidx.media3.datasource.ResolvingDataSource
import androidx.media3.datasource.cache.CacheDataSource
import androidx.media3.datasource.cache.CacheWriter
import androidx.media3.datasource.cache.LeastRecentlyUsedCacheEvictor
import androidx.media3.datasource.cache.SimpleCache
import androidx.media3.exoplayer.DefaultRenderersFactory
import androidx.media3.exoplayer.ExoPlayer
import androidx.media3.exoplayer.audio.AudioSink
import androidx.media3.exoplayer.audio.DefaultAudioSink
import androidx.media3.exoplayer.audio.TeeAudioProcessor
import androidx.media3.exoplayer.source.DefaultMediaSourceFactory
import org.json.JSONArray
import org.json.JSONObject
import java.io.File
import java.util.concurrent.ConcurrentHashMap
import java.util.concurrent.Executors
import kotlin.math.min
import kotlin.math.pow

/**
 * The app's one player and its queue. The web screens (MainActivity's bridge), Android Auto,
 * the notification and Bluetooth buttons (PlaybackService's session) all drive this player.
 * Everything here runs on the main thread except the network calls, which go to [io].
 *
 * Like the web player: loudness levelling from Plex's analysis, Now Playing in Plex (Plex
 * counts the play from halfway), the queue remembered when the app closes, and the next few
 * tracks fetched ahead (into a cache, so a dead zone doesn't stop the music). Downloaded
 * tracks play from their files ([Downloads]).
 */
object Hub {
    private val main = Handler(Looper.getMainLooper())
    val io = Executors.newFixedThreadPool(3)
    private val reports = Executors.newSingleThreadExecutor()  // Plex hears them in order
    private val ahead = Executors.newSingleThreadExecutor()

    var player: ExoPlayer? = null
        private set
    private val waiting = mutableListOf<(ExoPlayer) -> Unit>()

    /** Settings from the web screens' Settings (player.js PS). */
    var level = "off"; var report = true; var aheadCount = 5
    /** Streaming: "original", or Plex's MP3 conversion at that bitrate ("320" … "96"; "mp3" is
     *  "320") in place of the originals, maybe only on mobile data. */
    @Volatile var stream = "original"; @Volatile var streamMobile = true
    /** Keep Playing (PS.autoplay): more like the last songs when the queue runs out ([radioTopUp]). */
    var autoplay = true
    /** Queue Size and Earlier Songs Kept (PS.queueMax, queuePrev): the queue fills itself to that many ([refill]). */
    var queueMax = QueueFill.MAX_NORMAL; var queuePrev = QueueFill.PREV_NORMAL
    var from = ""; var shuffled = false
    /** The queue was started with songs on the phone in it: its name (an album, a playlist file, a search) may be one of
     *  theirs, so it is never told to the server, even once those songs are taken out of it (Remote). Kept with the queue. */
    var fromPhone = false
    private var userVolume = 1f
    /** What the queue is called on the screens ("Against the Current"), for the next queue Auto sets. */
    var nextFrom: String? = null; var nextShuffled = false; var nextOrig: List<String>? = null
    /** While shuffled: the queue's order before (each track's JSON), to go back to when
     *  shuffle is turned off, as on the web screens (S.pl.orig). Null when unknown. */
    private var orig: List<String>? = null
    /** PlaybackService's repeat and shuffle buttons follow these. */
    var onModes: (() -> Unit)? = null
    /** Someone else is listening now (the web screens' "Who's listening?"): the car's lists
     *  are theirs. Set by PlaybackService; called on the main thread (see [userChanged]). */
    var onUser: (() -> Unit)? = null

    /** The web screens switched person: forget the lists kept for the one before, and have
     *  the car ask again. */
    fun userChanged() {
        runCatching { java.io.File(Server.app.filesDir, "browse").listFiles()?.forEach { it.delete() } }
        Lend.end("someone else is listening")   // (5 Dec 2026: lent songs belong to whoever lent them)
        main.post { onUser?.invoke(); Remote.restart() }
    }

    /** The web screens, while they're open: gets state as JSON. */
    var page: ((String) -> Unit)? = null
        set(v) { field = v; if (v != null) { sendState(full = true); tick() } }
    /** For tests: a song that wouldn't play (its queue index, and "fallback", "skip", "stop" or "last"). */
    var onFailed: ((Int, String) -> Unit)? = null
    /** Tidal songs in a row that wouldn't play, with no library copy to play instead. */
    private var tidalFails = 0
    /** For the car: what to show instead of the player's own error ("Source error"), or null
     *  for the player's own (PlaybackService: MediaSession.setPlaybackException). */
    var onTrouble: ((PlaybackException?) -> Unit)? = null
    // StormAmp unreachable: since when, and how many tries of the same song so far
    private var waitingSince = 0L
    private var waitTries = 0
    private const val WAIT_FOR = 5 * 60_000L
    private val retry = Runnable {
        val p = player ?: return@Runnable
        if (p.playerError != null && p.playWhenReady) { PlayLog.add("trying the song again"); p.prepare(); p.play() }
    }

    /** A song failed because StormAmp couldn't be reached (no connection, the server
     *  restarting, a time-out), not because of the song: StormAmp's own refusals come with
     *  its JSON {"error"}; what's in between (Cloudflare, with the server down) doesn't. */
    fun unreachable(error: PlaybackException): Boolean {
        if (!Server.online()) return true
        val bad = generateSequence(error.cause) { it.cause }.filterIsInstance<HttpDataSource.InvalidResponseCodeException>().firstOrNull()
        if (bad != null) {
            if (loading(error)) return true
            val ours = runCatching { JSONObject(String(bad.responseBody)).has("error") }.getOrDefault(false)
            return !ours && bad.responseCode >= 500
        }
        return error.errorCode == PlaybackException.ERROR_CODE_IO_NETWORK_CONNECTION_FAILED ||
            error.errorCode == PlaybackException.ERROR_CODE_IO_NETWORK_CONNECTION_TIMEOUT
    }

    /** StormAmp has just started and is reading the library: it can't play songs till that's
     *  done (app.py's 503 {"loading": true}). Waited for, like it being unreachable. */
    fun loading(error: PlaybackException): Boolean {
        val bad = generateSequence(error.cause) { it.cause }.filterIsInstance<HttpDataSource.InvalidResponseCodeException>().firstOrNull()
            ?: return false
        return bad.responseCode == 503 && runCatching { JSONObject(String(bad.responseBody)).optBoolean("loading") }.getOrDefault(false)
    }

    private fun stopWaiting() {
        main.removeCallbacks(retry)
        if (waitingSince != 0L) { waitingSince = 0L; waitTries = 0; onTrouble?.invoke(null) }
    }

    private lateinit var cache: SimpleCache
    private lateinit var data: CacheDataSource.Factory
    private lateinit var playing: ResolvingDataSource.Factory

    /** A downloaded track's file in place of its stream address (only the plain address: the
     *  file is what was downloaded, whatever the quality); otherwise, by the Streaming
     *  setting, Plex's MP3 conversion in place of the original. */
    private fun local(spec: DataSpec): DataSpec {
        val path = spec.uri.path ?: return spec
        if (spec.uri.scheme?.startsWith("http") != true || !path.startsWith("/api/stream/") || spec.uri.query != null) return spec
        Downloads.file(path.removePrefix("/api/stream/"))?.let { return spec.withUri(android.net.Uri.fromFile(it)) }
        return if (smallStream()) spec.withUri(android.net.Uri.parse(converted(spec.uri.toString()))) else spec
    }

    private fun smallStream() = stream != "original" && (!streamMobile || Server.metered())
    /** The whole conversion, sent as a file (the server keeps it), so it can be seeked in. */
    private fun converted(url: String) = "$url?${mp3Query(stream)}&whole=1"

    // ------------------------------------------------------------------ player
    fun create(c: Context): ExoPlayer {
        Server.init(c)
        if (!::cache.isInitialized) {
            cache = SimpleCache(File(c.cacheDir, "media"), LeastRecentlyUsedCacheEvictor(1_500_000_000L), StandaloneDatabaseProvider(c))
            val http = DefaultHttpDataSource.Factory().setUserAgent("StormAmp Android")
                .setConnectTimeoutMs(15000).setReadTimeoutMs(30000).setAllowCrossProtocolRedirects(true)
            // (at the home address while that answers, Server.direct: kept in the cache by the web one)
            val signedIn = ResolvingDataSource.Factory(http) { spec ->
                val at = spec.uri.toString().let { u -> Server.direct(u).let { d -> if (d == u) spec else spec.withUri(android.net.Uri.parse(d)) } }
                Server.cookie()?.let { at.withAdditionalHeaders(mapOf("Cookie" to it)) } ?: at
            }
            data = CacheDataSource.Factory().setCache(cache).setUpstreamDataSourceFactory(signedIn)
                .setFlags(CacheDataSource.FLAG_IGNORE_CACHE_ON_ERROR)
            // files (downloads) read directly; streams through the cache
            playing = ResolvingDataSource.Factory(DefaultDataSource.Factory(c, data)) { spec -> local(spec) }
        }
        Equaliser.load(c)   // (the equaliser as last set, before the screens say)
        loadSettings(c)     // (and the player's Settings as last sent: no screen may be open to send them)
        // the sound passes the equaliser, then Spectrum (the visualiser's) on its way out
        val renderers = object : DefaultRenderersFactory(c) {
            override fun buildAudioSink(context: Context, enableFloatOutput: Boolean, enableAudioTrackPlaybackParams: Boolean): AudioSink =
                DefaultAudioSink.Builder(context)
                    .setEnableFloatOutput(enableFloatOutput)
                    .setEnableAudioTrackPlaybackParams(enableAudioTrackPlaybackParams)
                    .setAudioProcessors(arrayOf(Equaliser, TeeAudioProcessor(Spectrum)))   // (the visualiser sees what's heard)
                    .build()
        }
        val p = ExoPlayer.Builder(c, renderers)
            .setMediaSourceFactory(DefaultMediaSourceFactory(Lend.sources(playing)))   // (a lent song goes its own way, never the cache: Lend)
            .setAudioAttributes(AudioAttributes.Builder().setUsage(C.USAGE_MEDIA).setContentType(C.AUDIO_CONTENT_TYPE_MUSIC).build(), true)
            .setHandleAudioBecomingNoisy(true)  // headphones unplugged: pause
            .setWakeMode(C.WAKE_MODE_NETWORK)
            .build()
        p.addListener(listener)
        PlayLog.init(c); p.addAnalyticsListener(PlayLog.listener)   // (what it does and why, written down: PlayLog)
        PlayLog.add("player made")
        player = p
        restore(c, p)
        page?.invoke(snapshot)  // the screens opened first: here's the remembered queue
        waiting.toList().also { waiting.clear() }.forEach { it(p) }
        Remote.start()  // the person's other StormAmp apps can see and control this player
        return p
    }

    fun release() {
        Remote.stop()
        player?.let { savePosition(it); reportStopped(); it.removeListener(listener); it.release() }
        player = null
    }

    /** Run now if the player exists, else once the service has made it. */
    fun withPlayer(f: (ExoPlayer) -> Unit) = main.post { player?.let(f) ?: waiting.add(f) }

    private fun trackAt(p: Player, i: Int): Track? = if (i in 0 until p.mediaItemCount) Track.of(p.getMediaItemAt(i)) else null

    /** The queue as the screens gave it, as a JSON array (the tracks' JSON is kept as text,
     *  so even a queue of the whole library is quick). */
    private fun queueJson(p: Player) = (0 until p.mediaItemCount).joinToString(",", "[", "]") {
        p.getMediaItemAt(it).mediaMetadata.extras?.getString("ppe.track") ?: "{}"
    }

    // ------------------------------------------------------------------ from the web screens
    private var fromPage = false  // the change came from the screens: don't send the queue back

    private fun parse(json: String): Pair<List<Track>, JSONObject> {
        val o = JSONObject(json)
        val a = o.optJSONArray("tracks") ?: JSONArray()
        return (0 until a.length()).map { Track(a.getJSONObject(it)) } to o
    }

    /** The unshuffled order sent with a shuffled queue (or kept with one). */
    private fun origOf(o: JSONObject): List<String>? =
        if (!o.optBoolean("shuffled")) null
        else o.optJSONArray("orig")?.let { a -> (0 until a.length()).map { a.getJSONObject(it).toString() } }

    fun setQueue(json: String, by: String = "the screens") = withPlayer { p ->
        if (p.mediaItemCount > 0) keepQueue("replaced")
        val (list, o) = parse(json)
        PlayLog.add("queue set by $by: ${list.size} songs, from ${o.optInt("index")} at ${o.optDouble("at", 0.0)}, play=${o.optBoolean("play")} | was ${PlayLog.where(p)}")
        from = o.optString("from"); shuffled = o.optBoolean("shuffled"); orig = origOf(o); fromPhone = list.any { it.hidden }
        fillReset(o.optString("shuf").ifEmpty { null }, o.optJSONObject("shufSettings"))
        fList = o.optBoolean("fromList")
        fromPage = true
        if (list.isEmpty()) p.clearMediaItems()
        else p.setMediaItems(list.map { it.item() }, o.optInt("index").coerceIn(0, list.size - 1), (o.optDouble("at", 0.0) * 1000).toLong())
        fromPage = false
        p.prepare()
        p.playWhenReady = o.optBoolean("play")
        refill(p)
        afterQueueChange(); onModes?.invoke()
    }

    /** The queue edited around the current track (play next, remove, shuffle...): the current
     *  track keeps playing; what's before and after it is replaced. */
    fun updateQueue(json: String) = withPlayer { p ->
        val (list, o) = parse(json)
        // (where the times round and Keep Playing's songs start, as the screens moved them with their edit)
        o.optJSONArray("passAt")?.let { a -> fPassAt = (0 until a.length()).map { a.optInt(it) }.filter { it > 0 && it < list.size }.toMutableList() }
        if (o.has("radioAt")) fRadioAt = if (o.isNull("radioAt")) null else o.optInt("radioAt").takeIf { it in 0..list.size }
        val was = shuffled
        shuffled = o.optBoolean("shuffled"); orig = origOf(o)
        // (Shuffle turned on or off on the screens: the numbers go by the order it's in now, what isn't in the queue yet after it)
        fBase?.let { b -> if (was != shuffled) fOrds = MutableList(fPassAt.size + 1) {
            if (shuffled) QueueFill.adopt(b, list.map { t -> t.json.toString() }, { j -> keyOf(j) }, true).second + fOrder.drop(fK) else null } }
        val k = o.optInt("index")
        val cur = p.currentMediaItemIndex
        if (list.isEmpty() || k !in list.indices || p.mediaItemCount == 0) { setQueue(json); return@withPlayer }
        PlayLog.add("queue edited round the song by the screens: ${list.size} songs, it's number $k | ${PlayLog.where(p)}")
        fromPage = true
        p.removeMediaItems(cur + 1, p.mediaItemCount)
        p.addMediaItems(list.subList(k + 1, list.size).map { it.item() })
        p.removeMediaItems(0, cur)
        p.addMediaItems(0, list.subList(0, k).map { it.item() })
        fromPage = false
        refill(p)
        afterQueueChange(); onModes?.invoke()
    }

    /** Shuffle on: the current track carries on and the rest follow in a random order. Off:
     *  back to the order before, carrying on from the same track. As on the web screens. */
    fun shuffle(on: Boolean) = withPlayer { p ->
        val cur = p.currentMediaItemIndex
        // (a list to go by, QueueFill: what's played stays, the rest of the list after the song, shuffled or in order)
        if (on != shuffled && p.mediaItemCount > 0 && reshuffle(p, on)) {
            shuffled = on
            orig = if (on) fBase?.toList() else null
            sendState(full = true)
            afterQueueChange(); onModes?.invoke()
            return@withPlayer
        }
        if (on != shuffled && p.mediaItemCount > 0) {
            val items = (0 until p.mediaItemCount).map { p.getMediaItemAt(it) }
            val around: Pair<List<MediaItem>, List<MediaItem>>? = if (on) {
                orig = items.map { it.mediaMetadata.extras?.getString("ppe.track") ?: "{}" }
                emptyList<MediaItem>() to items.filterIndexed { i, _ -> i != cur }.shuffled()
            } else orig?.let { o ->
                val all = o.map { Track(JSONObject(it)) }
                val k = all.indexOfFirst { it.rk == trackAt(p, cur)?.rk }
                if (k < 0) null else all.subList(0, k).map { it.item() } to all.subList(k + 1, all.size).map { it.item() }
            }
            if (around != null) {
                fromPage = true  // the screens get the whole queue once, below
                p.removeMediaItems(cur + 1, p.mediaItemCount)
                p.addMediaItems(around.second)
                p.removeMediaItems(0, cur)
                p.addMediaItems(0, around.first)
                fromPage = false
            }
        }
        shuffled = on
        if (!on) orig = null
        sendState(full = true)
        afterQueueChange(); onModes?.invoke()
    }

    /** Repeat One, and not a book (whose next is its next file): next and previous start the song again, as the web's
     *  player.js step (the user, 20 Dec 2026), not the song beside it. */
    fun again(p: Player) = p.repeatMode == Player.REPEAT_MODE_ONE && p.mediaItemCount > 0 && trackAt(p, p.currentMediaItemIndex)?.json?.has("book") != true
    fun skip(p: Player, next: Boolean) {
        if (again(p)) p.seekTo(0) else if (next) p.seekToNext() else p.seekToPrevious()   // (previous restarts the track first if it's past 3 s)
    }

    fun command(name: String, arg: String, by: String = "the screens") = withPlayer { p ->
        // (not the volume, which comes many a second while a slider's dragged)
        if (name != "volume" && name != "state") PlayLog.add("command $name${PlayLog.arg(arg)} by $by | ${PlayLog.where(p)}")
        when (name) {
            "play" -> { if (p.playbackState == Player.STATE_IDLE) p.prepare(); if (p.playbackState == Player.STATE_ENDED) p.seekToDefaultPosition(); p.play() }
            "pause" -> p.pause()
            "seek" -> p.seekTo((arg.toDoubleOrNull() ?: 0.0).times(1000).toLong())
            "jump" -> JSONObject(arg).let { j ->
                p.seekTo(j.optInt("index"), (j.optDouble("at", 0.0) * 1000).toLong())
                if (p.playbackState == Player.STATE_IDLE) p.prepare()
                p.play()
            }
            "next" -> if (arg == "on") p.seekToNext() else skip(p, true)   // ("on": a party's Play Now, past Repeat One)
            "prev" -> skip(p, false)
            "stop" -> { keepQueue("stopped"); reportStopped(); p.stop(); p.clearMediaItems(); savedFile?.delete(); fillReset(null, null) }
            "shuffle" -> { shuffle(arg == "true"); return@withPlayer }   // (the screens' shuffle button: native.js, with QueueFill)
            "repeat" -> p.repeatMode = when (arg) { "all" -> Player.REPEAT_MODE_ALL; "one" -> Player.REPEAT_MODE_ONE; else -> Player.REPEAT_MODE_OFF }
            "volume" -> { userVolume = (arg.toFloatOrNull() ?: 1f).coerceIn(0f, 1f); applyLevel() }
            "state" -> {}   // (the screens back from the background, asking where the player is now: static/native.js)
        }
        sendState()
    }

    /** The screens are listening again (MainActivity.onStart): where the player is now, at once, and the
     *  once-a-second ticker going again if it's playing (nothing reaches them while they're away). */
    fun pageBack() = main.post { if (player != null) { sendState(); tick() } }

    fun settings(json: String) = main.post {
        val o = JSONObject(json)
        level = o.optString("level", level)
        val wasReporting = report
        report = o.optBoolean("report", report)
        if (wasReporting && !report) reportStopped()
        aheadCount = o.optInt("ahead", aheadCount)
        stream = o.optString("stream", stream)
        streamMobile = o.optBoolean("streamMobile", streamMobile)
        autoplay = o.optBoolean("autoplay", autoplay)
        val sizes = QueueFill.sizes(o.optInt("queueMax", queueMax), o.optInt("queuePrev", queuePrev))
        val resized = sizes.max != queueMax || sizes.prev != queuePrev
        queueMax = sizes.max; queuePrev = sizes.prev
        if (resized) player?.let { if (refill(it)) afterQueueChange() }
        o.optJSONObject("eq")?.let { e ->
            val g = e.optJSONArray("gains")
            Equaliser.set(Server.app, e.optBoolean("on"), DoubleArray(6) { g?.optDouble(it, 0.0) ?: 0.0 })
        }
        if (o.has("updateMobile")) Updater.setMobile(Server.app, o.optBoolean("updateMobile", true))
        keepSettings()
        applyLevel(); fetchAhead(); radioTopUp()
    }

    // The Settings the player itself goes by, kept as last sent (audit 2026-11-29). Android Auto or the lock screen
    // can start the player with no screen open to send them, and it ran on the defaults above until the app was
    // next opened: originals over mobile data, Keep Playing on, and Earlier Songs Kept back at 50, so the first
    // refill cut a longer history off the front of the queue.
    private const val KEPT = "hub-settings"

    private fun keepSettings() {
        runCatching {
            Server.app.getSharedPreferences(KEPT, Context.MODE_PRIVATE).edit()
                .putString("level", level).putBoolean("report", report).putInt("ahead", aheadCount)
                .putString("stream", stream).putBoolean("streamMobile", streamMobile).putBoolean("autoplay", autoplay)
                .putInt("queueMax", queueMax).putInt("queuePrev", queuePrev).putBoolean("kept", true).apply()
        }
    }

    private fun loadSettings(c: Context) {
        runCatching {
            val k = c.getSharedPreferences(KEPT, Context.MODE_PRIVATE)
            if (!k.getBoolean("kept", false)) return
            level = k.getString("level", level) ?: level
            report = k.getBoolean("report", report)
            aheadCount = k.getInt("ahead", aheadCount)
            stream = k.getString("stream", stream) ?: stream
            streamMobile = k.getBoolean("streamMobile", streamMobile)
            autoplay = k.getBoolean("autoplay", autoplay)
            val sizes = QueueFill.sizes(k.getInt("queueMax", queueMax), k.getInt("queuePrev", queuePrev))
            queueMax = sizes.max; queuePrev = sizes.prev
        }
    }

    // ------------------------------------------------------------------ Keep Playing
    // (2026-11-10, the user) More like the last few, from the server (POST /api/radio: similar artists and
    // what's played together, foryou.py), as player.js does on the web; here so it carries on in the car or
    // with the screen off. Not books; Tidal songs aren't seeds. If the song ends first, it plays on.
    // Since 2026-11-25 (the user): as soon as the list is all in the queue (repeat off), the rest of Queue
    // Size fills with them, 50 at a time (the server's most), not one song at a time: once there's room for
    // 10, or fewer than 10 to come. Only listed: Tracks Ahead says what's downloaded.
    private var radioBusy = false
    private var radioDry: String? = null   // (the song playing when none new were found: not asked again until another)
    private fun libSong(t: Track) = !t.json.has("book") && t.rk.isNotEmpty() && t.rk.all(Char::isDigit)
    private fun radioTopUp(roomGiven: Int? = null) {
        val p = player ?: return
        if (!autoplay || radioBusy || p.mediaItemCount == 0 || p.repeatMode != Player.REPEAT_MODE_OFF) return
        val count = p.mediaItemCount
        val now = p.currentMediaItemIndex
        val cur = trackAt(p, now) ?: return
        if (cur.json.has("book")) return
        val curId = p.currentMediaItem?.mediaId
        if (radioDry != null && radioDry == curId) return
        if (fBase != null && fK < fOrder.size) return     // (the list isn't all in the queue yet)
        val room = roomGiven ?: (QueueFill.sizes(queueMax, queuePrev).max - (count - now - 1))   // (Queue Size: songs still to come)
        if (room <= 0 || (room < 10 && count - now - 1 >= 10)) return
        val inQueue = (0 until count).mapNotNull { trackAt(p, it) }.filter(::libSong)
        if (inQueue.isEmpty()) return
        val seen = LinkedHashSet<String>()
        fBase?.forEach { j -> keyOf(j).takeIf { it.isNotEmpty() && it.all(Char::isDigit) }?.let { seen.add(it) } }
        inQueue.forEach { seen.add(it.rk) }
        val body = JSONObject().put("seeds", JSONArray(inQueue.takeLast(5).map { it.rk }))
            .put("exclude", JSONArray(seen.toList().takeLast(3000))).put("n", minOf(50, room))
        radioBusy = true
        io.execute {
            val got = runCatching { Server.postObject("/api/radio", body).optJSONArray("tracks") }.getOrNull()
            main.post {
                radioBusy = false
                val q = player ?: return@post
                if (q.currentMediaItem?.mediaId != curId || q.repeatMode != Player.REPEAT_MODE_OFF || !autoplay) return@post
                val list = (0 until (got?.length() ?: 0)).map { Track(got!!.getJSONObject(it)) }.filter { it.rk !in seen }
                val atEnd = q.currentMediaItemIndex == q.mediaItemCount - 1
                val ended = q.playbackState == Player.STATE_ENDED
                val before = q.mediaItemCount
                val add = list.take(maxOf(0, QueueFill.sizes(queueMax, queuePrev).max - (before - q.currentMediaItemIndex - 1)))
                if (add.isEmpty()) { radioDry = curId; return@post }
                if (fRadioAt == null) fRadioAt = before
                q.addMediaItems(add.map { it.item() })     // (the screens hear of it: onTimelineChanged)
                if (shuffled) orig = orig?.plus(add.map { it.json.toString() })
                if (atEnd && ended && q.playWhenReady) { q.seekToDefaultPosition(before); q.prepare() }
                main.post { radioTopUp() }                 // (more room still: the next lot)
            }
        }
    }

    // ------------------------------------------------------------------ the queue keeps itself filled
    // QueueFill (the same rule as the web's queuefill.js, 2026-11-25): the list the queue was started from
    // ([fBase], each song's JSON), and Up Next filled from it as it plays, to Queue Size: on Repeat all round
    // and round (a new shuffle each time round with Shuffle on, by the playlist's Shuffle Settings), with
    // Repeat off to its end, then Keep Playing. Songs played long ago go from the front (Earlier Songs Kept).
    // Only the list: Tracks Ahead says what's downloaded.
    private var fBase: List<String>? = null
    private var fOrder: List<Int> = emptyList(); private var fK = 0
    private var fPassAt: MutableList<Int> = mutableListOf(); private var fRadioAt: Int? = null
    private var fOrds: MutableList<List<Int>?>? = null
    /** The Shuffle Settings each time round goes by (sent with the queue, or fetched before by PlaybackService: never here). */
    private var fShufSettings: ShuffleRule.Settings? = null
    /** For the next queue Android Auto sets: its Shuffle Settings (PlaybackService, with [nextFrom]). */
    @Volatile var nextShufSettings: ShuffleRule.Settings? = null
    private var filling = false
    /** The queue is the whole list it was started from (the screens say so, "fromList"; or Android Auto started it from
     *  a playlist, a mix, a search): a song in it twice plays twice each time round, as on the web. Else (a queue from
     *  elsewhere) its songs once each ([QueueFill.adopt]). */
    private var fList = false

    private fun fillReset(pid: String?, settings: JSONObject?) {
        fBase = null; fOrder = emptyList(); fK = 0; fPassAt = mutableListOf(); fRadioAt = null; fOrds = null; radioDry = null
        fShufSettings = if (pid != null) ShuffleRule.Settings.of(settings) else null
        fList = false
    }
    private fun keyOf(j: String) = runCatching { JSONObject(j).optString("ratingKey") }.getOrDefault("")
    private val sameSong: (String, String) -> Boolean = { a, b -> a === b || keyOf(a).let { k -> k.isNotEmpty() && k == keyOf(b) } }
    /** A song added by hand (Play Next, Add to Queue on the screens: static/queuefill.js byHand; or [addTracks]): its JSON
     *  says `byHand`, so one of the list's own songs added again is never taken for the list's and cut (the review of
     *  27 Nov). The mark is in the song's JSON, so it's kept with the queue ([save]) and goes to the screens and back. */
    private val handSong: (String) -> Boolean = { j -> j.contains("\"byHand\":true") && runCatching { JSONObject(j).optBoolean("byHand") }.getOrDefault(false) }
    /** (for the list a queue goes round: one of those in it is the list's own, unmarked) */
    private fun plain(j: String) = if (handSong(j)) runCatching { JSONObject(j).apply { remove("byHand") }.toString() }.getOrDefault(j) else j
    private fun itemsOf(p: Player) = (0 until p.mediaItemCount).map { p.getMediaItemAt(it).mediaMetadata.extras?.getString("ppe.track") ?: "{}" }
    /** The list a queue goes round: its order before shuffling if that's known, else the queue's songs; as they are for
     *  a whole list ([fList]), else once each. */
    private fun adopt(items: List<String>) {
        val (base, order) = QueueFill.adopt((orig ?: items).map(::plain), items, { keyOf(it) }, fList)
        fBase = base
        fOrder = order
        fK = fOrder.size; fPassAt = mutableListOf(); fRadioAt = null; fOrds = mutableListOf(if (shuffled) order else null)
    }
    private fun passOrder(base: List<String>, at: Int, on: Boolean = shuffled): List<Int>? {
        if (!on) return null
        if (fShufSettings != null) return ShuffleRule.order(base.map { ShuffleRule.item(Track(JSONObject(it))) }, fShufSettings, start = at)
        val rest = base.indices.filter { it != at }.shuffled()
        return if (at >= 0) listOf(at) + rest else rest
    }
    private fun fillState(p: Player, items: List<String>) =
        QueueFill.State(items.toMutableList(), p.currentMediaItemIndex, fBase ?: emptyList(), fOrder, fK, fPassAt.toMutableList(), fRadioAt, fOrds?.toMutableList())
    private fun keepFill(s: QueueFill.State<String>) { fOrder = s.order; fK = s.k; fPassAt = s.passAt; fRadioAt = s.radioAt; fOrds = s.ords }
    /** Each song's number in Up Next ([QueueFill.nums]), for the screens and whatever controls this; null: none known. */
    fun nums(p: Player): IntArray? {
        val b = fBase ?: return null
        if (b !== numBase) { numKeys = b.map(::keyOf); numBase = b }   // (read once for each list)
        val tracks = (0 until p.mediaItemCount).map { trackAt(p, it) }
        return runCatching { QueueFill.nums(numKeys, tracks.map { it?.rk ?: "" }, { tracks[it]?.json?.optBoolean("byHand") == true },
            fOrder, fPassAt.filter { it < tracks.size }, fRadioAt, fOrds) }.getOrNull()
    }
    private var numBase: List<String>? = null; private var numKeys: List<String> = emptyList()
    /** The player told what changed: [cut] from the front, then all after [kept] replaced by the rest of [q]. */
    private fun applyFill(p: Player, oldCount: Int, cut: Int, kept: Int, q: List<String>) {
        fromPage = true   // (the screens get the whole queue once, after)
        if (cut > 0) p.removeMediaItems(0, cut)
        if (kept < oldCount - cut) p.removeMediaItems(kept, oldCount - cut)
        if (q.size > kept) p.addMediaItems(q.subList(kept, q.size).map { Track(JSONObject(it)).item() })
        fromPage = false
        sendState(full = true)
    }
    /** Fill Up Next (true: the queue changed). Not books. */
    private fun refill(p: Player): Boolean {
        if (filling || p.mediaItemCount == 0) return false
        val cur = trackAt(p, p.currentMediaItemIndex) ?: return false
        if (cur.json.has("book")) return false
        filling = true
        try {
            val items = itemsOf(p)
            if (fBase == null) adopt(items)
            val s = fillState(p, items)
            val r = QueueFill.fill(s, repeatName(p), queueMax, queuePrev, sameSong, handSong) { b -> passOrder(b, -1) }
            keepFill(s)
            if (r.changed) applyFill(p, items.size, r.cut, r.kept, s.queue)
            if (r.done && r.room > 0) main.post { radioTopUp(r.room) }
            return r.changed
        } finally { filling = false }
    }
    private fun reshuffle(p: Player, on: Boolean): Boolean {
        val cur = trackAt(p, p.currentMediaItemIndex) ?: return false
        if (cur.json.has("book")) return false
        val items = itemsOf(p)
        if (fBase == null) adopt(items)
        val s = fillState(p, items)
        if (!QueueFill.reshuffle(s, on, sameSong, handSong) { b, at -> passOrder(b, at, on) }) return false
        keepFill(s)
        // (everything after the song playing replaced: the songs added by hand that reshuffle kept are put in again there)
        applyFill(p, items.size, 0, s.i + 1, s.queue)
        val was = shuffled; shuffled = on   // (the times round after this one: shuffled or not, as asked)
        try { refill(p) } finally { shuffled = was }
        return true
    }
    // After a song starts: a moment later, not while it's being moved onto (as on the web, player.js refillSoon)
    private val refillTask = Runnable { player?.let { if (refill(it)) afterQueueChange() } }
    private fun refillSoon() { main.removeCallbacks(refillTask); main.postDelayed(refillTask, 3000) }
    /** A song put in at [k] ([n] of them), or taken out (n < 0): the marks after it move (one at k stays when taken out). */
    private fun shiftMarks(k: Int, n: Int) {
        val moves = { m: Int -> if (n > 0) m >= k else m > k }
        fPassAt = fPassAt.map { if (moves(it)) it + n else it }.toMutableList()
        fRadioAt = fRadioAt?.let { if (moves(it)) it + n else it }
    }

    // ------------------------------------------------------------------ to the web screens
    @Volatile var snapshot: String = "{}"  // the whole state, for the screens to ask when they open
        private set

    /** For [Remote]. */
    fun repeatName(): String = player?.let { repeatName(it) } ?: "off"
    val volume: Float get() = userVolume

    /** Songs sent from another of the person's apps ([Remote]): after the current one, or
     *  at the end; the whole queue if there's none. */
    fun addTracks(a: JSONArray, next: Boolean) = withPlayer { p ->
        if (p.mediaItemCount == 0) {
            setQueue(JSONObject().put("tracks", a).put("index", 0).put("from", "Queue").put("play", true).toString())
            return@withPlayer
        }
        // (each marked as added by hand, as the screens' are: [handSong])
        val list = (0 until a.length()).map { Track(a.getJSONObject(it).put("byHand", true)) }
        // (at the end of the list as it is: before Repeat all's next time round, or Keep Playing's songs)
        val now = p.currentMediaItemIndex
        val at = if (next) now + 1 else fPassAt.firstOrNull { it > now } ?: fRadioAt?.takeIf { it > now } ?: p.mediaItemCount
        p.addMediaItems(at, list.map { it.item() })
        shiftMarks(at, list.size)
        if (shuffled) orig = orig?.plus(list.map { it.json.toString() })
        refill(p)
    }

    /** One song out of the queue by its key, from a party: whoever added it took it back
     *  (party.py sends the remote's "remove"). Only one that hasn't played yet, so the song
     *  playing and the ones before it stay. True if it was there to take out. */
    fun removeKey(key: String): Boolean {
        val p = player ?: return false
        for (i in p.currentMediaItemIndex + 1 until p.mediaItemCount) {
            val t = trackAt(p, i) ?: continue
            if (t.rk != key) continue
            p.removeMediaItem(i)
            shiftMarks(i, -1)
            if (shuffled) orig = orig?.filterNot { runCatching { JSONObject(it).optString("ratingKey") }.getOrNull() == key }
            afterQueueChange()
            return true
        }
        return false
    }

    /** Recent queues (the server's queues.py): just before this player's queue is replaced or
     *  stopped, a copy goes to the server, so it can be brought back from any of this person's
     *  StormAmp screens (Recent Queues, in the play queue). Songs on the phone itself are left
     *  out, as they are everywhere else. Never a reason to stop the music: failures are ignored.
     *
     *  The screens keep their own copy when they replace a queue (static/player.js); this is for
     *  the times they aren't involved - Android Auto, the widget, a queue sent from another player.
     *  `why`: replaced | stopped | loaded.
     */
    fun keepQueue(why: String) {
        val p = player ?: return
        if (p.mediaItemCount == 0) return
        val tracks = JSONArray()
        val now = p.currentMediaItemIndex
        var index = now
        var phone = fromPhone
        for (i in 0 until p.mediaItemCount) {
            val t = trackAt(p, i)
            if (t == null || t.hidden) {                // (a song lent by another phone too: Lend)
                if (t?.hidden == true) phone = true
                if (i < now) index--          // (left out: the song that was playing moves up)
                continue
            }
            tracks.put(t.json)
        }
        if (tracks.length() == 0) return
        // (a queue with the phone's songs in it may be named after one of them - an album, a folder: as Remote's)
        val body = JSONObject().put("tracks", tracks).put("index", index.coerceAtLeast(0))
            .put("from", if (phone) "On the Phone" else from).put("why", why).put("shuffled", shuffled)
            .put("device", android.os.Build.MODEL ?: "This phone")
        io.execute { runCatching { Server.post("/api/queues", body) } }
    }

    private fun repeatName(p: Player) = when (p.repeatMode) { Player.REPEAT_MODE_ALL -> "all"; Player.REPEAT_MODE_ONE -> "one"; else -> "off" }

    private fun state(full: Boolean): String {
        val p = player ?: return """{"index":-1}"""
        val o = JSONObject()
            .put("index", if (p.mediaItemCount == 0) -1 else p.currentMediaItemIndex)
            .put("playing", p.playWhenReady && p.playbackState != Player.STATE_ENDED && p.playbackState != Player.STATE_IDLE)
            .put("pos", p.currentPosition / 1000.0)
            .put("dur", if (p.duration == C.TIME_UNSET) 0.0 else p.duration / 1000.0)
            .put("repeat", repeatName(p))
            // the screens' volume slider follows the player's (another app telling it to turn
            // down, the car, the phone's volume keys): static/native.js ppeNative
            .put("volume", userVolume.toDouble())
        if (!full) return o.toString()
        o.put("from", from).put("shuffled", shuffled).put("fromPhone", fromPhone)
            .put("passAt", JSONArray(fPassAt)).put("radioAt", fRadioAt ?: JSONObject.NULL)   // (QueueFill: native.js keeps them)
        nums(p)?.let { o.put("nums", JSONArray(it.toList())) }
        val unshuffled = orig?.joinToString(",", ",\"orig\":[", "]") ?: ""
        return o.toString().dropLast(1) + ",\"queue\":" + queueJson(p) + unshuffled + "}"
    }

    private fun sendState(full: Boolean = false) {
        Remote.changed()
        PlayerExtras.changed(Server.app)   // (the home-screen widget and the quick-settings tile)
        if (full) snapshot = state(true)
        page?.invoke(if (full) snapshot else state(false))
    }

    private val ticker = Runnable { tick() }
    private fun tick() {
        main.removeCallbacks(ticker)
        val p = player ?: return
        if (page != null && p.isPlaying) { sendState(); main.postDelayed(ticker, 1000) }
    }

    /**
     * Gives up any phone-call route this app holds before the music plays (2026-12-10). The WebView's
     * microphone code (Identify Song) can leave the app asking for the car's Bluetooth call link; Android
     * then opens that link whenever the app makes a sound, the car takes it for a call and takes the
     * sound away, and every Play stopped within half a second until the phone restarted (closing the
     * app left its player running, and the request with it). Only this app's own request is cleared.
     */
    private fun freeCallRoute() {
        val am = runCatching { Server.app.getSystemService(android.media.AudioManager::class.java) }.getOrNull() ?: return
        runCatching {
            // (the log line says what the phone's call route was before and after, and the phone's audio mode: it was
            // "let go" whoever held the route, even during someone else's call. After: none or the speaker = it
            // was this app's and went; still the Bluetooth call link = someone else's (a call: mode in-call /
            // in-communication) or the clear didn't take. Log only: what's done is as before. Audit 2026-12-11, 42)
            fun name(d: android.media.AudioDeviceInfo?) = if (d == null) "none" else "${d.productName} (type ${d.type})"
            fun mode() = when (am.mode) {
                android.media.AudioManager.MODE_IN_CALL -> "in-call"
                android.media.AudioManager.MODE_IN_COMMUNICATION -> "in-communication"
                android.media.AudioManager.MODE_RINGTONE -> "ringing"
                android.media.AudioManager.MODE_NORMAL -> "normal"
                else -> "mode ${am.mode}"
            }
            if (Build.VERSION.SDK_INT >= 31) {
                val d = am.communicationDevice
                am.clearCommunicationDevice()
                if (d?.type == android.media.AudioDeviceInfo.TYPE_BLUETOOTH_SCO || d?.type == android.media.AudioDeviceInfo.TYPE_BLE_HEADSET) {
                    val was = "call route cleared: before ${name(d)}, audio ${mode()}"
                    // (Android changes the route a moment later, not as the call returns: "after" is read 1 s on)
                    main.postDelayed({ runCatching { PlayLog.add("$was; 1 s after ${name(am.communicationDevice)}, audio ${mode()}") } }, 1000)
                }
            } else {
                @Suppress("DEPRECATION")
                if (am.isBluetoothScoOn) {
                    am.stopBluetoothSco()
                    @Suppress("DEPRECATION")
                    PlayLog.add("Bluetooth call link stop asked: before on, after ${if (am.isBluetoothScoOn) "still on" else "off"}, audio ${mode()}")
                }
            }
        }
    }

    // ------------------------------------------------------------------ player events
    private val listener = object : Player.Listener {
        override fun onTimelineChanged(timeline: Timeline, reason: Int) {
            if (reason != Player.TIMELINE_CHANGE_REASON_PLAYLIST_CHANGED) return
            // nothing queued now (Stop, Clear): no name or order before shuffling kept for it. (2026-11-20: kept, the
            // screens took the empty queue as still the favourite, and ★ said "carrying on" with nothing to play)
            if (player?.mediaItemCount == 0 && nextFrom == null) { from = ""; orig = null; fromPhone = false }
            if (!fromPage) {  // set by Android Auto or the notification: the screens need the new queue
                nextFrom?.let { from = it; fromPhone = player?.let { q -> (0 until q.mediaItemCount).any { k -> trackAt(q, k)?.hidden == true } } == true; nextFrom = null; shuffled = nextShuffled; orig = nextOrig; nextOrig = null
                    fillReset(null, null); fShufSettings = nextShufSettings; nextShufSettings = null
                    fList = true   // (Android Auto's queues are all a list as it is: a playlist, a mix, a search)
                    onModes?.invoke() }
                snapshot = state(true)
                page?.invoke(snapshot)
                afterQueueChange()
            } else snapshot = state(true)
        }
        override fun onMediaItemTransition(item: MediaItem?, reason: Int) {
            newPlay()
            applyLevel(); fetchInfo(); fetchAhead(); saveSoon()
            sendState(); radioTopUp(); refillSoon()
        }
        override fun onPlayWhenReadyChanged(playWhenReady: Boolean, reason: Int) {
            if (playWhenReady) freeCallRoute()
        }
        override fun onIsPlayingChanged(isPlaying: Boolean) {
            if (isPlaying) { tidalFails = 0; stopWaiting(); freeCallRoute() }
            reportSoon(); sendState(); tick()
            if (!isPlaying) player?.let { savePosition(it) }
        }
        override fun onPlaybackStateChanged(state: Int) {
            if (state == Player.STATE_ENDED) { reportStopped(); radioTopUp() }
            sendState()
        }
        override fun onPositionDiscontinuity(old: Player.PositionInfo, new: Player.PositionInfo, reason: Int) {
            // leaving a track (to the next, or the same one again): where it got to, for its
            // "stopped" report; by the time that's sent the player is already on the next one
            val left = old.mediaItemIndex != new.mediaItemIndex || reason == Player.DISCONTINUITY_REASON_AUTO_TRANSITION
            if (left) current?.let { it.atMs = old.positionMs; it.left = true }
            // repeat-one starting over is a new play too (Plex counts each)
            if (reason == Player.DISCONTINUITY_REASON_AUTO_TRANSITION && old.mediaItemIndex == new.mediaItemIndex) newPlay()
            if (reason == Player.DISCONTINUITY_REASON_SEEK) reportSoon()
            sendState()
        }
        override fun onRepeatModeChanged(repeatMode: Int) {
            player?.let { if (refill(it)) afterQueueChange() }   // (Repeat all: the list round again; off: that taken away)
            sendState(); fetchAhead(); onModes?.invoke(); radioTopUp()
        }
        // a song that won't play (a Tidal one Tidarr can't stream, a file gone): the screens
        // say so (native.js asks the server why), and the player moves on to the next one,
        // as the web player does; never wrapping round, which would loop on errors
        override fun onPlayerError(error: PlaybackException) {
            val p = player ?: return
            val i = p.currentMediaItemIndex
            val t = p.currentMediaItem?.let { Track.of(it) }
            // (the full error can quote a phone song's path: for those, only its code)
            if (t?.hidden != false || fromPhone) android.util.Log.w("Hub", "can't play item $i: ${error.errorCodeName}")
            else android.util.Log.w("Hub", "can't play item $i: ${error.errorCodeName}", error)
            PlayLog.add("can't play song $i ${PlayLog.song(t)}: ${error.errorCodeName}")
            // StormAmp can't be reached: not the song's fault, so the same song again shortly
            // (rather than skipping through the queue while the server restarts, or in a tunnel)
            val now = System.currentTimeMillis()
            // (a song on the phone that won't play: gone, or not allowed; never the server's fault. One lent by
            // another phone, the same: Lend has tried both its ways by now, so it's skipped, not waited for)
            val onPhone = t?.hidden == true
            if (!onPhone && unreachable(error) && (waitingSince == 0L || now - waitingSince < WAIT_FOR)) {
                if (waitingSince == 0L) waitingSince = now
                if (Server.atHome) Server.failed(Server.home)   // (left home, or the PC's away: the web address for the retry)
                waitTries++
                val how = if (loading(error)) "loading" else "wait"
                if (waitTries == 1) {
                    page?.invoke(JSONObject().put("failed", JSONObject().put("index", i).put("code", error.errorCodeName)
                        .put("how", how)).toString())
                    onFailed?.invoke(i, how)
                }
                onTrouble?.invoke(PlaybackException(if (how == "loading") "StormAmp is reading the library: playing once that's done"
                    else "Can't reach StormAmp: trying again", error, PlaybackException.ERROR_CODE_IO_NETWORK_CONNECTION_FAILED))
                main.removeCallbacks(retry)
                main.postDelayed(retry, minOf(15_000L, 3_000L * waitTries))
                PlayLog.add("StormAmp can't be reached ($how): the same song again, try $waitTries")
                return
            }
            if (!onPhone && waitingSince != 0L && unreachable(error)) {   // gave up waiting
                stopWaiting()
                page?.invoke(JSONObject().put("failed", JSONObject().put("index", i).put("code", error.errorCodeName)
                    .put("how", "unreachable")).toString())
                onFailed?.invoke(i, "unreachable")
                onTrouble?.invoke(PlaybackException("Can't reach StormAmp", error, PlaybackException.ERROR_CODE_IO_NETWORK_CONNECTION_FAILED))
                return
            }
            stopWaiting()
            // a Tidal song you have in the library: its copy plays instead (static/tidal.js pvSong)
            val fb = if (t != null && t.tidal.isNotEmpty()) t.json.optJSONObject("fallback") else null
            val more = i < p.mediaItemCount - 1
            val how = when {
                fb != null -> "fallback"
                t != null && t.tidal.isNotEmpty() && ++tidalFails >= 3 -> "stop"
                more -> "skip"
                else -> "last"
            }
            PlayLog.add("so: $how")
            // the screens first, while the queue there still has the Tidal song at i
            page?.invoke(JSONObject().put("failed", JSONObject().put("index", i).put("code", error.errorCodeName)
                .put("how", how)).toString())
            onFailed?.invoke(i, how)
            when (how) {
                "fallback" -> {
                    val copy = Track(fb!!)
                    orig = orig?.map { if (runCatching { JSONObject(it).optString("ratingKey") }.getOrNull() == t!!.rk) fb.toString() else it }
                    p.replaceMediaItem(i, copy.item())
                    p.prepare(); p.play()
                }
                "skip" -> { p.seekTo(i + 1, 0); p.prepare(); p.play() }
            }
        }
    }

    private fun afterQueueChange() { applyLevel(); fetchInfo(); fetchAhead(); saveSoon(); sendState(); radioTopUp() }

    // ------------------------------------------------------------------ loudness
    // Plex's gain targets a quiet reference level, so most tracks are turned down a few dB.
    // Tracks Plex hasn't analysed get about the library's typical gain (as on the web).
    private const val FALLBACK_DB = -7.0
    private class Gain(val gain: Double?, val album: Double?)
    private val gains = ConcurrentHashMap<String, Gain>()

    private fun levelFor(i: Int): Float {
        if (level == "off") return 1f
        val p = player ?: return 1f
        val t = trackAt(p, i) ?: return 1f
        fun same(k: Int) = t.albumKey.isNotEmpty() && trackAt(p, k)?.albumKey == t.albumKey
        val album = level == "album" || (level == "auto" && !shuffled && (same(i - 1) || same(i + 1)))
        val g = gains[t.rk]
        val db = (if (album) g?.album ?: g?.gain else g?.gain ?: g?.album) ?: FALLBACK_DB
        return 10.0.pow(min(db, 0.0) / 20).toFloat()  // only ever turned down
    }

    private fun applyLevel() { player?.let { it.volume = userVolume * levelFor(it.currentMediaItemIndex) } }

    /** Loudness for this track and the next, so the next one starts at the right level. */
    private fun fetchInfo() {
        val p = player ?: return
        val i = p.currentMediaItemIndex
        val want = listOf(i, p.nextMediaItemIndex).filter { it in 0 until p.mediaItemCount }
            .mapNotNull { Track.of(p.getMediaItemAt(it))?.takeIf { t -> t.tidal.isEmpty() && !t.hidden }?.rk }   // (Tidal's, the phone's and lent ones: no Plex loudness)
            .filter { it.isNotEmpty() && !gains.containsKey(it) }
        for (rk in want) io.execute {
            runCatching { Server.getObject("/api/track/$rk") }.onSuccess { o ->
                fun num(k: String) = if (o.isNull(k)) null else o.optDouble(k)
                gains[rk] = Gain(num("gain"), num("albumGain"))
                main.post { applyLevel() }
            }
        }
    }

    // ------------------------------------------------------------------ Plex Now Playing
    // Each play of a track is its own Plex session, ended with "stopped" before the next.
    private class Play(val t: Track, val id: Int) { var atMs = 0L; var left = false }
    private var playSeq = 0
    private var current: Play? = null   // what's being played now
    private var reported: Play? = null  // what Plex last heard about (not yet stopped)

    private fun newPlay() {
        reportStopped()
        val p = player ?: return
        current = p.currentMediaItem?.let { Track.of(it) }?.let { Play(it, ++playSeq) }
        reportSoon()
    }

    private val reportTask = Runnable { reportNow() }
    private fun reportSoon() { main.removeCallbacks(reportTask); main.postDelayed(reportTask, 400) }

    private fun reportNow() {
        main.removeCallbacks(reportTask)
        val p = player ?: return
        val play = current ?: return
        // (Plex hears only of its own; a book's go to Audiobookshelf, whatever Plex hears)
        if ((!report && !play.t.rk.startsWith("abs-")) || play.t.durationMs <= 0 || play.t.tidal.isNotEmpty() || play.t.hidden) return   // (the phone's own songs, and ones lent by another phone: never told)
        val state = if (p.isPlaying || (p.playWhenReady && p.playbackState == Player.STATE_BUFFERING)) "playing" else "paused"
        play.atMs = p.currentPosition
        send(play, state, play.atMs)
        reported = play
        if (state == "playing") main.postDelayed(reportTask, 10000)  // every 10 s while playing
    }

    private fun reportStopped() {
        main.removeCallbacks(reportTask)
        val r = reported ?: return
        reported = null
        if (r === current && !r.left) player?.let { r.atMs = it.currentPosition }
        send(r, "stopped", r.atMs)
    }

    private fun send(play: Play, state: String, atMs: Long) {
        if (play.t.hidden) return   // (a song on the phone, or lent by another: the server never hears of it)
        val body = JSONObject()
            .put("ratingKey", play.t.rk).put("state", state)
            .put("time", atMs.coerceIn(0, play.t.durationMs)).put("duration", play.t.durationMs)
            .put("device", Server.deviceId).put("name", "StormAmp on ${Build.MODEL}").put("platform", "Android")
        val book = play.t.rk.startsWith("abs-")
        val t = atMs.coerceIn(0, play.t.durationMs)
        reports.execute {
            val e = runCatching { Server.post("/api/timeline", body) }.exceptionOrNull()
            // a book's, with the server out of reach: kept, and sent once a report gets through (BookPlaces)
            if (e == null) { if (book) BookPlaces.forget(play.t.rk); BookPlaces.flush() }
            else if (book && BookPlaces.keepable(e)) BookPlaces.keep(play.t.rk, t, play.t.durationMs)
        }
    }

    // ------------------------------------------------------------------ tracks kept ahead
    // The next few tracks are fetched into the cache one at a time while online, like the
    // web app's "Keep tracks ahead", so the music carries on through a dead zone.
    @Volatile private var aheadGen = 0
    @Volatile private var writer: CacheWriter? = null

    private fun fetchAhead() {
        val p = player ?: return
        if (p.currentTimeline.isEmpty) return  // nothing queued (an empty timeline's "next" is nonsense)
        val urls = mutableListOf<String>()
        var j = p.currentMediaItemIndex
        for (k in 0 until aheadCount) {
            j = p.currentTimeline.getNextWindowIndex(j, if (p.repeatMode == Player.REPEAT_MODE_ALL) Player.REPEAT_MODE_ALL else Player.REPEAT_MODE_OFF, false)
            if (j == C.INDEX_UNSET || p.repeatMode == Player.REPEAT_MODE_ONE) break
            Track.of(p.getMediaItemAt(j))?.let {
                if (it.hidden) return@let                   // (on the phone already; a lent one is never kept: Lend)
                if (it.tidal.isNotEmpty()) urls.add(it.streamUrl())
                else if (Downloads.file(it.rk) == null) urls.add(Server.streamUrl(it.rk).let { u -> if (smallStream()) converted(u) else u })
            }
        }
        warmArt(p)
        val gen = ++aheadGen
        writer?.cancel()
        ahead.execute {
            for (u in urls) {
                if (gen != aheadGen) return@execute
                val w = CacheWriter(data.createDataSource(), DataSpec(android.net.Uri.parse(u)), null, null)
                writer = w
                runCatching { w.cache() }
            }
        }
    }

    /**
     * The covers of this song and the next few, fetched onto the phone before they're wanted, so
     * the car has the right picture the moment the song changes rather than waiting on the
     * server mid-drive (2026-11-20: the car kept showing the song before's cover when one
     * couldn't be fetched in time). Covers already there cost nothing.
     */
    private fun warmArt(p: Player) {
        val c = Server.app
        var j = p.currentMediaItemIndex
        for (k in 0..aheadCount) {
            if (j !in 0 until p.mediaItemCount) break
            ArtProvider.warm(c, p.getMediaItemAt(j).mediaMetadata.artworkUri)
            j = p.currentTimeline.getNextWindowIndex(j, Player.REPEAT_MODE_OFF, false)
            if (j == C.INDEX_UNSET) break
        }
    }

    // ------------------------------------------------------------------ remembered queue
    // Kept in a file, so the queue (and where you were) is back when the app or the car
    // starts again, paused.
    private var savedFile: File? = null
    private val saveTask = Runnable { save() }
    private fun saveSoon() { main.removeCallbacks(saveTask); main.postDelayed(saveTask, 2000) }

    private fun save() {
        val p = player ?: return
        val f = savedFile ?: return
        if (p.mediaItemCount == 0) { f.delete(); return }
        // its "pos" is where you are now; "qf": the list it fills from (QueueFill), so it carries on through it after a restart
        val qf = fBase?.let { b -> JSONObject().put("base", JSONArray(b.joinToString(",", "[", "]"))).put("order", JSONArray(fOrder)).put("k", fK)
            // (the order of each time round, for the numbers: 1 is the one above, not written twice)
            .put("ords", JSONArray().also { a -> fOrds?.forEach { x -> a.put(if (x == null) JSONObject.NULL else if (x === fOrder) 1 else JSONArray(x)) } }) }
        val text = state(true).let { t -> if (qf == null) t else t.dropLast(1) + ",\"qf\":" + qf + "}" }
        io.execute { runCatching { File(f.path + ".tmp").apply { writeText(text) }.renameTo(f) } }
    }

    private fun savePosition(p: Player) { if (p.mediaItemCount > 0) save() }

    private fun restore(c: Context, p: ExoPlayer) {
        val f = File(c.filesDir, "queue.json")
        savedFile = f
        if (p.mediaItemCount > 0 || !f.exists()) return
        runCatching {
            val o = JSONObject(f.readText())
            val a = o.getJSONArray("queue")
            val list = (0 until a.length()).map { Track(a.getJSONObject(it)).item() }
            if (list.isEmpty()) return
            from = o.optString("from"); shuffled = o.optBoolean("shuffled"); orig = origOf(o)
            fromPhone = o.optBoolean("fromPhone") || a.length() > 0 && (0 until a.length()).any { Track(a.getJSONObject(it)).hidden }
            fromPage = true
            p.setMediaItems(list, o.optInt("index").coerceIn(0, list.size - 1), (o.optDouble("pos", 0.0) * 1000).toLong())
            fromPage = false
            p.repeatMode = when (o.optString("repeat")) { "all" -> Player.REPEAT_MODE_ALL; "one" -> Player.REPEAT_MODE_ONE; else -> Player.REPEAT_MODE_OFF }
            // the list it fills from (QueueFill), if it was kept; else it's made from the queue at the next refill
            o.optJSONObject("qf")?.let { qf ->
                val b = qf.optJSONArray("base"); val ord = qf.optJSONArray("order")
                if (b != null && ord != null && b.length() > 0) {
                    fBase = (0 until b.length()).map { b.getJSONObject(it).toString() }
                    fOrder = (0 until ord.length()).map { ord.optInt(it) }.filter { it in 0 until b.length() }
                    fK = qf.optInt("k").coerceIn(0, fOrder.size)
                    o.optJSONArray("passAt")?.let { a -> fPassAt = (0 until a.length()).map { a.optInt(it) }.filter { it > 0 && it < list.size }.toMutableList() }
                    fRadioAt = if (o.isNull("radioAt")) null else o.optInt("radioAt", -1).takeIf { it in 0..list.size }
                    fOrds = qf.optJSONArray("ords")?.takeIf { it.length() > 0 }?.let { a -> MutableList(a.length()) { n ->
                        a.optJSONArray(n)?.let { x -> (0 until x.length()).map { x.optInt(it) }.filter { it in 0 until b.length() } } ?: if (a.optInt(n) == 1) fOrder else null } }
                }
            }
            // not prepared: nothing is fetched until ▶
        }
        snapshot = state(true)
    }

    /** The remembered queue, for Android's "resume playback" (e.g. the car starting up). */
    fun savedQueue(): Triple<List<MediaItem>, Int, Long>? {
        val p = player ?: return null
        if (p.mediaItemCount == 0) return null
        return Triple((0 until p.mediaItemCount).map { p.getMediaItemAt(it) }, p.currentMediaItemIndex, p.currentPosition)
    }
}
