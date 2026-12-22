@file:androidx.annotation.OptIn(androidx.media3.common.util.UnstableApi::class)
package io.github.stormamp

import android.os.Handler
import android.os.Looper
import android.os.SystemClock
import androidx.media3.common.C
import androidx.media3.common.DeviceInfo
import androidx.media3.common.MediaItem
import androidx.media3.common.MediaMetadata
import androidx.media3.common.Player
import androidx.media3.common.SimpleBasePlayer
import com.google.common.util.concurrent.Futures
import com.google.common.util.concurrent.ListenableFuture
import org.json.JSONArray
import org.json.JSONObject

/**
 * "Play on…" from this phone: while the screens control another of the person's players
 * (static/remote.js), the phone's media session (lock screen, notification, headset buttons,
 * the car) shows and drives that one instead of the phone's own player: [Away], swapped in
 * by PlaybackService. It carries on with the screens closed: it hears that player's state
 * from the server itself (remote.py's /api/remote/devices) and sends it commands.
 *
 * A Chromecast counts as one of them ([CAST]): it says what it's doing through CastLink
 * itself rather than through the server, and the session's buttons go back the same way.
 * It has to: with nothing in the media session while casting, the app has no foreground
 * service, Android leaves it cached, and a cached app is frozen - nothing heard from the
 * Chromecast, no control, until the screens are opened again.
 */
object Controlling {
    const val CAST = "cast"
    private val main = Handler(Looper.getMainLooper())
    /** The player being controlled (remote.py's id, or [CAST]), or null: this phone's own. */
    @Volatile var id: String? = null
        private set
    var name = ""
        private set
    /** What it last said (remote.py's state: track, playing, pos, dur, shuffle, repeat...),
     *  with its position as of [stateAt] (elapsedRealtime, ms). */
    var state: JSONObject? = null
        private set
    private var stateAt = 0L
    private var lost = 0L
    @Volatile private var gen = 0
    /** PlaybackService: the session's player follows (swapped, or redrawn). Main thread. */
    var onChange: (() -> Unit)? = null

    /** Controlling a Chromecast (CastLink says what it's doing, not the server). */
    val onCast get() = id == CAST

    /** From the screens (main thread): now controlling `newId` ("": this phone's own). */
    fun set(newId: String?, newName: String) {
        val nid = newId?.takeIf { it.isNotEmpty() }?.let { if (it.startsWith(CAST)) CAST else it }
        if (nid == id) { if (nid != null && newName.isNotEmpty()) name = newName; return }
        id = nid; name = newName; state = null; lost = 0
        // (5 Dec 2026: the phone's songs lent to that player are taken back. Review 5 Dec 2026, M5: not when the
        // screens said it's left playing by itself - "Leave It On…", Lend.leave - which keeps them until it
        // stops; controlling another player then takes them back.)
        if (nid == null) Lend.controlEnded() else Lend.controlStarted(nid)
        val mine = ++gen
        if (nid != null && nid != CAST) Thread({ loop(mine, nid) }, "controlling").apply { isDaemon = true; start() }
        if (nid == CAST) CastLink.wake()               // what is it doing? (so the session has it at once)
        onChange?.invoke()
    }

    /** CastLink (main thread): what the Chromecast is doing, while it's the one being controlled.
     *  `st` null: nothing playing there (idle, or out of touch). */
    fun fromCast(st: JSONObject?, who: String) {
        if (!onCast) return
        if (who.isNotEmpty()) name = who
        state = st
        stateAt = SystemClock.elapsedRealtime()
        onChange?.invoke()
        // Activity shows the Chromecast as a player of its own (Remote.sendCast): told when its
        // song or whether it's playing changes, and every 15 s otherwise for the position
        Remote.castChanged((st?.optJSONObject("track")?.optString("ratingKey") ?: "") + "|" + (st?.optBoolean("playing") ?: false))
    }

    // ------------------------------------------------------------------ hearing it
    private fun loop(mine: Int, did: String) {
        var v = -1
        while (mine == gen) {
            try {
                if (Server.base.isEmpty()) { pause(30000); continue }
                val r = JSONObject(Server.getText("/api/remote/devices?v=$v", 40000))
                if (mine != gen) return
                v = r.optInt("v", v)
                val now = r.optDouble("now")
                val devs = r.optJSONArray("devices") ?: JSONArray()
                Lend.heard(devs)                       // (each player's network and what it can do, for lending it the phone's songs)
                val d = (0 until devs.length()).map { devs.getJSONObject(it) }.firstOrNull { it.optString("id") == did }
                val heard = SystemClock.elapsedRealtime()
                main.post { if (mine == gen) heard(d, now, heard) }
            } catch (e: InterruptedException) {
                return
            } catch (e: SignInNeeded) {
                Lend.end("signed out")
                pause(60000)
            } catch (e: Exception) {
                pause(5000)   // (no connection, the server restarting)
            }
        }
    }
    private fun pause(ms: Long) { try { Thread.sleep(ms) } catch (_: InterruptedException) {} }

    private fun heard(d: JSONObject?, now: Double, at: Long) {
        if (d == null) {                               // gone (closed, asleep) for a while: this phone's own again
            if (lost == 0L) lost = at
            if (at - lost > 30000) set(null, "")
            return
        }
        lost = 0
        name = d.optString("name", name)
        val st = d.optJSONObject("state") ?: JSONObject()
        // its position as of now: as it said then, and the time since while playing
        if (st.optBoolean("playing")) st.put("pos", st.optDouble("pos") + (now - d.optDouble("at", now)).coerceAtLeast(0.0))
        state = st; stateAt = at
        onChange?.invoke()
    }

    /** Where it's got to, in seconds. */
    fun posNow(): Double {
        val st = state ?: return 0.0
        val p = st.optDouble("pos") + if (st.optBoolean("playing")) (SystemClock.elapsedRealtime() - stateAt) / 1000.0 else 0.0
        val dur = st.optDouble("dur")
        return if (dur > 0) p.coerceIn(0.0, dur) else p.coerceAtLeast(0.0)
    }

    // ------------------------------------------------------------------ telling it
    /** Main thread: shown at once (its own report follows), sent on [Hub.io]. */
    fun command(cmd: String, arg: Any? = null) {
        val did = id ?: return
        if (did == CAST) {                             // straight to the Chromecast, not through the server
            state?.let { st ->
                when (cmd) {
                    "play", "pause" -> { st.put("pos", posNow()); stateAt = SystemClock.elapsedRealtime(); st.put("playing", cmd == "play") }
                    "seek" -> { st.put("pos", (arg as? Number)?.toDouble() ?: 0.0); stateAt = SystemClock.elapsedRealtime() }
                    "repeat" -> st.put("repeat", arg)
                    "volume" -> st.put("volume", (arg as? Number)?.toDouble() ?: 1.0)
                }
                onChange?.invoke()
            }
            CastLink.fromSession(cmd, arg)
            return
        }
        state?.let { st ->
            when (cmd) {
                "play", "pause" -> { st.put("pos", posNow()); stateAt = SystemClock.elapsedRealtime(); st.put("playing", cmd == "play") }
                "seek" -> { st.put("pos", (arg as? Number)?.toDouble() ?: 0.0); stateAt = SystemClock.elapsedRealtime() }
                "shuffle" -> st.put("shuffle", arg == true)
                "repeat" -> st.put("repeat", arg)
                "volume" -> st.put("volume", (arg as? Number)?.toDouble() ?: 1.0)
            }
            onChange?.invoke()
        }
        // (audit 4 Dec, 1: a song on the phone itself is never sent - a "load" goes without them, and with
        // none left isn't sent at all. Away.handleSetMediaItems leaves them out first and says so; this is
        // the last look for anything else that sends a queue, PlaybackService's ★ for one.)
        // (5 Dec 2026, Play Phone Songs On Other Devices: with that setting not Off they go as lent songs
        // instead - Lend - and the server is told of those it may be asked for before the "load" goes.)
        val sent: Any? = if (cmd == "load") (withoutPhoneSongs(arg as? JSONObject) ?: return) else arg
        val body = JSONObject().put("to", did).put("cmd", cmd).put("arg", sent ?: JSONObject.NULL)
        Hub.io.execute { runCatching { if (cmd == "load") Lend.offerNow(); Server.post("/api/remote/command", body) } }
    }

    /** Said to the person (PlaybackService: on the car's screen and the phone's media controls). Main thread. */
    var onSay: ((String) -> Unit)? = null
    const val PHONE_ONLY = "Songs on this phone can't play on another device"

    /** A song that's on the phone itself, whose details stay there (LocalMusic): [Track.local], and to be
     *  sure anything marked as one or carrying a file's address on the phone. */
    internal fun onPhone(t: JSONObject): Boolean =
        Track(t).local || t.optBoolean("local") || t.optString("uri").startsWith("content:") ||
            t.optString("ratingKey").let { it.startsWith(LocalMusic.PREFIX) || it.startsWith(LocalMusic.DOC_PREFIX) }

    /** A phone song in its lent form, as it may be sent (5 Dec 2026, [LendRule.passes]): its key is "lent:" and a
     *  lend this phone has made, and it carries no address on the phone and no cover id. */
    internal fun lentOk(t: JSONObject): Boolean {
        val l = t.optJSONObject("lent")?.optString("id")
        return LendRule.passes(t.optString("ratingKey"), l, t.has("uri"), t.has("lart"), Lend.has(l))
    }

    /** What's said when the phone's songs are left out of what's sent. */
    fun leftOutWhy(): String = when {
        // (review 5 Dec 2026, M7: a player that doesn't say it understands lent songs is lent none, in any setting but Off)
        Lend.mode() != LendRule.OFF && Lend.lastRoute.old -> "$PHONE_ONLY: ${LendRule.WHY_OLD}"
        Lend.mode() == LendRule.DIRECT && Lend.lastRoute.out -> "$PHONE_ONLY: ${LendRule.WHY_NOT_DIRECT}"
        else -> PHONE_ONLY
    }

    /** A queue as it may go to the player being controlled: [tracks] with where to start among them ([index],
     *  and [startKept]: the song it was to start in is still there), how many of the phone's songs were left
     *  out ([left]) and how many were made lent ones here ([lent]). */
    internal class Sendable(val tracks: JSONArray, val index: Int, val startKept: Boolean, val left: Int, val lent: Int)

    /** The one place a queue for another player is made ready (the car's and watch's choices, and the last
     *  look in [command]): a song that isn't the phone's goes as it is; one of the phone's goes only as a lent
     *  song ([Lend.lend], which gives none with the setting Off, [lentOk]), and is otherwise left out. */
    internal fun sendable(list: List<JSONObject?>, at: Int): Sendable {
        val mine = list.map { it != null && onPhone(it) && !lentOk(it) }
        val forms = if (mine.any { it }) runCatching { Lend.lend(id, null, list.map { it ?: JSONObject() }, mayAsk = false) }.getOrNull() else null
        val out = JSONArray()
        val kept = ArrayList<Boolean>(list.size)
        var left = 0; var lent = 0
        list.forEachIndexed { i, t ->
            val goes = when {
                t == null -> null
                !mine[i] -> t
                else -> forms?.getOrNull(i)?.takeIf { it !== t && lentOk(it) }
            }
            if (t != null && mine[i]) { if (goes == null) left++ else lent++ }
            kept += goes != null
            if (goes != null) out.put(goes)
        }
        val p = LendRule.place(kept, at)
        return Sendable(out, p.index, p.startKept, left, lent)
    }

    /** A "load" for another player with the phone's own songs lent or left out (and where to start moved to
     *  suit); null when nothing is left to send. */
    internal fun withoutPhoneSongs(arg: JSONObject?): JSONObject? {
        val a = arg?.optJSONArray("tracks") ?: return null
        val s = sendable((0 until a.length()).map { a.optJSONObject(it) }, arg.optInt("index", 0))
        if (s.tracks.length() == 0) return null
        if (s.tracks.length() == a.length() && s.lent == 0) return arg
        val out = JSONObject(arg.toString()).put("tracks", s.tracks).put("index", s.index)
        if (!s.startKept) out.put("at", 0)                // (the one it was to start in isn't sent: the next, from its start)
        return out
    }
    fun repeat() = state?.optString("repeat")?.takeIf { it.isNotEmpty() } ?: "off"
    fun shuffled() = state?.optBoolean("shuffle") == true
    /** How loud it is there, 0..1 (1 when it doesn't say). */
    fun volume() = (state?.optDouble("volume") ?: 1.0).let { if (it.isNaN()) 1.0 else it.coerceIn(0.0, 1.0) }
}

/**
 * The player being controlled, as the phone's media session sees it: its song (with where
 * it's playing), playing or paused, its position; the session's buttons go to it.
 * Previous and next sit either side of its song (with nothing in them, never shown: the
 * session isn't given the queue) so the system's previous and next buttons always work.
 */
class Away(looper: Looper) : SimpleBasePlayer(looper) {
    fun refresh() = invalidateState()

    override fun getState(): State {
        val b = State.Builder().setAvailableCommands(COMMANDS)
        val st = Controlling.state
        val tj = st?.optJSONObject("track")
        if (tj == null) return b.setPlaybackState(Player.STATE_IDLE).setPlayWhenReady(false, Player.PLAY_WHEN_READY_CHANGE_REASON_REMOTE).build()
        val t = Track(tj)
        // (5 Dec 2026: a song this phone lent to that player shows here as the phone has it, name and cover -
        // the other player says only "lent:<id>", and was never given the cover)
        val own = (Lend.own(t.rk) ?: t).item()
        val shown = listOf(own.mediaMetadata.artist?.toString().orEmpty(), "on ${Controlling.name}").filter { it.isNotEmpty() }.joinToString(" · ")
        val item = own.buildUpon().setMediaMetadata(own.mediaMetadata.buildUpon()
            .setArtist(shown).setSubtitle(shown)        // (the car shows the subtitle: Track.item)
            .build()).build()
        val dur = st.optDouble("dur").takeIf { it > 0 } ?: (t.durationMs / 1000.0)
        val durUs = if (dur > 0) (dur * 1e6).toLong() else C.TIME_UNSET
        val id = Controlling.id ?: ""
        return b.setPlaylist(listOf(
                MediaItemData.Builder("away:prev").setMediaItem(EDGE).build(),
                MediaItemData.Builder("away:$id:${t.rk}").setMediaItem(item).setDurationUs(durUs).build(),
                MediaItemData.Builder("away:next").setMediaItem(EDGE).build()))
            .setCurrentMediaItemIndex(1)
            .setPlaybackState(Player.STATE_READY)
            .setPlayWhenReady(st.optBoolean("playing"), Player.PLAY_WHEN_READY_CHANGE_REASON_REMOTE)
            .setContentPositionMs { (Controlling.posNow() * 1000).toLong() }
            .setRepeatMode(when (Controlling.repeat()) { "all" -> Player.REPEAT_MODE_ALL; "one" -> Player.REPEAT_MODE_ONE; else -> Player.REPEAT_MODE_OFF })
            // the volume keys (and the system's own slider) turn that player up and down, not this
            // phone: a Chromecast's own volume, or whatever the TV or other phone reports
            .setDeviceInfo(REMOTE)
            .setDeviceVolume((Controlling.volume() * 100).toInt().coerceIn(0, 100))
            .build()
    }

    override fun handleSetPlayWhenReady(playWhenReady: Boolean): ListenableFuture<*> {
        Controlling.command(if (playWhenReady) "play" else "pause")
        return Futures.immediateVoidFuture()
    }
    override fun handleSeek(mediaItemIndex: Int, positionMs: Long, seekCommand: Int): ListenableFuture<*> {
        when {
            seekCommand == Player.COMMAND_SEEK_TO_NEXT || seekCommand == Player.COMMAND_SEEK_TO_NEXT_MEDIA_ITEM || mediaItemIndex == 2 ->
                Controlling.command("next")
            seekCommand == Player.COMMAND_SEEK_TO_PREVIOUS || seekCommand == Player.COMMAND_SEEK_TO_PREVIOUS_MEDIA_ITEM || mediaItemIndex == 0 ->
                Controlling.command("prev")
            positionMs != C.TIME_UNSET -> Controlling.command("seek", positionMs / 1000.0)
        }
        return Futures.immediateVoidFuture()
    }
    override fun handleSetRepeatMode(repeatMode: Int): ListenableFuture<*> {
        Controlling.command("repeat", when (repeatMode) { Player.REPEAT_MODE_ALL -> "all"; Player.REPEAT_MODE_ONE -> "one"; else -> "off" })
        return Futures.immediateVoidFuture()
    }
    /** Something chosen to play (the car's playlists, the Assistant): it plays there. */
    override fun handleSetMediaItems(mediaItems: MutableList<MediaItem>, startIndex: Int, startPositionMs: Long): ListenableFuture<*> {
        // (audit 4 Dec, 1: the queue's name and order PlaybackService noted for the phone's own player aren't
        // used here. Left set, the next queue change on the phone's player took that name and reset its refill.)
        Hub.nextFrom = null; Hub.nextShuffled = false; Hub.nextOrig = null; Hub.nextShufSettings = null
        // (audit 4 Dec, 1: On This Phone, a Phone Playlist or a search with the phone's songs in it, chosen in
        // the car or on the watch while playing on another device: every song's title, artist, album and
        // file address went to the server in the load. The phone's songs are left out; with none left
        // nothing is sent, and it's said.)
        // (5 Dec 2026, Play Phone Songs On Other Devices: with that setting not Off they're lent to the other
        // player instead - Lend - and only those that can't be are left out.)
        val s = Controlling.sendable(mediaItems.map { Track.of(it)?.json }, startIndex)
        val tracks = s.tracks
        if (s.lent > 0) PlayLog.add("playing on another device: ${s.lent} of the phone's own songs lent, ${s.left} left out, ${tracks.length()} sent")
        else if (s.left > 0) PlayLog.add("playing on another device: ${s.left} of the phone's own songs left out, ${tracks.length()} sent")
        if (tracks.length() == 0) {
            if (s.left > 0) Controlling.onSay?.invoke(Controlling.leftOutWhy())
            return Futures.immediateVoidFuture()
        }
        Controlling.command("load", JSONObject().put("tracks", tracks)
            .put("index", s.index.coerceIn(0, tracks.length() - 1)).put("from", "")
            .put("at", if (startPositionMs == C.TIME_UNSET || !s.startKept) 0.0 else startPositionMs / 1000.0).put("play", true))
        return Futures.immediateVoidFuture()
    }
    override fun handleSetDeviceVolume(deviceVolume: Int, flags: Int): ListenableFuture<*> {
        Controlling.command("volume", deviceVolume.coerceIn(0, 100) / 100.0)
        return Futures.immediateVoidFuture()
    }
    override fun handleIncreaseDeviceVolume(flags: Int): ListenableFuture<*> = step(STEP)
    override fun handleDecreaseDeviceVolume(flags: Int): ListenableFuture<*> = step(-STEP)
    private fun step(by: Int): ListenableFuture<*> {
        val now = (Controlling.volume() * 100).toInt()
        Controlling.command("volume", (now + by).coerceIn(0, 100) / 100.0)
        return Futures.immediateVoidFuture()
    }
    override fun handlePrepare(): ListenableFuture<*> = Futures.immediateVoidFuture()
    override fun handleStop(): ListenableFuture<*> { Controlling.command("pause"); return Futures.immediateVoidFuture() }

    companion object {
        private const val STEP = 5          // a press of volume up or down, out of 100
        private val REMOTE = DeviceInfo.Builder(DeviceInfo.PLAYBACK_TYPE_REMOTE).setMaxVolume(100).build()
        private val EDGE = MediaItem.Builder().setMediaId("away:edge")
            .setMediaMetadata(MediaMetadata.Builder().setIsPlayable(false).setIsBrowsable(false).build()).build()
        private val COMMANDS = Player.Commands.Builder().addAll(
            Player.COMMAND_PLAY_PAUSE, Player.COMMAND_PREPARE, Player.COMMAND_STOP,
            Player.COMMAND_SEEK_TO_PREVIOUS, Player.COMMAND_SEEK_TO_PREVIOUS_MEDIA_ITEM,
            Player.COMMAND_SEEK_TO_NEXT, Player.COMMAND_SEEK_TO_NEXT_MEDIA_ITEM,
            Player.COMMAND_SEEK_IN_CURRENT_MEDIA_ITEM, Player.COMMAND_SET_REPEAT_MODE,
            Player.COMMAND_GET_CURRENT_MEDIA_ITEM, Player.COMMAND_GET_METADATA,
            Player.COMMAND_SET_MEDIA_ITEM, Player.COMMAND_CHANGE_MEDIA_ITEMS,
            Player.COMMAND_GET_DEVICE_VOLUME, Player.COMMAND_SET_DEVICE_VOLUME_WITH_FLAGS,
            Player.COMMAND_ADJUST_DEVICE_VOLUME_WITH_FLAGS,
        ).build()
    }
}
