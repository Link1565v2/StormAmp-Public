@file:androidx.annotation.OptIn(androidx.media3.common.util.UnstableApi::class)

package io.github.stormamp

import android.os.SystemClock
import androidx.media3.common.C
import androidx.media3.exoplayer.audio.TeeAudioProcessor
import java.nio.ByteBuffer
import java.nio.ByteOrder
import kotlin.math.PI
import kotlin.math.cos
import kotlin.math.log10
import kotlin.math.max
import kotlin.math.pow
import kotlin.math.sin
import kotlin.math.sqrt

/**
 * The Now Playing visualiser's spectrum (static/viz.js), from the sound on its way to the
 * speaker: the player's audio passes through here unchanged (Hub's TeeAudioProcessor), and
 * only while the visualiser shows (`wanted`) is it looked at.
 *
 * Every 1024 samples: a 2048-sample FFT (Hann window) of the channels mixed, as BANDS
 * bands spaced evenly in pitch from 40 Hz to 16 kHz, each 0..255 (-70..0 dB). The sound
 * reaches here about LATENCY_MS before it's heard (the player's buffer), so each frame is
 * kept until its moment and levels() gives the one being heard now.
 */
object Spectrum : TeeAudioProcessor.AudioBufferSink {
    const val BANDS = 64
    private const val N = 2048
    private const val HOP = 1024
    private const val LATENCY_MS = 290L

    @Volatile var wanted = false

    private var rate = 44100
    private var channels = 2
    private var encoding = C.ENCODING_PCM_16BIT
    private val ring = FloatArray(N)
    private var filled = 0          // samples in ring (up to N)
    private var sinceHop = 0
    private val window = FloatArray(N) { (0.5 - 0.5 * cos(2 * PI * it / (N - 1))).toFloat() }
    private val re = FloatArray(N)
    private val im = FloatArray(N)
    private var edges = IntArray(BANDS + 1)

    private class Frame(val at: Long, val bands: ByteArray)
    private val frames = ArrayDeque<Frame>()
    private val lock = Any()
    private val silent = ByteArray(BANDS)

    override fun flush(sampleRateHz: Int, channelCount: Int, encoding: Int) {
        rate = sampleRateHz; channels = max(1, channelCount); this.encoding = encoding
        filled = 0; sinceHop = 0
        edges = IntArray(BANDS + 1) { b ->
            val f = 40.0 * (16000.0 / 40.0).pow(b.toDouble() / BANDS)
            (f * N / rate).toInt().coerceIn(1, N / 2)
        }
        synchronized(lock) { frames.clear() }
    }

    override fun handleBuffer(buffer: ByteBuffer) {
        if (!wanted) return
        val b = buffer.duplicate().order(ByteOrder.nativeOrder())
        val bytes = when (encoding) { C.ENCODING_PCM_16BIT -> 2; C.ENCODING_PCM_FLOAT -> 4; else -> return }
        val total = b.remaining() / (bytes * channels)
        val now = SystemClock.elapsedRealtime()
        for (k in 0 until total) {
            var sum = 0f
            for (c in 0 until channels) sum += if (bytes == 2) b.short / 32768f else b.float
            ring[(filled++) % N] = sum / channels
            if (filled >= 2 * N) filled -= N         // (only the position in the ring matters past N)
            if (++sinceHop >= HOP && filled >= N) {
                sinceHop = 0
                // this sample is heard about LATENCY_MS after the last of the buffer is
                val at = now + LATENCY_MS - (total - k) * 1000L / rate
                val bands = analyse()
                synchronized(lock) {
                    frames.addLast(Frame(at, bands))
                    while (frames.size > 64) frames.removeFirst()
                }
            }
        }
    }

    private fun analyse(): ByteArray {
        val start = filled % N
        for (i in 0 until N) { re[i] = ring[(start + i) % N] * window[i]; im[i] = 0f }
        fft(re, im)
        val out = ByteArray(BANDS)
        val full = N / 4f                            // a full-scale sine's peak, through the window
        for (b in 0 until BANDS) {
            val lo = edges[b]; val hi = max(lo + 1, edges[b + 1])
            var peak = 0f
            for (i in lo until hi.coerceAtMost(N / 2)) peak = max(peak, sqrt(re[i] * re[i] + im[i] * im[i]))
            val db = 20 * log10(max(peak / full, 1e-6f))
            out[b] = (((db + 70) / 70).coerceIn(0f, 1f) * 255).toInt().toByte()
        }
        return out
    }

    /** The bands being heard now (BANDS numbers 0..255, comma-separated), or "" for none. */
    fun levels(): String {
        val now = SystemClock.elapsedRealtime()
        var f: Frame? = null
        synchronized(lock) {
            while (frames.isNotEmpty() && frames.first().at <= now) f = frames.removeFirst()
            if (f != null) frames.addFirst(f!!)      // (the one heard now, till the next is due)
        }
        val bands = f?.takeIf { now - it.at < 400 }?.bands ?: silent   // (paused: settles to nothing)
        return bands.joinToString(",") { (it.toInt() and 255).toString() }
    }

    private fun fft(re: FloatArray, im: FloatArray) {
        val n = re.size
        var j = 0
        for (i in 1 until n) {
            var bit = n shr 1
            while (j and bit != 0) { j = j xor bit; bit = bit shr 1 }
            j = j xor bit
            if (i < j) { var t = re[i]; re[i] = re[j]; re[j] = t; t = im[i]; im[i] = im[j]; im[j] = t }
        }
        var len = 2
        while (len <= n) {
            val ang = -2 * PI / len
            val wr = cos(ang).toFloat(); val wi = sin(ang).toFloat()
            var i = 0
            while (i < n) {
                var cr = 1f; var ci = 0f
                for (k in 0 until len / 2) {
                    val a = i + k; val c = a + len / 2
                    val xr = re[c] * cr - im[c] * ci; val xi = re[c] * ci + im[c] * cr
                    re[c] = re[a] - xr; im[c] = im[a] - xi
                    re[a] += xr; im[a] += xi
                    val nr = cr * wr - ci * wi; ci = cr * wi + ci * wr; cr = nr
                }
                i += len
            }
            len = len shl 1
        }
    }
}
