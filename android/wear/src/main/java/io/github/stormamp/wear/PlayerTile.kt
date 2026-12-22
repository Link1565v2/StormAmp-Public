package io.github.stormamp.wear

import android.content.Context
import android.graphics.Bitmap
import android.graphics.BitmapShader
import android.graphics.Canvas
import android.graphics.Paint
import android.graphics.Shader
import androidx.wear.protolayout.ActionBuilders
import androidx.wear.protolayout.ColorBuilders.argb
import androidx.wear.protolayout.DeviceParametersBuilders.DeviceParameters
import androidx.wear.protolayout.DimensionBuilders.dp as pdp
import androidx.wear.protolayout.DimensionBuilders.sp
import androidx.wear.protolayout.LayoutElementBuilders
import androidx.wear.protolayout.LayoutElementBuilders.LayoutElement
import androidx.wear.protolayout.ModifiersBuilders
import androidx.wear.protolayout.ResourceBuilders
import androidx.wear.protolayout.TimelineBuilders
import androidx.wear.protolayout.material.Button
import androidx.wear.protolayout.material.ButtonColors
import androidx.wear.tiles.RequestBuilders
import androidx.wear.tiles.TileBuilders
import androidx.wear.tiles.TileService
import com.google.common.util.concurrent.Futures
import com.google.common.util.concurrent.ListenableFuture
import com.google.android.gms.wearable.MessageEvent
import com.google.android.gms.wearable.WearableListenerService
import java.nio.ByteBuffer

/**
 * StormAmp's tile (2026-11-11): the cover, the song, and play/pause with previous and next, for
 * the phone's player as the watch's screens show it (Link). Tapping the song opens the app. Shown,
 * it asks the phone for the player (Link.freshen), and is drawn again as that comes in.
 */
class PlayerTile : TileService() {
    companion object {
        private const val TOGGLE = "toggle"; private const val PREV = "prev"; private const val NEXT = "next"
        private var lastAsk = 0L
        /** Drawn again (Link, when the player changes). */
        fun refresh(c: Context) { runCatching { getUpdater(c).requestUpdate(PlayerTile::class.java) } }
    }

    override fun onTileRequest(req: RequestBuilders.TileRequest): ListenableFuture<TileBuilders.Tile> {
        Link.attach(this)
        // a button pressed: sent to the phone (which answers with the player, and the tile's drawn again)
        val pressed = req.currentState.lastClickableId
        val now = android.os.SystemClock.elapsedRealtime()
        if (pressed in setOf(TOGGLE, PREV, NEXT) && now - lastAsk > 300) Players.command(this, pressed)
        lastAsk = now
        Link.freshen(this)
        if (Players.onWatch(this)) WatchHub.connect(this)
        val s = Players.state(this)
        val tile = TileBuilders.Tile.Builder()
            .setResourcesVersion(version())
            // (drawn again when the player changes: Link. And every half hour anyway, which renews the phone's
            // 12 hours of telling this watch: WearLink)
            .setFreshnessIntervalMillis(30 * 60_000L)
            .setTileTimeline(TimelineBuilders.Timeline.fromLayoutElement(layout(req.deviceConfiguration, s)))
            .build()
        return Futures.immediateFuture(tile)
    }

    override fun onTileEnterEvent(e: androidx.wear.tiles.EventBuilders.TileEnterEvent) { Link.freshen(this) }

    /** The cover's in the resources, so a new cover is a new version. */
    private fun version() = "1:" + (Players.state(this)?.optString("title")?.hashCode() ?: 0) + ":" + (if (Players.art(this) != null) "a" else "-")

    private fun layout(dev: DeviceParameters, s: org.json.JSONObject?): LayoutElement {
        val open = ModifiersBuilders.Clickable.Builder().setId("open").setOnClick(
            ActionBuilders.LaunchAction.Builder().setAndroidActivity(ActionBuilders.AndroidActivity.Builder()
                .setPackageName(packageName).setClassName(MainActivity::class.java.name).build()).build()).build()
        val idle = s == null || s.optBoolean("idle")
        val col = LayoutElementBuilders.Column.Builder()
            .setHorizontalAlignment(LayoutElementBuilders.HORIZONTAL_ALIGN_CENTER)
            .setWidth(androidx.wear.protolayout.DimensionBuilders.expand())

        // the song (tap: the app)
        val song = LayoutElementBuilders.Column.Builder()
            .setHorizontalAlignment(LayoutElementBuilders.HORIZONTAL_ALIGN_CENTER)
            .setModifiers(ModifiersBuilders.Modifiers.Builder().setClickable(open).build())
        if (!idle && Players.art(this) != null) {
            song.addContent(LayoutElementBuilders.Image.Builder().setResourceId("art").setWidth(pdp(56f)).setHeight(pdp(56f)).build())
            song.addContent(LayoutElementBuilders.Spacer.Builder().setHeight(pdp(6f)).build())
        }
        val away = s?.optString("away").orEmpty()
        val title = when {
            !Players.onWatch(this) && Link.status == Link.Status.NO_PHONE -> "Can't reach your phone"
            s == null -> "StormAmp"
            idle -> "Nothing playing"
            else -> s.optString("title")
        }
        song.addContent(text(title, 15f, 0xFFFFFFFF.toInt(), bold = true))
        val sub = when {
            s == null || !Players.onWatch(this) && Link.status == Link.Status.NO_PHONE -> "Tap to open"
            idle -> "Press play to carry on"
            else -> tileArtist(s.optString("artist"), away)
        }
        song.addContent(text(sub, 12f, 0xFFBBBBBB.toInt(), bold = false))
        col.addContent(song.build())
        col.addContent(LayoutElementBuilders.Spacer.Builder().setHeight(pdp(8f)).build())

        val playing = s?.optBoolean("playing") == true
        val row = LayoutElementBuilders.Row.Builder().setVerticalAlignment(LayoutElementBuilders.VERTICAL_ALIGN_CENTER)
        val dim = ButtonColors(argb(0xFF2A2A2A.toInt()), argb(0xFFFFFFFF.toInt()))
        row.addContent(button(dev, PREV, "prev", "Previous", 44f, dim))
        row.addContent(LayoutElementBuilders.Spacer.Builder().setWidth(pdp(8f)).build())
        row.addContent(button(dev, TOGGLE, if (playing) "pause" else "play", if (playing) "Pause" else "Play", 56f,
            ButtonColors(argb(AMBER), argb(INK))))
        row.addContent(LayoutElementBuilders.Spacer.Builder().setWidth(pdp(8f)).build())
        row.addContent(button(dev, NEXT, "next", "Next", 44f, dim))
        col.addContent(row.build())

        return LayoutElementBuilders.Box.Builder()
            .setWidth(androidx.wear.protolayout.DimensionBuilders.expand()).setHeight(androidx.wear.protolayout.DimensionBuilders.expand())
            .setHorizontalAlignment(LayoutElementBuilders.HORIZONTAL_ALIGN_CENTER)
            .setVerticalAlignment(LayoutElementBuilders.VERTICAL_ALIGN_CENTER)
            .addContent(col.build()).build()
    }

    private fun text(t: String, size: Float, color: Int, bold: Boolean) = LayoutElementBuilders.Text.Builder()
        .setText(t.ifEmpty { " " }).setMaxLines(1)
        .setModifiers(ModifiersBuilders.Modifiers.Builder().setPadding(
            ModifiersBuilders.Padding.Builder().setStart(pdp(24f)).setEnd(pdp(24f)).build()).build())
        .setFontStyle(LayoutElementBuilders.FontStyle.Builder().setSize(sp(size)).setColor(argb(color))
            .setWeight(if (bold) LayoutElementBuilders.FONT_WEIGHT_BOLD else LayoutElementBuilders.FONT_WEIGHT_NORMAL).build())
        .build()

    private fun button(dev: DeviceParameters, id: String, icon: String, label: String, size: Float, colors: ButtonColors): LayoutElement {
        val click = ModifiersBuilders.Clickable.Builder().setId(id).setOnClick(ActionBuilders.LoadAction.Builder().build()).build()
        return Button.Builder(this, click).setIconContent(icon).setContentDescription(label)
            .setSize(pdp(size)).setButtonColors(colors).build()
    }

    override fun onTileResourcesRequest(req: RequestBuilders.ResourcesRequest): ListenableFuture<ResourceBuilders.Resources> {
        val b = ResourceBuilders.Resources.Builder().setVersion(req.version)
        fun icon(id: String, res: Int) = b.addIdToImageMapping(id, ResourceBuilders.ImageResource.Builder()
            .setAndroidResourceByResId(ResourceBuilders.AndroidImageResourceByResId.Builder().setResourceId(res).build()).build())
        icon("play", R.drawable.ic_play); icon("pause", R.drawable.ic_pause)
        icon("prev", R.drawable.ic_prev); icon("next", R.drawable.ic_next)
        Players.art(this)?.let { a -> b.addIdToImageMapping("art", ResourceBuilders.ImageResource.Builder()
            .setInlineResource(round(a, 112)).build()) }
        return Futures.immediateFuture(b.build())
    }

    /** The cover as a round picture, in the tile's own pixel format (RGB 565). */
    private fun round(src: Bitmap, px: Int): ResourceBuilders.InlineImageResource {
        val out = Bitmap.createBitmap(px, px, Bitmap.Config.ARGB_8888)
        val scaled = Bitmap.createScaledBitmap(src, px, px, true)
        val p = Paint(Paint.ANTI_ALIAS_FLAG).apply { shader = BitmapShader(scaled, Shader.TileMode.CLAMP, Shader.TileMode.CLAMP) }
        Canvas(out).apply { drawColor(android.graphics.Color.BLACK); drawCircle(px / 2f, px / 2f, px / 2f, p) }
        val rgb = out.copy(Bitmap.Config.RGB_565, false)
        val buf = ByteBuffer.allocate(rgb.byteCount); rgb.copyPixelsToBuffer(buf)
        return ResourceBuilders.InlineImageResource.Builder().setData(buf.array()).setWidthPx(px).setHeightPx(px)
            .setFormat(ResourceBuilders.IMAGE_FORMAT_RGB_565).build()
    }
}

/** The tile's artist line: with "· on <it>" once while the phone controls another player (`away`). */
// (a song with no artist comes as just "on <it>": said once, not twice)
internal fun tileArtist(a: String, away: String) = if (away.isEmpty() || a == "on $away") a else a.removeSuffix(" · on $away") + " · on $away"

/** The phone's messages with no StormAmp screen open (for the tile): Google Play services starts this. */
class WatchListener : WearableListenerService() {
    override fun onMessageReceived(e: MessageEvent) {
        if (!e.path.startsWith("/stormamp/")) return
        Link.attach(this)
        Link.onMessageReceived(e)
    }
}
