package io.github.stormamp

import android.content.Context
import android.net.Uri
import android.os.Handler
import android.os.Looper
import androidx.mediarouter.media.MediaRouteSelector
import androidx.mediarouter.media.MediaRouter
import com.google.android.gms.cast.CastMediaControlIntent
import com.google.android.gms.cast.MediaInfo
import com.google.android.gms.cast.MediaMetadata
import com.google.android.gms.cast.MediaQueueItem
import com.google.android.gms.cast.MediaSeekOptions
import com.google.android.gms.cast.MediaStatus
import com.google.android.gms.cast.framework.CastContext
import com.google.android.gms.cast.framework.CastOptions
import com.google.android.gms.cast.framework.CastSession
import com.google.android.gms.cast.framework.OptionsProvider
import com.google.android.gms.cast.framework.SessionManagerListener
import com.google.android.gms.cast.framework.SessionProvider
import com.google.android.gms.cast.framework.media.CastMediaOptions
import com.google.android.gms.cast.framework.media.RemoteMediaClient
import com.google.android.gms.common.images.WebImage
import org.json.JSONArray
import org.json.JSONObject
import java.util.concurrent.CountDownLatch
import java.util.concurrent.TimeUnit

/**
 * Chromecasts, for "Play on…" (static/cast.js does the rest: what to give the Chromecast and
 * when). This finds the ones on the network while the app's screens are open, connects to
 * one, and passes on what the page asks (load a queue, add to it, play, seek...) and what the
 * Chromecast says it's doing. The Chromecast fetches the songs from StormAmp itself, with a
 * stream key in their addresses; it carries on with what it has with the app closed, and
 * Google's own notification controls it then.
 */
object CastLink {
    private val main = Handler(Looper.getMainLooper())
    /** The page: gets {"routes"}, {"connected"}, {"status"} and {"failed"} as JSON (window.ppeCast). */
    var page: ((String) -> Unit)? = null
    private var ctx: CastContext? = null
    private var router: MediaRouter? = null
    private var selector: MediaRouteSelector? = null
    private var looking = false
    private var waiting = false   // connecting, for the page

    private fun tell(o: JSONObject) { page?.invoke(o.toString()) }

    /** The page has opened: find Chromecasts (while it's open). On the main thread. */
    fun start(c: Context) {
        if (ctx == null) {
            val cc = runCatching { @Suppress("DEPRECATION") CastContext.getSharedInstance(c.applicationContext) }.getOrNull()
            if (cc == null) { tell(JSONObject().put("routes", JSONArray())); return }   // (no Google Play services)
            ctx = cc
            cc.sessionManager.addSessionManagerListener(sessions, CastSession::class.java)
            router = MediaRouter.getInstance(c.applicationContext)
            selector = MediaRouteSelector.Builder()
                .addControlCategory(CastMediaControlIntent.categoryForCast(CastMediaControlIntent.DEFAULT_MEDIA_RECEIVER_APPLICATION_ID)).build()
        }
        resume()
        session()?.let { attach(it) }
        report()
    }
    fun resume() {
        val r = router ?: return
        if (!looking) { r.addCallback(selector!!, found, MediaRouter.CALLBACK_FLAG_REQUEST_DISCOVERY); looking = true }
        sendRoutes()
        report()   // (casting may have started while the screens were closed)
    }
    /** The screens closed: stop looking (casting carries on). */
    fun pause() { router?.let { if (looking) { it.removeCallback(found); looking = false } } }

    private val found = object : MediaRouter.Callback() {
        override fun onRouteAdded(r: MediaRouter, route: MediaRouter.RouteInfo) = sendRoutes()
        override fun onRouteRemoved(r: MediaRouter, route: MediaRouter.RouteInfo) = sendRoutes()
        override fun onRouteChanged(r: MediaRouter, route: MediaRouter.RouteInfo) = sendRoutes()
    }
    private fun routes(): List<MediaRouter.RouteInfo> {
        val r = router ?: return emptyList()
        val sel = selector ?: return emptyList()
        return r.routes.filter { !it.isDefault && !it.isBluetooth && it.isEnabled && it.matchesSelector(sel) }
    }
    private fun sendRoutes() {
        val a = JSONArray()
        for (rt in routes()) a.put(JSONObject().put("id", rt.id).put("name", rt.name))
        tell(JSONObject().put("routes", a))
    }

    fun connect(id: String) {
        val rt = routes().firstOrNull { it.id == id }
        if (rt == null) { tell(JSONObject().put("connected", false)); return }
        waiting = true
        router?.selectRoute(rt)
    }
    fun end() { ctx?.sessionManager?.endCurrentSession(true) }

    // ------------------------------------------------------------------ the session
    private fun session(): CastSession? = ctx?.sessionManager?.currentCastSession
    /** Playing on a Chromecast (the updater leaves it be). */
    fun casting() = session() != null
    private fun client(): RemoteMediaClient? = session()?.remoteMediaClient
    private var attached: RemoteMediaClient? = null
    private val media = object : RemoteMediaClient.Callback() {
        override fun onStatusUpdated() = report()
        override fun onQueueStatusUpdated() = report()
        override fun onMetadataUpdated() = report()
    }
    /** Where it's up to, every second: the page shows the position, and without this it would have to
     *  count the seconds itself between reports and drift away from the Chromecast. */
    private val ticks = RemoteMediaClient.ProgressListener { pos, dur -> tick(pos, dur) }
    private fun detach() {
        attached?.unregisterCallback(media)
        attached?.removeProgressListener(ticks)
        attached = null
    }
    private fun attach(s: CastSession) {
        val c = s.remoteMediaClient ?: return
        if (attached === c) return
        detach()
        c.registerCallback(media)
        c.addProgressListener(ticks, 1000)
        attached = c
    }
    private val sessions = object : SessionManagerListener<CastSession> {
        override fun onSessionStarted(s: CastSession, id: String) { attach(s); connected(true); report() }
        override fun onSessionResumed(s: CastSession, wasSuspended: Boolean) { attach(s); report() }
        override fun onSessionStartFailed(s: CastSession, error: Int) { connected(false) }
        // the page keeps the queue unless casting has really stopped ("ended"), so being out of
        // touch for a moment (suspended, resuming) doesn't lose control of what's playing
        override fun onSessionEnded(s: CastSession, error: Int) {
            detach()
            main.removeCallbacks(beat)
            if (Controlling.onCast) Controlling.set(null, "")   // (the media session is this phone's again)
            tell(JSONObject().put("status", JSONObject.NULL).put("ended", true))
        }
        override fun onSessionStarting(s: CastSession) {}
        override fun onSessionEnding(s: CastSession) {}
        override fun onSessionResuming(s: CastSession, id: String) {}
        override fun onSessionResumeFailed(s: CastSession, error: Int) {}
        override fun onSessionSuspended(s: CastSession, reason: Int) { report() }
    }
    private fun connected(ok: Boolean) {
        if (!waiting) return
        waiting = false
        tell(JSONObject().put("connected", ok))
    }

    /** Controlling.set(CAST): what is it doing? (on the main thread) */
    fun wake() { main.post { report() } }

    /** The phone's media session (Away) driving the Chromecast: play, pause, next, prev, seek,
     *  repeat. Called on the main thread, so it's run there rather than waited for. */
    fun fromSession(cmd: String, arg: Any?) {
        if (cmd !in setOf("play", "pause", "next", "prev", "seek", "repeat", "volume")) return
        val json = if (arg == null) "null" else if (arg is String) JSONObject.quote(arg) else arg.toString()
        main.post { runCatching { run(cmd, json) } }
    }

    /** What the Chromecast is doing, for the phone's media session (Controlling/Away): the song as
     *  the app's own player describes one, so the lock screen, the car and the notification show it
     *  - and the app keeps a foreground service, which is what stops Android freezing it. */
    private fun pushSession() {
        if (!Controlling.onCast) return
        val s = session()
        val c = s?.remoteMediaClient
        val ms = c?.mediaStatus
        val mi = c?.mediaInfo
        val who = s?.castDevice?.friendlyName ?: ""
        val idle = mi == null || ms == null || ms.playerState == MediaStatus.PLAYER_STATE_IDLE ||
            ms.playerState == MediaStatus.PLAYER_STATE_UNKNOWN
        if (s == null || !s.isConnected || idle) { Controlling.fromCast(null, who); return }
        val md = mi!!.metadata
        val dur = if (c!!.streamDuration > 0) c.streamDuration / 1000.0 else 0.0
        val track = JSONObject()
            .put("ratingKey", mi.customData?.optString("rk") ?: "")
            .put("title", md?.getString(MediaMetadata.KEY_TITLE) ?: "")
            .put("artist", md?.getString(MediaMetadata.KEY_ARTIST) ?: "")
            .put("album", md?.getString(MediaMetadata.KEY_ALBUM_TITLE) ?: "")
            .put("albumKey", mi.customData?.optString("ak") ?: "")
            .put("duration", (dur * 1000).toLong())
        Controlling.fromCast(JSONObject()
            .put("track", track)
            .put("playing", ms!!.playerState != MediaStatus.PLAYER_STATE_PAUSED)
            .put("pos", c.approximateStreamPosition / 1000.0)
            .put("dur", dur)
            .put("volume", runCatching { s.volume }.getOrDefault(1.0))
            .put("repeat", when (ms.queueRepeatMode) {
                MediaStatus.REPEAT_MODE_REPEAT_ALL, MediaStatus.REPEAT_MODE_REPEAT_ALL_AND_SHUFFLE -> "all"
                MediaStatus.REPEAT_MODE_REPEAT_SINGLE -> "one"
                else -> "off"
            }), who)
    }

    // what it's doing, as cast.js wants it (its status())
    private val beat = Runnable { report() }
    private fun tick(pos: Long, dur: Long) {
        val c = client() ?: return
        val ms = c.mediaStatus ?: return
        val mi = c.mediaInfo ?: return
        if (ms.playerState == MediaStatus.PLAYER_STATE_IDLE || ms.playerState == MediaStatus.PLAYER_STATE_UNKNOWN) return
        pushSession()
        tell(JSONObject().put("tick", JSONObject()
            .put("pos", pos / 1000.0)
            .put("dur", if (dur > 0) dur / 1000.0 else 0.0)
            .put("playing", ms.playerState != MediaStatus.PLAYER_STATE_PAUSED)
            .put("currentId", mi.customData?.opt("id") ?: JSONObject.NULL)))
    }
    private fun report() {
        main.removeCallbacks(beat)
        val s = session()
        val c = s?.remoteMediaClient
        if (s == null || !s.isConnected || c == null) { pushSession(); tell(JSONObject().put("status", JSONObject.NULL)); return }
        val ms = c.mediaStatus
        val mi = c.mediaInfo
        val md = mi?.metadata
        val idle = mi == null || ms == null || ms.playerState == MediaStatus.PLAYER_STATE_IDLE || ms.playerState == MediaStatus.PLAYER_STATE_UNKNOWN
        val st = JSONObject()
            .put("name", s.castDevice?.friendlyName ?: "Chromecast")
            .put("playing", !idle && ms!!.playerState != MediaStatus.PLAYER_STATE_PAUSED)
            .put("idle", idle)
            .put("pos", c.approximateStreamPosition / 1000.0)
            .put("dur", if (c.streamDuration > 0) c.streamDuration / 1000.0 else 0.0)
            .put("volume", runCatching { s.volume }.getOrDefault(1.0))
            .put("currentId", mi?.customData?.opt("id") ?: JSONObject.NULL)
            .put("meta", if (mi == null) JSONObject.NULL else JSONObject()
                .put("title", md?.getString(MediaMetadata.KEY_TITLE) ?: "")
                .put("artist", md?.getString(MediaMetadata.KEY_ARTIST) ?: "")
                .put("album", md?.getString(MediaMetadata.KEY_ALBUM_TITLE) ?: "")
                .put("rk", mi.customData?.optString("rk") ?: "")
                .put("ak", mi.customData?.optString("ak") ?: ""))
        val items = ms?.queueItems
        if (items != null) {
            val a = JSONArray()
            for (q in items) {
                val qm = q.media
                val qd = qm?.metadata
                a.put(JSONObject().put("itemId", q.itemId).put("id", qm?.customData?.opt("id") ?: JSONObject.NULL)
                    .put("rk", qm?.customData?.optString("rk") ?: "")
                    .put("ak", qm?.customData?.optString("ak") ?: "")
                    .put("secs", qm?.customData?.optDouble("secs", 0.0) ?: 0.0)
                    .put("title", qd?.getString(MediaMetadata.KEY_TITLE) ?: "")
                    .put("artist", qd?.getString(MediaMetadata.KEY_ARTIST) ?: "")
                    .put("album", qd?.getString(MediaMetadata.KEY_ALBUM_TITLE) ?: ""))
            }
            st.put("items", a)
        }
        pushSession()
        tell(JSONObject().put("status", st))
        if (!idle) main.postDelayed(beat, 10000)   // (now and then, so the position stays right)
    }

    // ------------------------------------------------------------------ from the page
    private fun repeatMode(s: String?) = when (s) {
        "all" -> MediaStatus.REPEAT_MODE_REPEAT_ALL; "one" -> MediaStatus.REPEAT_MODE_REPEAT_SINGLE; else -> MediaStatus.REPEAT_MODE_REPEAT_OFF
    }
    private fun item(x: JSONObject): MediaQueueItem {
        val md = MediaMetadata(MediaMetadata.MEDIA_TYPE_MUSIC_TRACK)
        md.putString(MediaMetadata.KEY_TITLE, x.optString("title"))
        md.putString(MediaMetadata.KEY_ARTIST, x.optString("artist"))
        md.putString(MediaMetadata.KEY_ALBUM_TITLE, x.optString("album"))
        x.optString("image").takeIf { it.isNotEmpty() }?.let { md.addImage(WebImage(Uri.parse(it))) }
        val info = MediaInfo.Builder(x.getString("url"))
            .setStreamType(MediaInfo.STREAM_TYPE_BUFFERED)
            .setContentType(x.optString("type", "audio/mpeg"))
            .setMetadata(md)
            .apply { val d = x.optDouble("duration", 0.0); if (d > 0) setStreamDuration((d * 1000).toLong()) }
            .setCustomData(JSONObject().put("id", x.opt("id")).put("rk", x.optString("rk"))
                .put("ak", x.optString("ak")).put("secs", x.optDouble("secs", 0.0)))
            .build()
        return MediaQueueItem.Builder(info).setAutoplay(true).setPreloadTime(20.0).build()
    }
    private fun items(a: JSONArray) = Array(a.length()) { item(a.getJSONObject(it)) }

    /** A request from the page (cast.js), on the bridge's thread: done on the main thread.
     *  Returns {} once it's been sent, or {"error"}; the Chromecast refusing it later comes
     *  to the page as {"failed"}. */
    fun command(name: String, argJson: String): String {
        var out = "{}"
        val done = CountDownLatch(1)
        main.post {
            out = runCatching { run(name, argJson); "{}" }.getOrElse { JSONObject().put("error", it.message ?: it.toString()).toString() }
            done.countDown()
        }
        if (!done.await(10, TimeUnit.SECONDS)) return JSONObject().put("error", "the app didn't answer").toString()
        return out
    }
    private fun run(name: String, argJson: String) {
        if (name == "status") { report(); return }   // (the page asking afresh: back on screen, or refused)
        val s = session() ?: throw IllegalStateException("not connected to a Chromecast")
        val c = s.remoteMediaClient ?: throw IllegalStateException("the Chromecast isn't ready")
        val arg = runCatching { JSONObject("{\"a\":$argJson}").opt("a") }.getOrNull()
        var pauseAfter = false
        val pending = when (name) {
            "load" -> {
                val a = arg as JSONObject
                pauseAfter = !a.optBoolean("play", true)
                c.queueLoad(items(a.getJSONArray("items")), a.optInt("start"), repeatMode(a.optString("repeat")),
                    (a.optDouble("at", 0.0) * 1000).toLong(), null)
            }
            "insert" -> {
                val a = arg as JSONObject
                val before = if (a.isNull("before")) MediaQueueItem.INVALID_ITEM_ID else a.optInt("before")
                c.queueInsertItems(items(a.getJSONArray("items")), before, null)
            }
            "play" -> c.play()
            "pause" -> c.pause()
            // (Repeat One: the song again, as Hub.skip)
            "next", "prev" -> if (c.mediaStatus?.queueRepeatMode == MediaStatus.REPEAT_MODE_REPEAT_SINGLE)
                c.seek(MediaSeekOptions.Builder().setPosition(0).build())
                else if (name == "next") c.queueNext(null) else c.queuePrev(null)
            "jump" -> c.queueJumpToItem((arg as Number).toInt(), null)
            "repeat" -> c.queueSetRepeatMode(repeatMode(arg as? String), null)
            "seek" -> c.seek(MediaSeekOptions.Builder().setPosition(((arg as Number).toDouble() * 1000).toLong()).build())
            "volume" -> { s.volume = (arg as Number).toDouble().coerceIn(0.0, 1.0); null }
            else -> null
        }
        pending?.setResultCallback { r ->
            if (!r.status.isSuccess) tell(JSONObject().put("failed", r.status.statusMessage ?: "error ${r.status.statusCode}"))
            else if (pauseAfter) c.pause()
        }
    }
}

/** Google's Cast library asks this how to cast (AndroidManifest.xml): to Google's own media
 *  player on the Chromecast. Its own notification and media session are off: StormAmp's own
 *  (Controlling/Away) shows what's casting and drives it, which also keeps the app out of the
 *  cached-and-frozen state Android would otherwise put it in while casting. */
class CastSetup : OptionsProvider {
    override fun getCastOptions(c: Context): CastOptions = CastOptions.Builder()
        .setReceiverApplicationId(CastMediaControlIntent.DEFAULT_MEDIA_RECEIVER_APPLICATION_ID)
        .setCastMediaOptions(CastMediaOptions.Builder()
            .setNotificationOptions(null)
            .setMediaSessionEnabled(false)
            .build())
        .build()
    override fun getAdditionalSessionProviders(c: Context): List<SessionProvider>? = null
}
