@file:androidx.annotation.OptIn(androidx.media3.common.util.UnstableApi::class)
package io.github.stormamp.wear

import android.app.PendingIntent
import android.content.ComponentName
import android.content.Context
import android.content.Intent
import android.content.pm.ApplicationInfo
import android.content.pm.PackageManager
import android.graphics.Bitmap
import android.graphics.BitmapFactory
import android.media.AudioManager
import android.net.Uri
import android.os.Handler
import android.os.Looper
import android.os.Process
import android.util.Log
import androidx.media3.common.AudioAttributes
import androidx.media3.common.C
import androidx.media3.common.MediaItem
import androidx.media3.common.MediaMetadata
import androidx.media3.common.Player
import androidx.media3.datasource.DefaultDataSource
import androidx.media3.datasource.DefaultHttpDataSource
import androidx.media3.datasource.ResolvingDataSource
import androidx.media3.exoplayer.ExoPlayer
import androidx.media3.exoplayer.source.DefaultMediaSourceFactory
import androidx.media3.session.MediaController
import androidx.media3.session.MediaSession
import androidx.media3.session.MediaSessionService
import androidx.media3.session.SessionToken
import org.json.JSONArray
import org.json.JSONObject

/**
 * The watch's own player (2026-11-11): songs kept on the watch (Store), or streamed from StormAmp
 * when they aren't, through Bluetooth earbuds or headphones, or the watch's own speaker while
 * Speaker.allowed (Library › Settings; on unless turned off: with it off and no earbuds connected
 * it waits, and the watch offers to connect some). A media session of its own, so the earbuds'
 * buttons and the watch's own media controls work too: only those, the watch's own parts and StormAmp
 * itself, not any app on the watch (WatchCallers, as the phone's Callers.kt).
 */
class WatchPlayback : MediaSessionService() {
    private var session: MediaSession? = null
    private var speaker = true
    private val speakerChanged = { swap() }

    override fun onCreate() {
        super.onCreate()
        speaker = Speaker.allowed(this)
        val open = PendingIntent.getActivity(this, 0, Intent(this, MainActivity::class.java),
            PendingIntent.FLAG_IMMUTABLE or PendingIntent.FLAG_UPDATE_CURRENT)
        session = MediaSession.Builder(this, build(speaker)).setSessionActivity(open).setCallback(gate).build()
        Speaker.listen(speakerChanged)
    }

    private fun build(speaker: Boolean): ExoPlayer {
        val c = applicationContext
        // the server's address and the watch's sign-in, added as each song's asked for (they may change)
        val http = DefaultHttpDataSource.Factory().setUserAgent("StormAmpWatch").setAllowCrossProtocolRedirects(true)
        val resolving = ResolvingDataSource.Factory(http) { spec ->
            val u = spec.uri.toString()
            if (u.startsWith("stormamp:")) spec.withUri(Uri.parse(Account.url(c, u.removePrefix("stormamp:"))))
                .withAdditionalHeaders(mapOf("Cookie" to Account.cookie(c)))
            else spec
        }
        return ExoPlayer.Builder(this)
            .setMediaSourceFactory(DefaultMediaSourceFactory(DefaultDataSource.Factory(this, resolving)))
            .setAudioAttributes(AudioAttributes.Builder().setUsage(C.USAGE_MEDIA).setContentType(C.AUDIO_CONTENT_TYPE_MUSIC).build(), true)
            .setHandleAudioBecomingNoisy(true)
            .setSuppressPlaybackOnUnsuitableOutput(!speaker)    // (speaker off, no earbuds: waits, and Wear OS offers to connect some)
            .build()
    }

    /** The speaker setting changed: a new player (it's fixed when one's made), carrying on where the old one was. */
    private fun swap() {
        val s = session ?: return
        val now = Speaker.allowed(this)
        if (now == speaker) return
        speaker = now
        val old = s.player
        val items = (0 until old.mediaItemCount).map { old.getMediaItemAt(it) }
        val p = build(now)
        p.shuffleModeEnabled = old.shuffleModeEnabled
        p.repeatMode = old.repeatMode
        if (items.isNotEmpty()) {
            p.setMediaItems(items, old.currentMediaItemIndex.coerceIn(0, items.size - 1), old.currentPosition.coerceAtLeast(0))
            p.prepare()
        }
        p.playWhenReady = old.playWhenReady
        s.player = p
        old.release()
    }

    // (only the watch's own parts and StormAmp itself: WatchCallers. Audit 2026-11-27, L25: any app on the watch could)
    private val gate = object : MediaSession.Callback {
        override fun onConnect(session: MediaSession, controller: MediaSession.ControllerInfo): MediaSession.ConnectionResult =
            if (!WatchCallers.allowed(this@WatchPlayback, controller.packageName, controller.uid, controller.isTrusted))
                MediaSession.ConnectionResult.reject()
            else MediaSession.ConnectionResult.AcceptedResultBuilder(session).build()
    }

    override fun onGetSession(info: MediaSession.ControllerInfo) = session

    override fun onTaskRemoved(rootIntent: Intent?) {
        val p = session?.player
        if (p == null || !p.playWhenReady || p.mediaItemCount == 0) stopSelf()
    }

    override fun onDestroy() {
        Speaker.unlisten(speakerChanged)
        session?.run { player.release(); release() }
        session = null
        super.onDestroy()
    }
}

/**
 * Which other apps may use the watch's own player (WatchPlayback's media session): the watch's own parts (its
 * media controls, the earbuds' buttons, the Assistant), StormAmp itself, and a few Google apps that may have come
 * from the Play Store; not any app on the watch. The same rule as the phone's Callers.kt: a name is only taken when
 * it's the asking app's own (by its uid), and a Google name only from the real thing. One turned away is logged
 * (tag StormAmpCallers), once each.
 */
object WatchCallers {
    private const val TAG = "StormAmpCallers"
    private val refused = java.util.Collections.newSetFromMap(java.util.concurrent.ConcurrentHashMap<String, Boolean>())

    fun allowed(c: Context, pkg: String?, uid: Int, trusted: Boolean): Boolean {
        val ok = callerAllowed(Facts(c), pkg, uid, trusted)
        if (!ok && refused.add("${pkg ?: "?"}/$uid")) Log.i(TAG, "Turned away ${pkg ?: "an unnamed app"} (uid $uid)")
        return ok
    }

    private class Facts(val c: Context) : CallerFacts {
        override val myUid get() = Process.myUid()
        override val myPackage: String get() = c.packageName
        override fun packagesFor(uid: Int): List<String>? =
            try { c.packageManager.getPackagesForUid(uid)?.toList() } catch (e: Exception) { null }
        override fun isSystem(pkg: String) = try {
            c.packageManager.getApplicationInfo(pkg, 0).flags and (ApplicationInfo.FLAG_SYSTEM or ApplicationInfo.FLAG_UPDATED_SYSTEM_APP) != 0
        } catch (e: Exception) { false }
        override fun fromPlayStore(pkg: String) =
            try { c.packageManager.getInstallSourceInfo(pkg).installingPackageName == "com.android.vending" } catch (e: Exception) { false }
        override fun signedAsPlayServices(pkg: String) =
            try { c.packageManager.checkSignatures(pkg, "com.google.android.gms") == PackageManager.SIGNATURE_MATCH } catch (e: Exception) { false }
    }
}

/** What WatchCallers needs to know of the app asking (the watch's PackageManager; stand-ins in the tests). */
internal interface CallerFacts {
    val myUid: Int
    val myPackage: String
    /** The apps with this uid (null: Android won't say). */
    fun packagesFor(uid: Int): List<String>?
    fun isSystem(pkg: String): Boolean
    fun fromPlayStore(pkg: String): Boolean
    fun signedAsPlayServices(pkg: String): Boolean
}

/** Google's apps that may be on the watch from the Play Store rather than with it (the phone's list, Callers.kt). */
internal val GOOGLE_CALLERS = setOf(
    "com.google.android.googlequicksearchbox",          // the Assistant
    "com.google.android.wearable.app",
    "com.google.android.apps.wear.companion",
)
// (a controller Android didn't name, with no uid: media3 gives it this. Let in, as on the phone, or such controls stop)
private const val UNNAMED_CALLER = "android.media.session.MediaController"

/** May this app (by package; `uid` if known, -1 if not; `trusted`: Android says it may control media) use the player? */
internal fun callerAllowed(f: CallerFacts, pkg: String?, uid: Int, trusted: Boolean): Boolean {
    if (trusted || uid == f.myUid || uid == Process.SYSTEM_UID || (pkg == UNNAMED_CALLER && uid < 0)) return true
    if (pkg == null) return false
    // (a name taken only if it's the asking app's own; not known, or Android won't say: taken as yes, as on the phone)
    if (uid >= 0) { val names = f.packagesFor(uid); if (names != null && pkg !in names) return false }
    return pkg == f.myPackage || f.isSystem(pkg) ||
        (pkg in GOOGLE_CALLERS && (uid < 0 || f.fromPlayStore(pkg) || f.signedAsPlayServices(pkg)))
}

/** Whether the watch plays through its own speaker when no earbuds are connected (on unless turned off). */
object Speaker {
    private val listeners = LinkedHashSet<() -> Unit>()
    fun listen(f: () -> Unit) { listeners.add(f) }
    fun unlisten(f: () -> Unit) { listeners.remove(f) }
    fun allowed(c: Context) = c.getSharedPreferences("players", Context.MODE_PRIVATE).getBoolean("speaker", true)
    fun set(c: Context, on: Boolean) {
        c.getSharedPreferences("players", Context.MODE_PRIVATE).edit().putBoolean("speaker", on).apply()
        listeners.toList().forEach { it() }
    }
}

/** The watch's player as the screens see it: the same shape of state as the phone's (Link), and its commands. */
object WatchHub {
    private val main = Handler(Looper.getMainLooper())
    private var controller: MediaController? = null
    private var asking = false
    private val then = ArrayList<(MediaController) -> Unit>()
    private var app: Context? = null
    var art: Bitmap? = null; private set
    private var artKey = ""

    private val listener = object : Player.Listener {
        override fun onEvents(player: Player, events: Player.Events) {
            cover(); Players.changed()
            if (events.contains(Player.EVENT_MEDIA_ITEM_TRANSITION) || events.contains(Player.EVENT_IS_PLAYING_CHANGED)) app?.let { PlayerTile.refresh(it) }
        }
    }

    private fun with(c: Context, f: (MediaController) -> Unit) {
        app = c.applicationContext
        controller?.let { return f(it) }
        then.add(f)
        if (asking) return
        asking = true
        val a = c.applicationContext
        val fut = MediaController.Builder(a, SessionToken(a, ComponentName(a, WatchPlayback::class.java))).buildAsync()
        fut.addListener({
            asking = false
            val m = runCatching { fut.get() }.getOrNull() ?: return@addListener
            controller = m
            m.addListener(listener)
            val all = then.toList(); then.clear()
            all.forEach { it(m) }
            Players.changed()
        }, { main.post(it) })
    }

    /** Connected again (a screen opened): what the watch's player is doing, if it's running. */
    fun connect(c: Context) = with(c) { }

    /** Songs (the server's tracks) to play on the watch, from `start`. */
    fun play(c: Context, title: String, tracks: List<JSONObject>, start: Int, shuffle: Boolean) {
        val items = tracks.map { t ->
            val rk = t.optString("ratingKey")
            val f = Store.file(c, rk)
            MediaItem.Builder().setMediaId(rk + "|" + t.optString("albumKey"))
                .setUri(f?.let { Uri.fromFile(it) } ?: Uri.parse("stormamp:/api/stream/$rk?fmt=mp3&kbps=${Store.KBPS}&whole=1"))
                .setMediaMetadata(MediaMetadata.Builder().setTitle(t.optString("title")).setArtist(t.optString("artist"))
                    .setAlbumTitle(t.optString("album")).setStation(title).build())
                .build()
        }
        if (items.isEmpty()) return
        Players.setOnWatch(c, true)
        with(c) { m ->
            m.shuffleModeEnabled = shuffle
            m.setMediaItems(items, if (shuffle) (items.indices).random() else start.coerceIn(0, items.size - 1), 0)
            m.prepare(); m.play()
        }
    }

    /** ▶ with nothing queued on the watch (2026-11-20): the person's favourite playlist, shuffled (its id from the
     *  server, or the one last heard of with no connection), or with none chosen, one of today's For You mixes at
     *  random, in its own order. A note on the watch when there's neither. */
    fun playIdle(c: Context) {
        val app = c.applicationContext
        val kept = app.getSharedPreferences("players", Context.MODE_PRIVATE)
        Store.io.execute {
            val fav = runCatching { JSONObject(Account.get(app, "/api/prefs")).optString("favourite") }
                .onSuccess { kept.edit().putString("favourite", it).apply() }
                .getOrElse { kept.getString("favourite", "") }.orEmpty().takeIf { it.isNotEmpty() && it != "null" }
            if (fav != null) { main.post { playPlaylist(app, fav, shuffle = true) }; return@execute }
            val why = runCatching {
                val mixes = JSONObject(Account.get(app, "/api/foryou")).optJSONArray("mixes")
                if (mixes == null || mixes.length() == 0) return@runCatching "No favourite playlist, and no For You mixes yet"
                val mix = mixes.getJSONObject(kotlin.random.Random.nextInt(mixes.length()))
                val d = JSONObject(Account.get(app, "/api/foryou/mix?id=" + Uri.encode(mix.optString("id"))))
                val t = tracksOf(JSONObject().put("tracks", d.optJSONArray("tracks") ?: JSONArray()))
                if (t.isEmpty()) return@runCatching "That mix has nothing to play"
                main.post { play(app, d.optJSONObject("mix")?.optString("title") ?: mix.optString("title"), t, 0, false) }
                null
            }.getOrElse { "Nothing queued and no favourite playlist, and For You needs a connection" }
            if (why != null) main.post { android.widget.Toast.makeText(app, why, android.widget.Toast.LENGTH_LONG).show() }
        }
    }

    /** A playlist (by the server's id) on the watch: kept on it, or read from the server (off the main thread). */
    fun playPlaylist(c: Context, id: String, shuffle: Boolean) {
        Store.list(c, id)?.let { l -> return play(c, l.optString("title"), tracksOf(l), 0, shuffle) }
        Store.io.execute {
            val o = runCatching { JSONObject(Account.get(c, "/api/playlists/$id")) }.getOrNull() ?: return@execute
            val t = tracksOf(JSONObject().put("tracks", o.optJSONArray("items") ?: JSONArray()))
            main.post { play(c, o.optJSONObject("playlist")?.optString("title") ?: "", t, 0, shuffle) }
        }
    }

    fun tracksOf(o: JSONObject): List<JSONObject> {
        val a = o.optJSONArray("tracks") ?: return emptyList()
        return (0 until a.length()).map { a.getJSONObject(it) }.filter { isLibraryTrack(it.optString("ratingKey")) }
    }

    fun command(c: Context, o: JSONObject) = with(c) { m ->
        when (o.optString("c")) {
            "toggle" -> if (m.mediaItemCount == 0) playIdle(c)
                else if (m.playWhenReady) m.pause() else { if (m.playbackState == Player.STATE_IDLE) m.prepare(); m.play() }
            "pause" -> m.pause()
            "next" -> m.seekToNext()
            "prev" -> m.seekToPrevious()
            "jump" -> o.optInt("i", -1).takeIf { it in 0 until m.mediaItemCount }?.let { m.seekTo(it, 0); m.play() }
            "shuffle" -> m.shuffleModeEnabled = !m.shuffleModeEnabled
            "repeat" -> m.repeatMode = nextRepeat(m.repeatMode)
            "vol" -> c.getSystemService(AudioManager::class.java)?.adjustStreamVolume(AudioManager.STREAM_MUSIC,
                if (o.optInt("d") >= 0) AudioManager.ADJUST_RAISE else AudioManager.ADJUST_LOWER, 0)
        }
        main.postDelayed({ Players.changed() }, 200)
    }

    /** The same shape as the phone's (WearLink.stateJson). */
    fun state(): JSONObject? {
        val m = controller ?: return null
        val o = JSONObject()
        val item = m.currentMediaItem
        if (m.mediaItemCount == 0 || item == null) return o.put("idle", true)
        val md = m.mediaMetadata
        val am = app?.getSystemService(AudioManager::class.java)
        val vol = am?.let { it.getStreamVolume(AudioManager.STREAM_MUSIC).toDouble() / it.getStreamMaxVolume(AudioManager.STREAM_MUSIC).coerceAtLeast(1) } ?: 1.0
        return o.put("title", md.title?.toString() ?: "").put("artist", md.artist?.toString() ?: "")
            .put("playing", m.playWhenReady).put("buffering", m.playbackState == Player.STATE_BUFFERING)
            .put("pos", m.currentPosition.coerceAtLeast(0)).put("dur", m.duration.takeIf { it > 0 } ?: 0)
            .put("repeat", repeatName(m.repeatMode))
            .put("shuffle", m.shuffleModeEnabled).put("vol", vol).put("away", "").put("index", m.currentMediaItemIndex)
            .put("watch", true)
    }

    fun position(): Long = controller?.currentPosition ?: 0

    /** (only if the watch's player is running: not started just to pause it) */
    fun pauseIfRunning() { controller?.pause() }

    /** The queue, the same shape as the phone's. */
    fun queue(): JSONObject? {
        val m = controller ?: return null
        if (m.mediaItemCount == 0) return null
        val (from, to) = queueWindow(m.currentMediaItemIndex, m.mediaItemCount)
        val a = JSONArray()
        for (i in from until to) m.getMediaItemAt(i).mediaMetadata.let { a.put(JSONObject().put("t", it.title?.toString() ?: "").put("a", it.artist?.toString() ?: "")) }
        return JSONObject().put("from", from).put("count", m.mediaItemCount).put("items", a)
    }

    /** The song's cover: kept on the watch, or from the server. */
    private fun cover() {
        val c = app ?: return
        val key = controller?.currentMediaItem?.mediaId?.substringAfter('|').orEmpty()
        if (key == artKey) return
        artKey = key; art = null
        if (key.isEmpty()) return
        Store.io.execute {
            val b = runCatching {
                Store.cover(c, key)?.let { BitmapFactory.decodeFile(it.path) }
                    ?: Account.bytes(c, "/api/thumb?a=$key&s=240").let { BitmapFactory.decodeByteArray(it, 0, it.size) }
            }.getOrNull()
            main.post { if (artKey == key) { art = b; Players.changed() } }
        }
    }
}

/** Repeat's button: off, then all, then this song, then off again. */
internal fun nextRepeat(mode: Int) = when (mode) { Player.REPEAT_MODE_OFF -> Player.REPEAT_MODE_ALL; Player.REPEAT_MODE_ALL -> Player.REPEAT_MODE_ONE; else -> Player.REPEAT_MODE_OFF }

/** Repeat as the phone's state says it ("off", "all", "one"). */
internal fun repeatName(mode: Int) = when (mode) { Player.REPEAT_MODE_ALL -> "all"; Player.REPEAT_MODE_ONE -> "one"; else -> "off" }

/** The part of the queue sent to the screens, as the phone's WearLink.queueJson: from 20 before the song playing,
 *  at most 300 songs. (from, to), `to` not included. */
internal fun queueWindow(current: Int, count: Int): Pair<Int, Int> {
    val from = (current - 20).coerceAtLeast(0)
    return from to (from + 300).coerceAtMost(count)
}

/** Which player the watch's screens show and drive: the phone's (Link) or the watch's own (WatchHub). */
object Players {
    private val main = Handler(Looper.getMainLooper())
    private val listeners = LinkedHashSet<() -> Unit>()
    fun listen(f: () -> Unit) { listeners.add(f) }
    fun unlisten(f: () -> Unit) { listeners.remove(f) }
    fun changed() = main.post { listeners.toList().forEach { it() } }

    @Volatile private var onWatch: Boolean? = null
    fun onWatch(c: Context): Boolean = onWatch ?: c.getSharedPreferences("players", Context.MODE_PRIVATE).getBoolean("watch", false).also { onWatch = it }
    fun setOnWatch(c: Context, w: Boolean) {
        if (onWatch(c) == w) return
        onWatch = w
        c.getSharedPreferences("players", Context.MODE_PRIVATE).edit().putBoolean("watch", w).apply()
        if (w) Link.command("pause")                        // (one at a time: the phone's paused when the watch plays)
        else WatchHub.pauseIfRunning()
        changed()
    }

    fun state(c: Context) = if (onWatch(c)) WatchHub.state() else Link.state
    fun art(c: Context) = if (onWatch(c)) WatchHub.art else Link.art
    fun queue(c: Context) = if (onWatch(c)) WatchHub.queue() else Link.queue
    fun position(c: Context) = if (onWatch(c)) WatchHub.position() else Link.position()
    fun command(c: Context, o: JSONObject) = if (onWatch(c)) WatchHub.command(c, o) else Link.command(o)
    fun command(c: Context, name: String) = command(c, JSONObject().put("c", name))
}
