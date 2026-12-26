package io.github.stormamp

import android.os.Build
import android.os.Handler
import android.os.Looper
import android.provider.Settings
import org.json.JSONArray
import org.json.JSONObject

/**
 * Remote control, "Play on…" (like Spotify Connect; the server side is remote.py): this
 * phone's player is one of the person's players that their other StormAmp apps (a browser,
 * the TV) see and control, for as long as the player runs (the app open, or playing, or
 * paused in its notification), whether or not the app's screens are open.
 *
 * Its own thread holds a long poll open to the server for commands, and the player's
 * changes go to the server soon after they happen ([changed], from [Hub]).
 */
object Remote {
    private val main = Handler(Looper.getMainLooper())
    private const val KIND = "phone"
    private const val SPAN_BEFORE = 50
    private const val SPAN_AFTER = 1000
    @Volatile private var running = false
    // each start's own number: a loop from before a restart (still waiting on the server,
    // which an interrupt doesn't end) stops when it sees a newer one
    @Volatile private var gen = 0
    private var thread: Thread? = null
    private var after = -1
    // the queue last sent (a change of length or track sends it again)
    private var sentSig: String? = null

    val id: String get() = Server.deviceId

    /** As the person's apps show it: renamed from any of them, else the phone's own name. */
    private fun name(): String {
        val p = Server.app.getSharedPreferences(Server.PREFS, android.content.Context.MODE_PRIVATE)
        p.getString("remoteName", null)?.let { return it }
        val own = runCatching { Settings.Global.getString(Server.app.contentResolver, "device_name") }.getOrNull()
        return own?.takeIf { it.isNotBlank() } ?: Build.MODEL
    }

    fun start() {
        if (running) return
        running = true
        after = -1; sentSig = null
        val mine = ++gen
        thread = Thread({ loop(mine) }, "remote").apply { isDaemon = true; start() }
        main.postDelayed(beat, 15000)
        changed()
    }
    // (5 Dec 2026, Lend: the server works out which network this player is on from the address its state comes
    // from, so it's told again when the app moves between the home address and the web one)
    init { Server.homeListeners.add { main.post { changed() } } }

    /** Someone else is listening now (Hub.userChanged): they're signed in, so their apps see it. */
    fun restart() { if (running) { stop(); start() } }

    fun stop() {
        running = false
        thread?.interrupt(); thread = null
        main.removeCallbacks(send); main.removeCallbacks(beat)
    }

    // ------------------------------------------------------------------ to the server
    private val send = Runnable { sendNow() }
    /** The player changed: the server hears soon (several changes at once go as one). */
    fun changed() {
        if (!running) return
        main.removeCallbacks(send)
        main.postDelayed(send, 300)
    }
    // now and then while playing, so the position stays right
    private val beat = object : Runnable {
        override fun run() {
            if (!running) return
            if (Hub.player?.isPlaying == true || Controlling.onCast) changed()
            main.postDelayed(this, 15000)
        }
    }

    /** On the main thread (the player's); the call itself goes on [Hub.io]. */
    private fun sendNow() {
        if (!running || Server.base.isEmpty()) return
        val body = JSONObject().put("id", id).put("name", name()).put("kind", KIND)
            // (this player can fetch a lent song straight from a phone: Lend. Review 5 Dec 2026, M7: and says
            // first that it understands lent songs at all - it hides their names, Lend.shown - which a phone
            // now asks of any player before lending to it)
            .put("caps", JSONArray().put(LendRule.CAP).put(LendRule.CAP_DIRECT))
        val p = Hub.player
        val st = JSONObject()
        var queue: JSONObject? = null
        // (a queue with the phone's songs in it may be named after one of them: an album, a playlist file)
        val from = if (Hub.fromPhone || (p != null && (0 until p.mediaItemCount).any { Track.of(p.getMediaItemAt(it))?.hidden == true })) "On the Phone" else Hub.from
        if (p != null && p.mediaItemCount > 0) {
            val i = p.currentMediaItemIndex
            val t = Track.of(p.getMediaItemAt(i))
            val here = t?.local == true      // a song on the phone itself: nothing of it is told (LocalMusic)
            // (a song lent by another phone: said as one, with its length, never its name - Lend.shown)
            st.put("track", if (here) ONPHONE() else if (t != null && t.lent.isNotEmpty()) Lend.shown(t) else t?.let { tr ->
                JSONObject().put("ratingKey", tr.rk).put("title", tr.title).put("artist", tr.artist).put("album", tr.album)
                    .put("albumKey", tr.albumKey).put("duration", tr.durationMs)
                    .apply { if (tr.tidal.isNotEmpty()) put("tidal", tr.tidal).put("image", tr.image) }
            } ?: JSONObject.NULL)
            st.put("index", i).put("count", p.mediaItemCount)
            st.put("playing", p.playWhenReady && p.playbackState != androidx.media3.common.Player.STATE_ENDED &&
                p.playbackState != androidx.media3.common.Player.STATE_IDLE)
            st.put("pos", if (here) 0.0 else p.currentPosition / 1000.0)
            st.put("dur", if (here) 0.0 else if (p.duration == androidx.media3.common.C.TIME_UNSET) (t?.durationMs ?: 0) / 1000.0 else p.duration / 1000.0)
            val sig = "${p.mediaItemCount}:$i:${p.getMediaItemAt(0).mediaId}"
            if (sig != sentSig) {
                val a = maxOf(0, i - SPAN_BEFORE)
                val b = minOf(p.mediaItemCount, i + SPAN_AFTER)
                val arr = JSONArray()
                // (qn: each song's number in Up Next, for the one controlling this: static/remote.js)
                val nums = Hub.nums(p)
                for (k in a until b) {
                    val t1 = Track.of(p.getMediaItemAt(k))?.let { if (it.local) ONPHONE() else if (it.lent.isNotEmpty()) Lend.shown(it) else it.json } ?: JSONObject()
                    arr.put(if (nums == null) t1 else JSONObject().also { c -> for (n in t1.keys()) c.put(n, t1.get(n)); c.put("qn", nums.getOrElse(k) { 0 }) })
                }
                queue = JSONObject().put("tracks", arr).put("index", i - a).put("from", from).put("shuffled", Hub.shuffled)
                sentSig = sig
            }
        } else {
            st.put("track", JSONObject.NULL).put("index", -1).put("count", 0).put("playing", false).put("pos", 0).put("dur", 0)
            sentSig = null
        }
        st.put("from", from).put("shuffle", Hub.shuffled).put("repeat", Hub.repeatName())
            .put("volume", Hub.volume.toDouble())
        body.put("state", st)
        queue?.let { body.put("queue", it) }
        Hub.io.execute {
            runCatching { Server.post("/api/remote/state", body) }.onFailure { main.post { sentSig = null } }
        }
        sendCast()
    }

    // ------------------------------------------------------------------ the Chromecast
    // Nothing else can say what a Chromecast is playing: it fetches the songs itself, and plays
    // aren't reported to Plex while casting - so Activity had a gap exactly where the music was.
    // This phone says it, as a player of its own named after the speaker. "listed": false keeps it
    // out of "Play on…", where it would be a player that never answers (only the device holding the
    // cast session can tell it anything); static/remote.js does the same where the page is the
    // player (a browser), and this does it in the app, where the app is.
    private var castId: String? = null
    private var castSig: String? = null
    private fun sendCast() {
        if (!running || Server.base.isEmpty()) return
        val st = if (Controlling.onCast) Controlling.state else null
        val t = st?.optJSONObject("track")
        if (t == null && castId == null) return
        val who = Controlling.name.ifEmpty { "Chromecast" }
        val id = castId ?: ("cast-" + who.lowercase().replace(Regex("[^a-z0-9]+"), "-").trim('-').take(40).ifEmpty { "chromecast" })
        val out = JSONObject()
        if (t == null) {
            out.put("track", JSONObject.NULL).put("index", -1).put("count", 0).put("playing", false).put("pos", 0).put("dur", 0)
            castId = null; castSig = null
        } else {
            out.put("track", t).put("index", -1).put("count", 0).put("from", "")
                .put("playing", st.optBoolean("playing")).put("pos", Controlling.posNow())
                .put("dur", st.optDouble("dur")).put("repeat", st.optString("repeat", "off"))
            castId = id; castSig = t.optString("ratingKey") + "|" + st.optBoolean("playing")
        }
        val body = JSONObject().put("id", id).put("name", who).put("kind", "cast").put("listed", false).put("state", out)
        Hub.io.execute { runCatching { Server.post("/api/remote/state", body) } }
    }
    /** Controlling: the Chromecast's song or playing changed, so Activity hears now, not at the next beat. */
    fun castChanged(sig: String) {
        if (!running || sig == castSig) return
        changed()
    }

    /** What the person's other apps see for a song on the phone: that there is one, nothing more (no name,
     *  no tags, no file, no position). The queue keeps its length, so "jump to the 5th" still means the same. */
    private fun ONPHONE() = JSONObject().put("ratingKey", "").put("title", "On the Phone").put("artist", "").put("album", "")
        .put("onPhone", true)
    /** Tracks sent by the server: never a phone's link (only the phone itself makes those). A song lent by
     *  another of the person's phones (Lend, 5 Dec 2026) is taken, as only what a lent song has. */
    private fun ours(a: JSONArray) = JSONArray().also { o ->
        for (k in 0 until a.length()) a.optJSONObject(k)?.let { if (it.optBoolean("local") || it.has("lent")) Lend.received(it) else it }?.let(o::put)
    }

    // ------------------------------------------------------------------ from the server
    private fun loop(mine: Int) {
        while (running && mine == gen) {
            try {
                if (Server.base.isEmpty()) { Thread.sleep(30000); continue }
                val r = JSONObject(Server.getText("/api/remote/wait?id=${Server.enc(id)}&after=$after", 40000))
                if (mine != gen) return
                after = r.optInt("after", after)
                val cmds = r.optJSONArray("cmds") ?: JSONArray()
                for (k in 0 until cmds.length()) {
                    val c = cmds.getJSONObject(k)
                    val cmd = c.optString("cmd"); val arg = c.opt("arg")
                    main.post { runCatching { run(cmd, arg) }.onFailure { android.util.Log.w("Remote", "$cmd failed", it) } }
                }
                if (r.optBoolean("hello")) main.post { sentSig = null; sendNow() }   // (the server restarted: tell it again)
                else if (cmds.length() > 0) main.post { changed() }
            } catch (e: InterruptedException) {
                return
            } catch (e: SignInNeeded) {
                sleep(60000)
            } catch (e: Exception) {
                sleep(5000)   // (no connection, the server restarting)
            }
        }
    }

    private fun sleep(ms: Long) { try { Thread.sleep(ms) } catch (e: InterruptedException) { running = running } }

    /** On the main thread. */
    private fun run(cmd: String, arg: Any?) {
        val p = Hub.player ?: return
        val has = p.mediaItemCount > 0
        if (cmd != "volume") PlayLog.add("another StormAmp sent: $cmd${(arg as? Number)?.let { " $it" } ?: ""}")   // (the command's own line follows)
        when (cmd) {
            "play" -> if (has) Hub.command("play", "")
            "pause" -> if (has) Hub.command("pause", "")
            "toggle" -> if (has) Hub.command(if (p.playWhenReady) "pause" else "play", "")
            "next" -> if (has) Hub.command("next", if (arg == "on") "on" else "")
            "prev" -> if (has) Hub.command("prev", "")
            "seek" -> (arg as? Number)?.let { if (has) Hub.command("seek", it.toDouble().toString()) }
            "jump" -> (arg as? Number)?.toInt()?.let { if (it in 0 until p.mediaItemCount) Hub.command("jump", JSONObject().put("index", it).put("at", 0).toString()) }
            "shuffle" -> Hub.shuffle(arg == true)
            "repeat" -> (arg as? String)?.let { if (it in listOf("off", "all", "one")) Hub.command("repeat", it) }
            "volume" -> (arg as? Number)?.let { Hub.command("volume", it.toDouble().coerceIn(0.0, 1.0).toString()) }
            "load" -> (arg as? JSONObject)?.let { a ->
                val tracks = ours(a.optJSONArray("tracks") ?: return)
                if (tracks.length() == 0) return
                Hub.setQueue(JSONObject().put("tracks", tracks).put("index", a.optInt("index"))
                    .put("from", a.optString("from")).put("shuffled", a.optBoolean("shuffled"))
                    .put("at", a.optDouble("at", 0.0)).put("play", true).toString(), "another StormAmp")
                // (audit 18 Dec: ★ Favourite sent here says "shuffled and repeating": the load's own repeat, when it
                // names one, set as the "repeat" command above sets it; none named, it stays as it was)
                a.optString("repeat").let { if (it in listOf("off", "all", "one")) Hub.command("repeat", it) }
            }
            "add" -> (arg as? JSONObject)?.let { a ->
                val tracks = ours(a.optJSONArray("tracks") ?: return)
                if (tracks.length() > 0) Hub.addTracks(tracks, a.optBoolean("next"))
            }
            "remove" -> (arg as? JSONObject)?.optString("ratingKey")?.takeIf { it.isNotEmpty() }?.let {
                Hub.removeKey(it)   // (a party: party.py)
            }
            "stop" -> Hub.command("stop", "")
            "name" -> (arg as? String)?.trim()?.takeIf { it.isNotEmpty() }?.let {
                Server.app.getSharedPreferences(Server.PREFS, android.content.Context.MODE_PRIVATE).edit()
                    .putString("remoteName", it.take(60)).apply()
            }
        }
        changed()
    }
}
