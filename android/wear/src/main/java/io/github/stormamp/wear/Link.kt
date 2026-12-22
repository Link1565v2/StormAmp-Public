package io.github.stormamp.wear

import android.content.Context
import android.graphics.Bitmap
import android.graphics.BitmapFactory
import android.os.Handler
import android.os.Looper
import android.os.SystemClock
import android.util.Log
import com.google.android.gms.wearable.MessageClient
import com.google.android.gms.wearable.MessageEvent
import com.google.android.gms.wearable.Wearable
import org.json.JSONObject

/**
 * The watch's link to StormAmp on the phone (its side is the phone app's WearLink.kt): while the
 * screens are open it says "hello" (then every minute), is sent the player's state, the cover and
 * the queue, and sends the buttons' commands.
 */
object Link : MessageClient.OnMessageReceivedListener {
    private const val TAG = "StormAmpWatch"
    private val main = Handler(Looper.getMainLooper())

    enum class Status { LOOKING, NO_PHONE, NO_ANSWER, OK }
    var status = Status.LOOKING; private set
    /** The phone's player (WearLink.stateJson), and when it came (for the position since). */
    var state: JSONObject? = null; private set
    var stateAt = 0L; private set
    var art: Bitmap? = null; private set
    private var artId: String? = null
    var queue: JSONObject? = null; private set
    /** The phone's library lists asked for (browse), by id; small covers by their id (thumb); the Recent tile's playlists. */
    val lists = HashMap<String, JSONObject>()
    val thumbs = object : LinkedHashMap<String, Bitmap>(64, 0.75f, true) {
        override fun removeEldestEntry(e: MutableMap.MutableEntry<String, Bitmap>?) = size > 80
    }
    private val thumbAsked = HashMap<String, Long>()          // id -> when asked (no answer in 30 s: asked again, next time it's wanted)
    var recent: JSONObject? = null; private set

    private val listeners = LinkedHashSet<() -> Unit>()
    private var phone: String? = null
    private var app: Context? = null
    private var opens = 0

    private val helloTask = object : Runnable {
        override fun run() { hello(); main.postDelayed(this, 60_000) }
    }
    private val answerTask = Runnable { if (state == null) { status = Status.NO_ANSWER; changed() } }

    fun listen(f: () -> Unit) { listeners.add(f) }
    fun unlisten(f: () -> Unit) { listeners.remove(f) }
    private val tileTask = Runnable { app?.let { PlayerTile.refresh(it); RecentTile.refresh(it) } }
    private fun changed() {
        listeners.toList().forEach { it() }
        main.removeCallbacks(tileTask); main.postDelayed(tileTask, 400)   // (the tile too: PlayerTile)
    }

    /** The tile, or Google's messages arriving with no screen open (WatchListener): the app's context, no more. */
    fun attach(c: Context) { if (app == null) app = c.applicationContext }

    /** The tile's shown: the phone asked for the player again unless it was lately (it then sends its changes for 12 hours: WearLink). */
    fun freshen(c: Context) {
        attach(c)
        if (state == null || SystemClock.elapsedRealtime() - helloAt > 30_000) hello(tile = true)
    }

    /** A screen opened (each open has its [close]). */
    fun open(c: Context) {
        app = c.applicationContext
        if (opens++ == 0) {
            Wearable.getMessageClient(c.applicationContext).addListener(this)
            main.removeCallbacks(helloTask); main.post(helloTask)
        }
    }

    fun close() {
        if (--opens > 0) return
        opens = 0
        main.removeCallbacks(helloTask); main.removeCallbacks(answerTask)
        app?.let { Wearable.getMessageClient(it).removeListener(this) }
    }

    /** The phone found (the nearest of the watch's connected devices) and told the screens are open. */
    private var helloAt = 0L
    private fun hello(then: (() -> Unit)? = null, tile: Boolean = false) {
        val c = app ?: return
        helloAt = SystemClock.elapsedRealtime()
        Wearable.getNodeClient(c).connectedNodes.addOnSuccessListener { nodes ->
            val n = nodes.firstOrNull { it.isNearby } ?: nodes.firstOrNull()
            if (n == null) { phone = null; status = Status.NO_PHONE; changed(); return@addOnSuccessListener }
            phone = n.id
            send("/stormamp/hello", if (tile) "tile".toByteArray() else ByteArray(0))   // ("tile": WearLink keeps it told)
            then?.invoke()
            if (state == null) { main.removeCallbacks(answerTask); main.postDelayed(answerTask, 5000) }
        }.addOnFailureListener { Log.w(TAG, "No phone: $it"); status = Status.NO_PHONE; changed() }
    }

    fun command(o: JSONObject) {
        val data = o.toString().toByteArray()
        if (phone == null) { hello(then = { send("/stormamp/cmd", data) }); return }   // (found first)
        send("/stormamp/cmd", data)
    }
    fun command(c: String) = command(JSONObject().put("c", c))

    /** One of the library's messages to the phone (WearLibrary there), the phone found first if need be. */
    fun ask(c: Context, path: String, o: JSONObject = JSONObject()) {
        attach(c)
        val data = o.toString().toByteArray()
        if (phone == null) hello(then = { send(path, data) }) else send(path, data)
    }
    fun browse(c: Context, id: String) = ask(c, "/stormamp/browse", JSONObject().put("id", id))
    fun playOnPhone(c: Context, id: String) = ask(c, "/stormamp/playid", JSONObject().put("id", id))
    fun askRecent(c: Context) = ask(c, "/stormamp/recent")
    /** A cover (the phone's address for it), small: from the phone the first time, then kept. */
    fun thumb(c: Context, u: String): Bitmap? {
        if (u.isEmpty()) return null
        val id = thumbId(u)
        thumbs[id]?.let { return it }
        val now = SystemClock.elapsedRealtime()
        if (now - (thumbAsked[id] ?: -60_000L) > 30_000) { thumbAsked[id] = now; ask(c, "/stormamp/thumb", JSONObject().put("u", u)) }
        return null
    }

    private fun send(path: String, data: ByteArray) {
        val c = app ?: return
        val to = phone ?: return
        Wearable.getMessageClient(c).sendMessage(to, path, data)
            .addOnFailureListener { Log.w(TAG, "Couldn't reach the phone: $it"); status = Status.NO_PHONE; changed() }
    }

    override fun onMessageReceived(e: MessageEvent) {
        val path = e.path; val data = e.data ?: ByteArray(0)
        val art = if (path.startsWith("/stormamp/art/")) runCatching { BitmapFactory.decodeByteArray(data, 0, data.size) }.getOrNull() else null
        main.post {
            when {
                path == "/stormamp/state" -> runCatching { JSONObject(String(data)) }.getOrNull()?.let {
                    state = it; stateAt = SystemClock.elapsedRealtime(); status = Status.OK
                    // (another song's cover: not shown on this one; its own follows)
                    val id = it.optString("art").takeIf { a -> a.isNotEmpty() }?.let(::thumbId)
                    if (id != artId) { this.art = null; artId = id }
                }
                path.startsWith("/stormamp/art/") -> if (art != null && path.substringAfterLast('/') == artId) this.art = art
                path == "/stormamp/queue" -> queue = if (data.isEmpty()) null else runCatching { JSONObject(String(data)) }.getOrNull()
                path == "/stormamp/list" -> runCatching { JSONObject(String(data)) }.getOrNull()?.let { lists[it.optString("id")] = it }
                path.startsWith("/stormamp/thumb/") -> runCatching { BitmapFactory.decodeByteArray(data, 0, data.size) }.getOrNull()
                    ?.let { val id = path.substringAfterLast('/'); thumbs[id] = it; thumbAsked.remove(id) }
                path == "/stormamp/recent" -> runCatching { JSONObject(String(data)) }.getOrNull()?.let { recent = it; app?.let { c -> RecentTile.refresh(c) } }
                path == "/stormamp/account" -> runCatching { JSONObject(String(data)) }.getOrNull()?.let { a -> app?.let { Account.received(it, a) } }
                path == "/stormamp/started" -> runCatching { JSONObject(String(data)) }.getOrNull()?.let { a -> app?.let { Popup.started(it, a) } }
                else -> return@post
            }
            changed()
        }
    }

    /** Where the song's got to now: as the phone last said, plus the time since if it's playing. */
    fun position(): Long {
        val s = state ?: return 0
        return positionNow(s.optLong("pos"), s.optLong("dur"), s.optBoolean("playing"), s.optBoolean("buffering"), SystemClock.elapsedRealtime() - stateAt)
    }
}

/** A cover's id on the link (the phone's WearLibrary.thumbId and WearLink's art id are the same sum). */
internal fun thumbId(u: String) = u.hashCode().toUInt().toString(16)

/** Where the song's got to: `pos` as the phone said, plus `since` (ms) if it's playing and not buffering, no further than `dur`. */
internal fun positionNow(pos: Long, dur: Long, playing: Boolean, buffering: Boolean, since: Long): Long {
    val gone = if (playing && !buffering) since else 0
    return if (dur > 0) (pos + gone).coerceAtMost(dur) else pos + gone
}
