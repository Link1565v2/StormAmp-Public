package io.github.stormamp.wear

import android.content.Context
import android.graphics.Bitmap
import android.graphics.BitmapShader
import android.graphics.Canvas
import android.graphics.Paint
import android.graphics.Shader
import androidx.wear.protolayout.ActionBuilders
import androidx.wear.protolayout.ColorBuilders.argb
import androidx.wear.protolayout.DimensionBuilders.dp as pdp
import androidx.wear.protolayout.DimensionBuilders.sp
import androidx.wear.protolayout.LayoutElementBuilders
import androidx.wear.protolayout.ModifiersBuilders
import androidx.wear.protolayout.ResourceBuilders
import androidx.wear.protolayout.TimelineBuilders
import androidx.wear.tiles.RequestBuilders
import androidx.wear.tiles.TileBuilders
import androidx.wear.tiles.TileService
import com.google.common.util.concurrent.Futures
import com.google.common.util.concurrent.ListenableFuture
import java.nio.ByteBuffer

/**
 * StormAmp's Recent tile (2026-11-11), as YouTube Music's: the favourite and the playlists played
 * lately, as their covers. Tap one and it plays (on the phone; on the watch while that's the
 * player chosen in the Library).
 */
class RecentTile : TileService() {
    companion object {
        fun refresh(c: Context) { runCatching { getUpdater(c).requestUpdate(RecentTile::class.java) } }
    }

    private fun items() = Recent.items()

    override fun onTileRequest(req: RequestBuilders.TileRequest): ListenableFuture<TileBuilders.Tile> {
        Link.attach(this)
        val pressed = req.currentState.lastClickableId
        if (pressed.startsWith("r:")) items().getOrNull(pressed.removePrefix("r:").toIntOrNull() ?: -1)?.let { Recent.play(this, it.optString("id")) }
        Recent.freshen(this)
        val list = items()
        list.forEach { Link.thumb(this, it.optString("u")) }   // (asked for: the tile's drawn again as they come)
        return Futures.immediateFuture(TileBuilders.Tile.Builder().setResourcesVersion(version(list))
            .setFreshnessIntervalMillis(30 * 60_000L)
            .setTileTimeline(TimelineBuilders.Timeline.fromLayoutElement(layout(list))).build())
    }


    private fun version(list: List<org.json.JSONObject>) = "r1:" + list.joinToString(",") {
        it.optString("id") + (if (Link.thumbs[thumbId(it.optString("u"))] != null) "+" else "-")
    }

    private fun layout(list: List<org.json.JSONObject>): LayoutElementBuilders.LayoutElement {
        val col = LayoutElementBuilders.Column.Builder().setHorizontalAlignment(LayoutElementBuilders.HORIZONTAL_ALIGN_CENTER)
        col.addContent(text("Recent", 13f, AMBER, true))
        col.addContent(LayoutElementBuilders.Spacer.Builder().setHeight(pdp(6f)).build())
        if (list.isEmpty()) {
            col.addContent(text(if (Link.status == Link.Status.NO_PHONE) "Can't reach your phone" else "Looking…", 13f, 0xFFBBBBBB.toInt(), false))
        } else for (r in 0..1) {
            val row = LayoutElementBuilders.Row.Builder()
            for (k in 0..1) {
                val i = r * 2 + k
                val o = list.getOrNull(i) ?: continue
                if (k == 1) row.addContent(LayoutElementBuilders.Spacer.Builder().setWidth(pdp(10f)).build())
                row.addContent(cell(i, o))
            }
            col.addContent(row.build())
            if (r == 0) col.addContent(LayoutElementBuilders.Spacer.Builder().setHeight(pdp(8f)).build())
        }
        return LayoutElementBuilders.Box.Builder()
            .setWidth(androidx.wear.protolayout.DimensionBuilders.expand()).setHeight(androidx.wear.protolayout.DimensionBuilders.expand())
            .setHorizontalAlignment(LayoutElementBuilders.HORIZONTAL_ALIGN_CENTER).setVerticalAlignment(LayoutElementBuilders.VERTICAL_ALIGN_CENTER)
            .addContent(col.build()).build()
    }

    /** One recent: its cover (or its name, until the cover's here), round, tappable. */
    private fun cell(i: Int, o: org.json.JSONObject): LayoutElementBuilders.LayoutElement {
        val click = ModifiersBuilders.Clickable.Builder().setId("r:$i").setOnClick(ActionBuilders.LoadAction.Builder().build()).build()
        val mods = ModifiersBuilders.Modifiers.Builder().setClickable(click)
            .setSemantics(ModifiersBuilders.Semantics.Builder().setContentDescription("Play " + o.optString("t")).build())
            .setBackground(ModifiersBuilders.Background.Builder().setColor(argb(0xFF2A2A2A.toInt()))
                .setCorner(ModifiersBuilders.Corner.Builder().setRadius(pdp(30f)).build()).build()).build()
        val has = Link.thumbs[thumbId(o.optString("u"))] != null
        val inner: LayoutElementBuilders.LayoutElement = if (has)
            LayoutElementBuilders.Image.Builder().setResourceId("c$i").setWidth(pdp(60f)).setHeight(pdp(60f)).build()
        else text(o.optString("t").removePrefix("★ ").take(14), 10f, 0xFFFFFFFF.toInt(), false)
        return LayoutElementBuilders.Box.Builder().setWidth(pdp(60f)).setHeight(pdp(60f)).setModifiers(mods)
            .setHorizontalAlignment(LayoutElementBuilders.HORIZONTAL_ALIGN_CENTER).setVerticalAlignment(LayoutElementBuilders.VERTICAL_ALIGN_CENTER)
            .addContent(inner).build()
    }

    private fun text(t: String, size: Float, color: Int, bold: Boolean) = LayoutElementBuilders.Text.Builder()
        .setText(t.ifEmpty { " " }).setMaxLines(2)
        .setFontStyle(LayoutElementBuilders.FontStyle.Builder().setSize(sp(size)).setColor(argb(color))
            .setWeight(if (bold) LayoutElementBuilders.FONT_WEIGHT_BOLD else LayoutElementBuilders.FONT_WEIGHT_NORMAL).build()).build()

    override fun onTileResourcesRequest(req: RequestBuilders.ResourcesRequest): ListenableFuture<ResourceBuilders.Resources> {
        val b = ResourceBuilders.Resources.Builder().setVersion(req.version)
        items().forEachIndexed { i, o ->
            Link.thumbs[thumbId(o.optString("u"))]?.let { bm ->
                b.addIdToImageMapping("c$i", ResourceBuilders.ImageResource.Builder().setInlineResource(round(bm, 120)).build())
            }
        }
        return Futures.immediateFuture(b.build())
    }

    private fun round(src: Bitmap, px: Int): ResourceBuilders.InlineImageResource {
        val out = Bitmap.createBitmap(px, px, Bitmap.Config.ARGB_8888)
        val p = Paint(Paint.ANTI_ALIAS_FLAG).apply { shader = BitmapShader(Bitmap.createScaledBitmap(src, px, px, true), Shader.TileMode.CLAMP, Shader.TileMode.CLAMP) }
        Canvas(out).apply { drawColor(android.graphics.Color.BLACK); drawCircle(px / 2f, px / 2f, px / 2f, p) }
        val rgb = out.copy(Bitmap.Config.RGB_565, false)
        val buf = ByteBuffer.allocate(rgb.byteCount); rgb.copyPixelsToBuffer(buf)
        return ResourceBuilders.InlineImageResource.Builder().setData(buf.array()).setWidthPx(px).setHeightPx(px)
            .setFormat(ResourceBuilders.IMAGE_FORMAT_RGB_565).build()
    }
}

/** The playlists played lately (the phone keeps them: WearLibrary.recent), for the Recent tile and the Library. */
object Recent {
    private var askedAt = 0L

    fun items(): List<org.json.JSONObject> = Link.recent?.optJSONArray("items")?.let { a -> (0 until a.length()).map { a.getJSONObject(it) } }.orEmpty().take(4)

    /** Asked of the phone again, at most once a minute. */
    fun freshen(c: Context) {
        val now = android.os.SystemClock.elapsedRealtime()
        if (Link.recent == null || now - askedAt > 60_000) { askedAt = now; Link.askRecent(c) }
    }

    internal fun pid(id: String) = id.removePrefix("fav:").removePrefix("shuf:").removePrefix("plt:").substringBefore(':')

    /** Kept on the watch (so it plays there with no sign-in). */
    fun kept(c: Context, id: String) = Store.list(c, pid(id)) != null

    /** One tapped: the phone plays it as it would from the car; or the watch, while it's the player. */
    fun play(c: Context, id: String) {
        if (Players.onWatch(c)) WatchHub.playPlaylist(c, pid(id), shuffle = !id.startsWith("plt:"))
        else Link.playOnPhone(c, id)
    }
}
