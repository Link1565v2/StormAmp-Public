@file:androidx.annotation.OptIn(androidx.media3.common.util.UnstableApi::class)

package io.github.stormamp

import android.content.Context
import android.graphics.Bitmap
import android.graphics.Canvas
import android.graphics.Paint
import android.graphics.Rect
import android.net.Uri
import androidx.media3.common.MediaMetadata
import androidx.media3.common.util.BitmapLoader
import androidx.media3.datasource.DataSourceBitmapLoader
import androidx.media3.session.CacheBitmapLoader
import com.google.common.util.concurrent.FutureCallback
import com.google.common.util.concurrent.Futures
import com.google.common.util.concurrent.ListenableFuture
import com.google.common.util.concurrent.MoreExecutors
import com.google.common.util.concurrent.SettableFuture

/**
 * The picture the media session hands the car, the lock screen and the notification for the
 * song playing now.
 *
 * Why it exists (2026-11-20: "sometimes album art doesn't change on Android Auto when going to
 * the next song"). Media3 asks for the song's cover when the song changes, and puts whatever
 * comes back into the session's details. If nothing comes back - the song has no cover at all,
 * or [ArtProvider] couldn't fetch it (no signal in the car, the server asleep, the cover not on
 * the phone yet) - Media3 sends the song's details with no picture, and Android Auto, which
 * keeps the last picture it managed to load, carries on showing the song before's cover. The
 * title and artist change; the picture doesn't.
 *
 * So this one never comes back empty-handed: the real cover when it can be had within
 * [BUDGET_MS], and otherwise a plain grey "no cover" square. A song's picture is then always
 * its own - at worst nothing to look at, never the song before's.
 *
 * (Only the song playing now goes through here. The car's queue and its lists are built from
 * `artworkData`, which StormAmp doesn't use, so they are untouched: a shared one-pixel-light
 * placeholder is never copied into a queue of thousands.)
 */
class ArtLoader(private val c: Context) : BitmapLoader {
    private val inner = CacheBitmapLoader(DataSourceBitmapLoader(c))

    override fun supportsMimeType(mimeType: String): Boolean = inner.supportsMimeType(mimeType)

    // the car's queue and the browse lists: left exactly as they were
    override fun decodeBitmap(data: ByteArray): ListenableFuture<Bitmap> = inner.decodeBitmap(data)
    override fun loadBitmap(uri: Uri): ListenableFuture<Bitmap> = inner.loadBitmap(uri)

    override fun loadBitmapFromMetadata(metadata: MediaMetadata): ListenableFuture<Bitmap> {
        val track = Track.ofMeta(metadata)
        val song = PlayLog.song(track)
        val phone = track?.hidden != false     // (its error could quote the file: not known is taken as a phone song)
        val started = System.currentTimeMillis()
        val real: ListenableFuture<Bitmap>? = when {
            metadata.artworkData != null -> inner.decodeBitmap(metadata.artworkData!!)
            metadata.artworkUri != null -> inner.loadBitmap(metadata.artworkUri!!)
            else -> null
        }
        if (real == null) {
            PlayLog.add("cover for $song: it has none, so the plain square (not the song before's)")
            return Futures.immediateFuture(noCover())
        }
        val out = SettableFuture.create<Bitmap>()
        // a cover that won't come: the plain square, so the car has something of this song's to
        // show rather than keeping the last one
        val giveUp = Runnable {
            if (out.set(noCover()))
                PlayLog.add("cover for $song: still not here after ${System.currentTimeMillis() - started} ms, so the plain square")
        }
        slow.schedule(giveUp, BUDGET_MS, java.util.concurrent.TimeUnit.MILLISECONDS)
        Futures.addCallback(real, object : FutureCallback<Bitmap> {
            override fun onSuccess(result: Bitmap?) {
                val took = System.currentTimeMillis() - started
                if (result != null && out.set(result)) PlayLog.add("cover for $song: shown, in $took ms")
            }
            override fun onFailure(t: Throwable) {
                val took = System.currentTimeMillis() - started
                if (out.set(noCover()))
                    PlayLog.add("cover for $song: couldn't be loaded in $took ms (${if (phone) t.javaClass.simpleName else t.message ?: t.javaClass.simpleName}), so the plain square")
            }
        }, MoreExecutors.directExecutor())
        return out
    }

    /** The plain "no cover" square, made once and shared. */
    private fun noCover(): Bitmap = placeholder ?: synchronized(this) {
        placeholder ?: draw().also { placeholder = it }
    }

    private var placeholder: Bitmap? = null

    private fun draw(): Bitmap {
        val b = Bitmap.createBitmap(SIZE, SIZE, Bitmap.Config.ARGB_8888)
        val g = Canvas(b)
        g.drawColor(BACK)
        val p = Paint().apply {
            isAntiAlias = true; color = FRONT; textSize = SIZE * 0.5f
            textAlign = Paint.Align.CENTER
        }
        val note = "♫"
        val r = Rect()
        p.getTextBounds(note, 0, note.length, r)
        g.drawText(note, SIZE / 2f, SIZE / 2f + r.height() / 2f, p)
        return b
    }

    companion object {
        /** How long the car waits for a cover before it gets the plain square instead. */
        const val BUDGET_MS = 4000L
        private const val SIZE = 320
        private const val BACK = 0xFF2A2A2E.toInt()   // (the app's own dark grey)
        private const val FRONT = 0xFF6E6E78.toInt()
        private val slow = java.util.concurrent.Executors.newSingleThreadScheduledExecutor { r ->
            Thread(r, "stormamp-art").apply { isDaemon = true }
        }

        /** Whether `b` is the plain "no cover" square rather than a real cover (for the tests;
         *  by its corner's colour, since what reaches a controller may have been resized). */
        fun isNoCover(b: Bitmap?): Boolean {
            if (b == null) return false
            val p = b.getPixel(b.width / 20, b.height / 20)
            fun close(a: Int, c: Int) = Math.abs(a - c) <= 12
            return close(android.graphics.Color.red(p), android.graphics.Color.red(BACK)) &&
                close(android.graphics.Color.green(p), android.graphics.Color.green(BACK)) &&
                close(android.graphics.Color.blue(p), android.graphics.Color.blue(BACK))
        }
    }
}
