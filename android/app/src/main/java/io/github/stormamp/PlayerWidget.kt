package io.github.stormamp

import android.app.PendingIntent
import android.appwidget.AppWidgetManager
import android.appwidget.AppWidgetProvider
import android.content.BroadcastReceiver
import android.content.ComponentName
import android.content.Context
import android.content.Intent
import android.os.Handler
import android.os.Looper
import android.service.quicksettings.Tile
import android.service.quicksettings.TileService
import android.view.KeyEvent
import android.widget.RemoteViews
import androidx.media3.common.Player

/**
 * The home-screen widget (2026-11-10, the owner's request): the song playing on the phone (its
 * cover, title and artist), with previous, play/pause and next; a tap on the song opens the app.
 * Shown as the phone's own player has it ([Hub]); kept up to date by [PlayerExtras.changed].
 */
class PlayerWidget : AppWidgetProvider() {
    override fun onUpdate(c: Context, m: AppWidgetManager, ids: IntArray) = PlayerExtras.paint(c, m, ids)
}

/**
 * The quick-settings tile: play or pause the phone's player; it shows what's playing under its name.
 */
class PlayTile : TileService() {
    override fun onStartListening() = paint()
    override fun onClick() { PlayerExtras.act(applicationContext, PlayerExtras.TOGGLE); Handler(Looper.getMainLooper()).postDelayed({ paint() }, 400) }
    private fun paint() {
        val t = qsTile ?: return
        val (song, playing) = PlayerExtras.now()
        t.state = if (playing) Tile.STATE_ACTIVE else Tile.STATE_INACTIVE
        t.label = "StormAmp"
        t.icon = android.graphics.drawable.Icon.createWithResource(this, if (playing) R.drawable.ic_w_pause else R.drawable.ic_w_play)
        if (android.os.Build.VERSION.SDK_INT >= 29) t.subtitle = song?.title?.ifEmpty { null } ?: if (playing) "Playing" else "Paused"
        t.contentDescription = if (playing) "Pause StormAmp" else "Play StormAmp"
        t.updateTile()
    }
}

/** The widget's buttons (not exported: only its own PendingIntents send these). */
class WidgetActions : BroadcastReceiver() {
    override fun onReceive(c: Context, i: Intent) { PlayerExtras.act(c.applicationContext, i.action ?: return) }
}

object PlayerExtras {
    const val TOGGLE = "io.github.stormamp.widget.TOGGLE"
    const val NEXT = "io.github.stormamp.widget.NEXT"
    const val PREV = "io.github.stormamp.widget.PREV"
    private val main = Handler(Looper.getMainLooper())
    private var shown: String? = null

    /** The phone's player's song and whether it's playing (none: the app's player isn't running). */
    fun now(): Pair<Track?, Boolean> {
        val p = Hub.player ?: return null to false
        val t = p.currentMediaItem?.let { Track.of(it) }
        return t to (p.playWhenReady && p.playbackState != Player.STATE_ENDED && p.playbackState != Player.STATE_IDLE)
    }

    /** A button: the player's running, so it's told; else Play starts it with the remembered queue
     *  (PlaybackService started with a play key, as Media3's own MediaButtonReceiver would: it
     *  asks onPlaybackResumption). Previous and next need it running. */
    fun act(c: Context, what: String) = main.post {
        val p = Hub.player
        if (p != null && p.mediaItemCount > 0) {
            PlayLog.add("the widget or tile sent: $what")   // (the command's own line follows)
            when (what) {
                TOGGLE -> Hub.command(if (now().second) "pause" else "play", "")
                NEXT -> Hub.command("next", "")
                PREV -> Hub.command("prev", "")
            }
        } else if (what == TOGGLE) {
            val key = KeyEvent(KeyEvent.ACTION_DOWN, KeyEvent.KEYCODE_MEDIA_PLAY)
            runCatching {   // (Android may refuse to start it from the background: then nothing happens)
                androidx.core.content.ContextCompat.startForegroundService(c,
                    Intent(Intent.ACTION_MEDIA_BUTTON).setClass(c, PlaybackService::class.java).putExtra(Intent.EXTRA_KEY_EVENT, key))
            }
        }
    }

    /** The player's changed (Hub.sendState): the widgets and the tile again, if what they show did. */
    fun changed(c: Context) {
        val (t, playing) = now()
        val key = "${t?.key}|${t?.title}|$playing"
        if (key == shown) return
        shown = key
        val m = AppWidgetManager.getInstance(c)
        val ids = m.getAppWidgetIds(ComponentName(c, PlayerWidget::class.java))
        if (ids.isNotEmpty()) paint(c, m, ids)
        runCatching { TileService.requestListeningState(c, ComponentName(c, PlayTile::class.java)) }
    }

    private fun coverLink(t: Track?): android.net.Uri? = when {
        t == null -> null
        t.local -> if (t.localArt.isNotEmpty()) ArtProvider.localUri(t.localArt, 240) else null
        t.albumKey.isNotEmpty() -> ArtProvider.uri(t.albumKey, 240)
        t.image.isNotEmpty() -> ArtProvider.tidalUri(t.image)
        else -> null
    }

    // The cover the widget last drew (its link, the picture), and the link being read now. Main thread.
    private var art: Pair<String, android.graphics.Bitmap>? = null
    private var reading: String? = null

    /** Reads a cover off the main thread (the copy on the phone, else from the server), then paints again
     *  if that's still the song. One that can't be had isn't kept: the next change of song or play tries again. */
    private fun loadCover(c: Context, link: String) {
        if (reading == link) return
        reading = link
        val app = c.applicationContext
        Hub.io.execute {
            val b = runCatching { ArtProvider.bitmap(app, android.net.Uri.parse(link), COVER_PX) }.getOrNull()
            main.post {
                if (reading == link) reading = null
                if (b == null || coverLink(now().first)?.toString() != link) return@post
                art = link to b
                val m = AppWidgetManager.getInstance(app)
                val ids = m.getAppWidgetIds(ComponentName(app, PlayerWidget::class.java))
                if (ids.isNotEmpty()) paint(app, m, ids)
            }
        }
    }
    private const val COVER_PX = 240     // (as the link's own size: small enough to hand to the home screen)

    fun paint(c: Context, m: AppWidgetManager, ids: IntArray) {
        val (t, playing) = now()
        val v = RemoteViews(c.packageName, R.layout.widget_player)
        v.setTextViewText(R.id.wTitle, t?.title?.ifEmpty { null } ?: "StormAmp")
        v.setTextViewText(R.id.wArtist, t?.let { listOf(it.artist, it.album).filter(String::isNotEmpty).joinToString(" · ") } ?: "Tap ▶ to carry on")
        // (audit 4 Dec, 38: the cover is drawn into the widget here. It was given as a link for the home
        // screen to open, and ArtProvider only opens for the phone's own parts (Callers): a home screen app
        // that didn't come with the phone was turned away and showed no cover. Who may open a link is as it was.)
        val link = coverLink(t)?.toString()
        val cover = art?.takeIf { it.first == link }?.second
        if (cover != null) v.setImageViewBitmap(R.id.wArt, cover)
        else v.setImageViewResource(R.id.wArt, R.mipmap.ic_launcher)
        if (link != null && cover == null) loadCover(c, link)
        v.setImageViewResource(R.id.wPlay, if (playing) R.drawable.ic_w_pause else R.drawable.ic_w_play)
        v.setContentDescription(R.id.wPlay, if (playing) "Pause" else "Play")
        val flags = PendingIntent.FLAG_IMMUTABLE or PendingIntent.FLAG_UPDATE_CURRENT
        fun btn(id: Int, action: String, code: Int) = v.setOnClickPendingIntent(id,
            PendingIntent.getBroadcast(c, code, Intent(action).setClass(c, WidgetActions::class.java), flags))
        btn(R.id.wPlay, TOGGLE, 1); btn(R.id.wNext, NEXT, 2); btn(R.id.wPrev, PREV, 3)
        val open = PendingIntent.getActivity(c, 4, Intent(c, MainActivity::class.java), flags)
        v.setOnClickPendingIntent(R.id.wArt, open); v.setOnClickPendingIntent(R.id.wText, open)
        m.updateAppWidget(ids, v)
    }
}
