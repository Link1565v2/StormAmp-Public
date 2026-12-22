package io.github.stormamp

import android.content.ComponentName
import android.content.Context
import android.graphics.Bitmap
import android.graphics.BitmapFactory
import android.media.AudioManager
import android.net.Uri
import android.os.Handler
import android.os.Looper
import android.os.SystemClock
import android.util.Log
import androidx.media3.common.Player
import androidx.media3.session.MediaController
import androidx.media3.session.SessionToken
import com.google.android.gms.wearable.MessageEvent
import com.google.android.gms.wearable.Wearable
import com.google.android.gms.wearable.WearableListenerService
import org.json.JSONArray
import org.json.JSONObject
import java.io.ByteArrayOutputStream
import java.util.concurrent.Executors

/**
 * StormAmp on a watch (2026-11-11; the watch's side is the `wear` module): the watch's screens
 * show and drive the player as the phone's media session has it (this phone's own, or the one
 * being controlled: Controlling.kt), through the watch's link to the phone (Google's Wearable
 * messages, which only pass between this app and its own watch app, signed with the same key).
 *
 * Nothing is sent unless a watch has its StormAmp screens open: it says "hello" when they open
 * and every minute while they stay open, and is sent the player's state (when it changes, and
 * every 10 s for the position and the phone's volume), the cover, and the queue. A watch with
 * StormAmp's tile says "hello" with "tile" when the tile's drawn, and is then sent the state and
 * cover when they change (only then: no position, no queue) for 12 hours, so the tile keeps up
 * (Wear OS 6 no longer tells a tile it's been swiped to, to ask then).
 *
 * Messages (paths under /stormamp):
 *  watch -> phone  hello; cmd {c: toggle|play|pause|next|prev|seek(ms)|jump(i)|vol(d: +1/-1)|shuffle|repeat|favourite}
 *  phone -> watch  state {...: [stateJson]}; art/<id> (a JPEG); queue {items: [{t, a}], at}
 */
object WearLink {
    private const val TAG = "StormAmpWear"
    private const val OPEN_MS = 90_000L                    // a watch not heard from in this long has closed its screens
    private val main = Handler(Looper.getMainLooper())
    private val work = Executors.newSingleThreadExecutor()
    private val watches = HashMap<String, Long>()          // (main thread) node id -> when last heard from
    private const val TILE_MS = 12 * 3600_000L
    private val tiles = HashMap<String, Long>()            // node id -> when its tile last asked
    private val artSent = HashMap<String, String>()        // node -> the cover it has
    private val queueSent = HashMap<String, String>()      // node -> the queue it has
    private var service: PlaybackService? = null
    private var player: Player? = null
    private var lastState = ""
    private var stoppedAt = 0L                             // (0: never played; -1: playing now)

    private val listener = object : Player.Listener {
        override fun onEvents(player: Player, events: Player.Events) {
            soon()
            WearLibrary.fromChanged()                              // (the Recent tile's playlists)
            // started playing after a minute or more without: the watch told, to show its player
            if (events.contains(Player.EVENT_IS_PLAYING_CHANGED)) {
                val now = SystemClock.elapsedRealtime()
                if (player.isPlaying) {
                    if (stoppedAt == 0L || now - stoppedAt > 60_000)
                        WearLibrary.started(player.mediaMetadata.title?.toString() ?: "", player.mediaMetadata.artist?.toString() ?: "")
                    stoppedAt = -1L
                } else if (stoppedAt == -1L) stoppedAt = now
            }
        }
    }
    private val sendTask = Runnable { send() }
    private val tickTask = object : Runnable {
        override fun run() { send(force = true); if (open().isNotEmpty()) main.postDelayed(this, 10_000) }
    }

    /** The player service's player (again, when it's swapped for another's: PlaybackService.follow). */
    fun attach(s: PlaybackService, p: Player) = main.post {
        service = s
        if (player !== p) { player?.removeListener(listener); player = p; p.addListener(listener); queueSent.clear() }
        soon()
    }

    /** The player service has gone: watches told there's nothing playing. */
    fun detach() = main.post {
        player?.removeListener(listener); player = null; service = null
        send(force = true)
    }

    private fun open(): List<String> {
        val now = SystemClock.elapsedRealtime()
        watches.entries.removeAll { now - it.value > OPEN_MS }
        return watches.keys.toList()
    }

    private fun tileWatches(): List<String> {
        val now = SystemClock.elapsedRealtime()
        tiles.entries.removeAll { now - it.value > TILE_MS }
        return tiles.keys.toList()
    }

    private fun soon() { if (open().isEmpty() && tileWatches().isEmpty()) return; main.removeCallbacks(sendTask); main.postDelayed(sendTask, 150) }

    /** A watch's message (from [WearListener], on the main thread). */
    fun heard(c: Context, node: String, path: String, data: ByteArray) {
        if (WearLibrary.heard(c, node, path, data)) return            // (the library, the tile's recents, sign-in)
        if (path == "/stormamp/hello" && String(data) == "tile") {   // (the tile: not a screen open)
            tiles[node] = SystemClock.elapsedRealtime(); artSent.remove(node); lastState = ""; send(force = true); return
        }
        val fresh = node !in watches || SystemClock.elapsedRealtime() - (watches[node] ?: 0) > OPEN_MS
        watches[node] = SystemClock.elapsedRealtime()
        if (fresh) { artSent.remove(node); queueSent.remove(node) }
        main.removeCallbacks(tickTask); main.postDelayed(tickTask, 10_000)
        when (path) {
            "/stormamp/hello" -> { artSent.remove(node); queueSent.remove(node); send(force = true) }
            "/stormamp/cmd" -> runCatching { command(c, JSONObject(String(data))) }.onFailure { Log.w(TAG, "A watch's command: $it") }
        }
    }

    private fun command(c: Context, o: JSONObject) {
        val p = player
        val cmd = o.optString("c")
        if (p == null) {                                    // (the player isn't running: started for play)
            if (cmd == "toggle" || cmd == "play") wake(c) else send(force = true)
            return
        }
        val there = Controlling.id != null
        if (cmd != "vol") PlayLog.add("the watch sent: $cmd | ${PlayLog.where(p)}")
        // ▶ with nothing queued here (and not controlling another player): the favourite, or a For You mix
        val idle = !there && p.mediaItemCount == 0 && (cmd == "toggle" || cmd == "play")
        if (idle) PlayLog.add("the watch's play: nothing queued")
        when (cmd) {
            "toggle" -> if (idle) service?.wearPlayIdle() else if (p.playWhenReady) p.pause() else play(p)
            "play" -> if (idle) service?.wearPlayIdle() else play(p)
            "pause" -> p.pause()
            "next" -> p.seekToNext()
            "prev" -> p.seekToPrevious()
            "seek" -> p.seekTo(o.optLong("ms").coerceAtLeast(0))
            "jump" -> if (!there) o.optInt("i", -1).takeIf { it in 0 until p.mediaItemCount }?.let { p.seekTo(it, 0); play(p) }
            "vol" -> volume(c, if (o.optInt("d") >= 0) 1 else -1)
            "shuffle", "repeat", "favourite" -> service?.wearCommand(cmd)
        }
        main.removeCallbacks(sendTask); main.postDelayed(sendTask, 300)
    }

    private fun play(p: Player) { if (p.playbackState == Player.STATE_IDLE) p.prepare(); p.play() }

    /** The phone's own volume (as the watch's own media controls do), or the controlled player's. */
    private fun volume(c: Context, d: Int) {
        if (Controlling.id != null) {
            val v = Controlling.state?.optDouble("volume")?.takeIf { !it.isNaN() } ?: 1.0
            Controlling.command("volume", (v + d * 0.05).coerceIn(0.0, 1.0))
        } else c.getSystemService(AudioManager::class.java)?.adjustStreamVolume(AudioManager.STREAM_MUSIC,
            if (d > 0) AudioManager.ADJUST_RAISE else AudioManager.ADJUST_LOWER, 0)
    }

    /** Nothing running on the phone: the player service started, and told to play (what was playing last). */
    private fun wake(c: Context) {
        val app = c.applicationContext
        val f = MediaController.Builder(app, SessionToken(app, ComponentName(app, PlaybackService::class.java))).buildAsync()
        f.addListener({
            val m = runCatching { f.get() }.getOrNull() ?: return@addListener
            // (the queue last played is back as the player starts: none, and the favourite or a mix plays instead)
            if (m.mediaItemCount == 0 && Controlling.id == null) { service?.wearPlayIdle(); m.release(); return@addListener }
            runCatching { if (m.playbackState == Player.STATE_IDLE) m.prepare(); m.play() }
                .onFailure { Log.w(TAG, "Couldn't start playing for the watch: $it") }
            main.postDelayed({ m.release() }, 3000)
        }, { main.post(it) })
    }

    private fun stateJson(): JSONObject {
        val p = player
        val o = JSONObject()
        if (p == null || p.mediaItemCount == 0 || p.currentMediaItem == null) return o.put("idle", true)
        val m = p.mediaMetadata
        val there = Controlling.id != null
        val am = Server.app.getSystemService(AudioManager::class.java)
        val vol = if (there) (Controlling.state?.optDouble("volume")?.takeIf { !it.isNaN() } ?: 1.0)
            else am?.let { it.getStreamVolume(AudioManager.STREAM_MUSIC).toDouble() / it.getStreamMaxVolume(AudioManager.STREAM_MUSIC).coerceAtLeast(1) } ?: 1.0
        return o.put("title", m.title?.toString() ?: "").put("artist", m.artist?.toString() ?: "")
            .put("album", m.albumTitle?.toString() ?: "")
            .put("playing", p.playWhenReady).put("buffering", p.playbackState == Player.STATE_BUFFERING)
            .put("pos", p.currentPosition.coerceAtLeast(0)).put("dur", p.duration.takeIf { it > 0 } ?: 0)
            .put("repeat", when (p.repeatMode) { Player.REPEAT_MODE_ALL -> "all"; Player.REPEAT_MODE_ONE -> "one"; else -> "off" })
            .put("shuffle", if (there) Controlling.shuffled() else Hub.shuffled)
            .put("vol", vol).put("away", if (there) Controlling.name else "")
            .put("index", if (there) -1 else p.currentMediaItemIndex)
            .put("art", m.artworkUri?.toString() ?: "")
    }

    /** The state to each open watch (only when it's changed, unless [force]), with the cover and queue they lack. */
    private fun send(force: Boolean = false) {
        val screens = open()
        val to = (screens + tileWatches()).distinct()
        if (to.isEmpty()) return
        val st = stateJson()
        val text = st.toString()
        val key = JSONObject(text).apply { remove("pos") }.toString()     // (the position alone: sent with the 10 s tick)
        if (force || key != lastState) {
            lastState = key
            for (n in to) post(n, "/stormamp/state", text.toByteArray())
        }
        val art = st.optString("art")
        val needArt = to.filter { artSent[it] != art }
        if (needArt.isNotEmpty() && art.isNotEmpty()) {
            needArt.forEach { artSent[it] = art }
            work.execute {
                val jpeg = cover(Uri.parse(art)) ?: return@execute
                val id = art.hashCode().toUInt().toString(16)
                main.post { for (n in needArt) if (artSent[n] == art) post(n, "/stormamp/art/$id", jpeg) }
            }
        }
        val p = player
        val q = if (p == null || Controlling.id != null) "" else queueJson(p)
        for (n in screens) if (queueSent[n] != q) { queueSent[n] = q; post(n, "/stormamp/queue", q.toByteArray()) }
    }

    /** The queue (titles and artists), at most 300 from just before the song playing. */
    private fun queueJson(p: Player): String {
        val from = (p.currentMediaItemIndex - 20).coerceAtLeast(0)
        val to = (from + 300).coerceAtMost(p.mediaItemCount)
        val items = JSONArray()
        for (i in from until to) {
            val m = p.getMediaItemAt(i).mediaMetadata
            items.put(JSONObject().put("t", m.title?.toString() ?: "").put("a", m.artist?.toString() ?: ""))
        }
        return JSONObject().put("from", from).put("count", p.mediaItemCount).put("items", items).toString()
    }

    /** The cover, small enough for a watch (about 320 px, a JPEG well under the messages' size limit). */
    private fun cover(uri: Uri): ByteArray? = try {
        val bytes = Server.app.contentResolver.openInputStream(uri)?.use { it.readBytes() }
        bytes?.let {
            val b0 = BitmapFactory.decodeByteArray(it, 0, it.size) ?: return null
            val s = 320f / maxOf(b0.width, b0.height)
            val b = if (s < 1f) Bitmap.createScaledBitmap(b0, (b0.width * s).toInt().coerceAtLeast(1), (b0.height * s).toInt().coerceAtLeast(1), true) else b0
            ByteArrayOutputStream().also { o -> b.compress(Bitmap.CompressFormat.JPEG, 82, o) }.toByteArray()
        }
    } catch (e: Exception) { Log.w(TAG, "No cover for the watch: $e"); null }

    private fun post(node: String, path: String, data: ByteArray) {
        Wearable.getMessageClient(Server.app).sendMessage(node, path, data)
            .addOnFailureListener { Log.w(TAG, "Couldn't reach the watch: $it") }
    }
}

/** The watch's messages arriving (Google Play services starts this when one comes, even with the app closed). */
class WearListener : WearableListenerService() {
    override fun onMessageReceived(e: MessageEvent) {
        if (!e.path.startsWith("/stormamp/")) return
        val node = e.sourceNodeId; val path = e.path; val data = e.data ?: ByteArray(0)
        Handler(Looper.getMainLooper()).post { Server.init(applicationContext); WearLink.heard(applicationContext, node, path, data) }
    }
}
