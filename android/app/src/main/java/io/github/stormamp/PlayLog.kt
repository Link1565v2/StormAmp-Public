@file:androidx.annotation.OptIn(androidx.media3.common.util.UnstableApi::class)

package io.github.stormamp

import android.content.Context
import android.os.Handler
import android.os.Looper
import androidx.media3.common.MediaItem
import androidx.media3.common.PlaybackException
import androidx.media3.common.Player
import androidx.media3.exoplayer.analytics.AnalyticsListener
import androidx.media3.exoplayer.audio.AudioSink
import org.json.JSONArray
import org.json.JSONObject
import java.io.File
import java.text.SimpleDateFormat
import java.util.Date
import java.util.Locale

/**
 * What the player did and why, written down as it happens (2026-11-19: three short silences on
 * Android Auto with nothing pressed - the sound's way out was closed and opened again - and
 * nothing anywhere said what had asked for it: the phone's own log had already rolled past it).
 *
 * Each line: the time, then what happened - a command and who sent it (the screens, the car or
 * another app by its package name, a watch, another StormAmp), every jump in a song or to
 * another one with its reason, the sound's way out opened and closed, a song that wouldn't
 * play and why, and the queue being set.
 *
 * Kept in a small file on the phone ([KEEP] lines) and in the phone's log (tag StormAmpPlay).
 * When StormAmp can be reached the new lines go to it (POST /api/diag, as an iPhone's player
 * events do: they show in the server's log as "diag <address>: android ..."), so a drive with
 * no signal is sent once there is one.
 *
 * A song on the phone itself (Track.local) is never named here: nothing about those goes to
 * the server, so its line says only "a song on this phone". Error messages about one are left
 * out too, as they can hold its file path or name, and [clean] takes out any path that gets by.
 *
 * Off unless turned on (Settings › App › Playback Logging, on each phone, 2026-11-24). While
 * it's off nothing is written or sent, and lines waiting to be sent are dropped.
 */
object PlayLog {
    private const val TAG = "StormAmpPlay"
    private const val KEEP = 600            // lines kept on the phone
    private const val BATCH = 120           // lines a post (the server takes 150)
    private const val MAX = 280             // a line's length (the server cuts at 300)
    private val main = Handler(Looper.getMainLooper())
    private val stamp = SimpleDateFormat("MM-dd HH:mm:ss.SSS", Locale.US)
    private val lock = Any()
    private val lines = ArrayList<String>()         // "<n>\t<text>"
    private var file: File? = null
    private var count = 0L                          // the last line's number
    private var sent = 0L                           // the last line the server has
    private var sending = false
    private var prefs: android.content.SharedPreferences? = null

    fun init(c: Context) = synchronized(lock) {
        if (file != null) return@synchronized
        val f = File(c.filesDir, "playlog.txt")
        file = f
        prefs = c.getSharedPreferences("playlog", Context.MODE_PRIVATE)
        runCatching { if (f.exists()) lines.addAll(f.readLines().filter { it.contains('\t') }.takeLast(KEEP)) }
        count = lines.lastOrNull()?.substringBefore('\t')?.toLongOrNull() ?: 0L
        sent = (prefs?.getLong("sent", 0L) ?: 0L).coerceAtMost(count)
        on = prefs?.let { saved(it) } ?: false
    }

    /** Is logging on? */
    @Volatile var on = false
        private set

    /** The saved setting: off until someone turns it on. */
    fun saved(p: android.content.SharedPreferences) = p.getBoolean("on", false)

    /** Settings' switch. Either way, what was waiting to be sent is dropped: it's never sent later. */
    fun setOn(c: Context, yes: Boolean) {
        init(c)
        synchronized(lock) {
            on = yes
            sent = count
            prefs?.edit()?.putBoolean("on", yes)?.putLong("sent", sent)?.apply()
        }
        if (!yes) main.removeCallbacks(sender)
        CarLink.refresh()
    }

    /** One line, if logging is on. From any thread. */
    fun add(text: String) {
        if (!on) return
        val said = clean(text)
        val line = "${stamp.format(Date())} $said".take(MAX)
        android.util.Log.i(TAG, said)
        synchronized(lock) {
            val f = file ?: return
            count++
            lines.add("$count\t$line")
            runCatching {
                if (lines.size > KEEP + 100) {              // (rewritten now and then, not at every line)
                    val keep = ArrayList(lines.takeLast(KEEP)); lines.clear(); lines.addAll(keep)
                    f.writeText(lines.joinToString("\n", postfix = "\n"))
                } else f.appendText("$count\t$line\n")
            }
        }
        sendSoon(15_000)
    }

    /** The last [n] lines, oldest first (for tests, and whatever shows them one day). */
    fun recent(n: Int = KEEP): List<String> = synchronized(lock) { lines.takeLast(n).map { it.substringAfter('\t') } }

    private val sender = Runnable { send() }
    private fun sendSoon(ms: Long) { main.removeCallbacks(sender); main.postDelayed(sender, ms) }

    /** The lines the server hasn't had, if it can be reached; else again in a while. */
    private fun send() {
        val batch: List<String>
        val upTo: Long
        synchronized(lock) {
            if (sending || !on) return
            val waiting = lines.filter { (it.substringBefore('\t').toLongOrNull() ?: 0L) > sent }
            if (waiting.isEmpty()) return
            batch = waiting.take(BATCH)
            upTo = batch.last().substringBefore('\t').toLong()
            sending = true
        }
        Hub.io.execute {
            val ok = runCatching {
                if (!Server.online()) error("offline")
                Server.post("/api/diag", JSONObject().put("lines", JSONArray(batch.map { "android " + it.substringAfter('\t') })))
            }.isSuccess
            val more: Boolean
            synchronized(lock) {
                sending = false
                if (ok) { sent = maxOf(sent, upTo); prefs?.edit()?.putLong("sent", sent)?.apply() }
                more = count > sent
            }
            if (more) sendSoon(if (ok) 2_000 else 120_000)   // (the rest; or not reachable: tried again in two minutes)
        }
    }

    // ------------------------------------------------------------------ how things are said
    /** A song, for a line: never a phone song's name. */
    fun song(t: Track?): String = when {
        t == null -> "-"
        t.local -> "a song on this phone"
        t.lent.isNotEmpty() -> "a lent song"            // (lent by another of the person's phones: never named either)
        else -> "\"${t.title.take(40)}\" (${t.key})"
    }
    private fun song(item: MediaItem?) = song(item?.let { Track.of(it) })

    private val aPath = Regex("(?i)(content://|file:/|/storage/|/sdcard/|/mnt/|/data/user/|/data/media/)[^|]*")
    /** The backstop: no file path or content link in any line, up to the next "|" (a name can have spaces). */
    fun clean(text: String) = aPath.replace(text, "(a path) ")

    /** A command's argument for a line: numbers and set words only, as free text could be anything. */
    fun arg(a: String): String {
        if (a.isEmpty()) return ""
        if (a.toDoubleOrNull() != null || a in setOf("off", "all", "one", "true", "false")) return " ${a.take(20)}"
        val nums = runCatching {
            val j = JSONObject(a)
            j.keys().asSequence().filter { j.opt(it) is Number }.map { "$it=${j.opt(it)}" }.toList()
        }.getOrDefault(emptyList())
        return if (nums.isEmpty()) "" else " " + nums.joinToString(" ").take(40)
    }
    private fun at(ms: Long) = String.format(Locale.US, "%.1f", ms / 1000.0)

    /** Where the player is: "3/120 at 45.2 playing". */
    fun where(p: Player): String = "${p.currentMediaItemIndex}/${p.mediaItemCount} at ${at(p.currentPosition)} " +
        (if (p.isPlaying) "playing" else if (p.playWhenReady) "wanting to play (${stateName(p.playbackState)})" else "paused")

    private fun stateName(s: Int) = when (s) {
        Player.STATE_IDLE -> "idle"; Player.STATE_BUFFERING -> "buffering"; Player.STATE_READY -> "ready"; Player.STATE_ENDED -> "ended"
        else -> "state $s"
    }
    private fun jumpName(r: Int) = when (r) {
        Player.DISCONTINUITY_REASON_AUTO_TRANSITION -> "the song ended"
        Player.DISCONTINUITY_REASON_SEEK -> "a seek"
        Player.DISCONTINUITY_REASON_SEEK_ADJUSTMENT -> "a seek adjusted"
        Player.DISCONTINUITY_REASON_SKIP -> "a skip"
        Player.DISCONTINUITY_REASON_REMOVE -> "its song was removed"
        Player.DISCONTINUITY_REASON_INTERNAL -> "the player's own"
        Player.DISCONTINUITY_REASON_SILENCE_SKIP -> "silence skipped"
        else -> "reason $r"
    }
    private fun moveName(r: Int) = when (r) {
        Player.MEDIA_ITEM_TRANSITION_REASON_AUTO -> "the one before ended"
        Player.MEDIA_ITEM_TRANSITION_REASON_SEEK -> "a seek"
        Player.MEDIA_ITEM_TRANSITION_REASON_REPEAT -> "repeat"
        Player.MEDIA_ITEM_TRANSITION_REASON_PLAYLIST_CHANGED -> "the queue changed"
        else -> "reason $r"
    }
    private fun wantName(r: Int) = when (r) {
        Player.PLAY_WHEN_READY_CHANGE_REASON_USER_REQUEST -> "asked for"
        Player.PLAY_WHEN_READY_CHANGE_REASON_AUDIO_FOCUS_LOSS -> "another app took the sound"
        Player.PLAY_WHEN_READY_CHANGE_REASON_AUDIO_BECOMING_NOISY -> "headphones or the car unplugged"
        Player.PLAY_WHEN_READY_CHANGE_REASON_REMOTE -> "a remote player"
        Player.PLAY_WHEN_READY_CHANGE_REASON_END_OF_MEDIA_ITEM -> "the end of a song"
        Player.PLAY_WHEN_READY_CHANGE_REASON_SUPPRESSED_TOO_LONG -> "held back too long"
        else -> "reason $r"
    }
    private fun heldName(r: Int) = when (r) {
        Player.PLAYBACK_SUPPRESSION_REASON_NONE -> "nothing"
        Player.PLAYBACK_SUPPRESSION_REASON_TRANSIENT_AUDIO_FOCUS_LOSS -> "another app has the sound for a moment"
        Player.PLAYBACK_SUPPRESSION_REASON_UNSUITABLE_AUDIO_OUTPUT -> "nowhere suitable to play"
        else -> "reason $r"
    }
    /** A session command worth a line (what changes the playing; not the ones that only read). */
    fun commandName(c: Int): String? = when (c) {
        Player.COMMAND_PLAY_PAUSE -> "play or pause"
        Player.COMMAND_PREPARE -> "prepare"
        Player.COMMAND_STOP -> "stop"
        Player.COMMAND_SEEK_TO_DEFAULT_POSITION -> "seek to the start of the queue's song"
        Player.COMMAND_SEEK_IN_CURRENT_MEDIA_ITEM -> "seek in the song"
        Player.COMMAND_SEEK_TO_PREVIOUS_MEDIA_ITEM -> "previous song"
        Player.COMMAND_SEEK_TO_PREVIOUS -> "previous"
        Player.COMMAND_SEEK_TO_NEXT_MEDIA_ITEM -> "next song"
        Player.COMMAND_SEEK_TO_NEXT -> "next"
        Player.COMMAND_SEEK_TO_MEDIA_ITEM -> "jump to a song"
        Player.COMMAND_SEEK_BACK -> "seek back"
        Player.COMMAND_SEEK_FORWARD -> "seek forward"
        Player.COMMAND_SET_SPEED_AND_PITCH -> "speed"
        Player.COMMAND_SET_SHUFFLE_MODE -> "shuffle"
        Player.COMMAND_SET_REPEAT_MODE -> "repeat"
        Player.COMMAND_SET_MEDIA_ITEM -> "set a song"
        Player.COMMAND_CHANGE_MEDIA_ITEMS -> "change the queue"
        Player.COMMAND_SET_AUDIO_ATTRIBUTES -> "audio attributes"
        Player.COMMAND_RELEASE -> "release"
        else -> null
    }

    // ------------------------------------------------------------------ the player's own events
    /** Added to the player ([Hub]): what it did, as it does it. */
    val listener = object : AnalyticsListener {
        private fun here(e: AnalyticsListener.EventTime) = "${e.currentWindowIndex} at ${at(e.currentPlaybackPositionMs)}"

        override fun onPositionDiscontinuity(e: AnalyticsListener.EventTime, old: Player.PositionInfo, new: Player.PositionInfo, reason: Int) {
            // (a song simply ending into the next is said by onMediaItemTransition: one line, not two)
            if (reason == Player.DISCONTINUITY_REASON_AUTO_TRANSITION && old.mediaItemIndex != new.mediaItemIndex) return
            add("jump (${jumpName(reason)}): ${old.mediaItemIndex} at ${at(old.positionMs)} -> ${new.mediaItemIndex} at ${at(new.positionMs)}")
        }
        override fun onMediaItemTransition(e: AnalyticsListener.EventTime, item: MediaItem?, reason: Int) =
            add("song ${e.currentWindowIndex} (${moveName(reason)}): ${song(item)}")
        override fun onPlaybackStateChanged(e: AnalyticsListener.EventTime, state: Int) = add("player ${stateName(state)} | ${here(e)}")
        override fun onPlayWhenReadyChanged(e: AnalyticsListener.EventTime, playWhenReady: Boolean, reason: Int) =
            add("${if (playWhenReady) "to play" else "to pause"} (${wantName(reason)}) | ${here(e)}")
        override fun onPlaybackSuppressionReasonChanged(e: AnalyticsListener.EventTime, reason: Int) = add("held back by: ${heldName(reason)} | ${here(e)}")
        override fun onIsPlayingChanged(e: AnalyticsListener.EventTime, isPlaying: Boolean) =
            add("${if (isPlaying) "sound going" else "sound stopped"} | ${here(e)}")
        override fun onTimelineChanged(e: AnalyticsListener.EventTime, reason: Int) {
            if (reason == Player.TIMELINE_CHANGE_REASON_PLAYLIST_CHANGED) add("queue changed: ${e.timeline.windowCount} songs | ${here(e)}")
        }
        // (a phone song's error message can hold its content:// or /storage path: only the code is said for those)
        override fun onPlayerError(e: AnalyticsListener.EventTime, error: PlaybackException) =
            if (onPhone(e) || Hub.fromPhone) add("ERROR ${error.errorCodeName} (a song on this phone) | ${here(e)}")
            else add("ERROR ${error.errorCodeName}: ${(error.cause ?: error).let { "${it.javaClass.simpleName}: ${it.message ?: ""}" }.take(150)} | ${here(e)}")

        /** Is the song this event is about one on the phone itself? (Not known: taken as yes.) */
        private fun onPhone(e: AnalyticsListener.EventTime): Boolean = runCatching {
            if (e.timeline.isEmpty || e.windowIndex !in 0 until e.timeline.windowCount) true
            else Track.of(e.timeline.getWindow(e.windowIndex, androidx.media3.common.Timeline.Window()).mediaItem)?.hidden != false
        }.getOrDefault(true)

        // the sound's way out (an AudioTrack): closed and opened again is the short silence
        override fun onAudioTrackInitialized(e: AnalyticsListener.EventTime, config: AudioSink.AudioTrackConfig) =
            add("sound out opened: ${config.sampleRate} Hz, ${config.bufferSize} B buffer, encoding ${config.encoding} | ${here(e)}")
        override fun onAudioTrackReleased(e: AnalyticsListener.EventTime, config: AudioSink.AudioTrackConfig) = add("sound out closed | ${here(e)}")
        override fun onAudioUnderrun(e: AnalyticsListener.EventTime, bufferSize: Int, bufferSizeMs: Long, elapsedSinceLastFeedMs: Long) =
            add("sound out RAN DRY: nothing given for $elapsedSinceLastFeedMs ms (buffer $bufferSizeMs ms) | ${here(e)}")
        override fun onAudioSinkError(e: AnalyticsListener.EventTime, error: Exception) =
            add("sound out error: ${why(e, error)} | ${here(e)}")
        override fun onAudioCodecError(e: AnalyticsListener.EventTime, error: Exception) =
            add("decoder error: ${why(e, error)} | ${here(e)}")

        /** (these messages can quote the song's format and id: for a phone song, only the error's kind) */
        private fun why(e: AnalyticsListener.EventTime, error: Exception) =
            if (onPhone(e) || Hub.fromPhone) "${error.javaClass.simpleName} (a song on this phone)"
            else "${error.javaClass.simpleName}: ${(error.message ?: "").take(150)}"
        override fun onAudioDecoderInitialized(e: AnalyticsListener.EventTime, decoderName: String, initializedTimestampMs: Long, initializationDurationMs: Long) =
            add("decoder $decoderName ready in $initializationDurationMs ms | ${here(e)}")
        override fun onAudioPositionAdvancing(e: AnalyticsListener.EventTime, playoutStartSystemTimeMs: Long) =
            add("sound out playing again | ${here(e)}")
    }
}
