@file:androidx.annotation.OptIn(androidx.media3.common.util.UnstableApi::class)

package io.github.stormamp

import android.content.Context
import androidx.media3.common.C
import androidx.media3.common.audio.AudioProcessor
import androidx.media3.common.audio.BaseAudioProcessor
import java.nio.ByteBuffer
import kotlin.math.PI
import kotlin.math.abs
import kotlin.math.cos
import kotlin.math.max
import kotlin.math.pow
import kotlin.math.roundToInt
import kotlin.math.sin
import kotlin.math.sqrt

/**
 * The equaliser (2026-11-10, the owner's request): the web screens' Settings › Equaliser…
 * (static/eq.js, PS.eq), in the app's own player, so it's there in the car and with the screen
 * off. The same six bands as the browser's (Web Audio's filters, the "Audio EQ Cookbook" ones):
 * a 60 Hz low shelf, peaks at 150 Hz, 400 Hz, 1 kHz and 2.4 kHz (Q 1), a 15 kHz high shelf,
 * ±12 dB; everything turned down by the biggest boost first, so a boost can't clip.
 * Remembered (prefs "eq"), so it's on from the start, before the screens have opened.
 * 16-bit or float PCM (what the player hands audio processors); off, it copies straight through.
 */
object Equaliser : BaseAudioProcessor() {
    private val FREQS = doubleArrayOf(60.0, 150.0, 400.0, 1000.0, 2400.0, 15000.0)
    private const val PREFS = "eq"

    @Volatile private var gains = DoubleArray(6)
    @Volatile private var on = false
    @Volatile private var changed = true

    private var rate = 44100
    private var channels = 2
    private var encoding = C.ENCODING_PCM_16BIT
    private var active = false                         // (on, with gains, as last set up)
    private var pre = 1.0
    private val b = Array(6) { DoubleArray(5) }         // per band: b0 b1 b2 a1 a2 (a0 divided out)
    private var z = Array(0) { DoubleArray(2) }         // per band and channel: the filter's state

    /** From the screens (Hub.settings): {on, gains: [6 dB]}. */
    fun set(c: Context?, enabled: Boolean, g: DoubleArray) {
        gains = DoubleArray(6) { (g.getOrNull(it) ?: 0.0).coerceIn(-12.0, 12.0) }
        on = enabled
        changed = true
        c?.getSharedPreferences(PREFS, Context.MODE_PRIVATE)?.edit()
            ?.putBoolean("on", on)?.putString("gains", gains.joinToString(","))?.apply()
    }

    fun load(c: Context) {
        val p = c.getSharedPreferences(PREFS, Context.MODE_PRIVATE)
        val g = p.getString("gains", "")!!.split(",").mapNotNull { it.toDoubleOrNull() }
        if (g.size == 6) { gains = g.toDoubleArray(); on = p.getBoolean("on", false); changed = true }
    }

    override fun onConfigure(f: AudioProcessor.AudioFormat): AudioProcessor.AudioFormat {
        if (f.encoding != C.ENCODING_PCM_16BIT && f.encoding != C.ENCODING_PCM_FLOAT) return AudioProcessor.AudioFormat.NOT_SET   // (left out)
        rate = f.sampleRate; channels = max(1, f.channelCount); encoding = f.encoding
        changed = true
        return f
    }

    override fun onFlush() { z = Array(6 * channels) { DoubleArray(2) } }
    override fun onReset() { z = Array(0) { DoubleArray(2) } }

    private fun setUp() {
        changed = false
        val g = gains
        active = on && g.any { abs(it) > 0.05 }
        if (z.size != 6 * channels) z = Array(6 * channels) { DoubleArray(2) }
        pre = 10.0.pow(-max(0.0, g.max()) / 20)
        for (i in 0 until 6) {
            val a = 10.0.pow(g[i] / 40)
            val w = 2 * PI * minOf(FREQS[i], rate * 0.45) / rate
            val cw = cos(w); val sw = sin(w)
            val c = when (i) {
                0, 5 -> {          // shelves (slope 1, as Web Audio's)
                    val al = sw / 2 * sqrt(2.0); val sa = 2 * sqrt(a) * al
                    if (i == 0) doubleArrayOf(
                        a * ((a + 1) - (a - 1) * cw + sa), 2 * a * ((a - 1) - (a + 1) * cw), a * ((a + 1) - (a - 1) * cw - sa),
                        (a + 1) + (a - 1) * cw + sa, -2 * ((a - 1) + (a + 1) * cw), (a + 1) + (a - 1) * cw - sa)
                    else doubleArrayOf(
                        a * ((a + 1) + (a - 1) * cw + sa), -2 * a * ((a - 1) + (a + 1) * cw), a * ((a + 1) + (a - 1) * cw - sa),
                        (a + 1) - (a - 1) * cw + sa, 2 * ((a - 1) - (a + 1) * cw), (a + 1) - (a - 1) * cw - sa)
                }
                else -> {          // peaks, Q 1
                    val al = sw / 2
                    doubleArrayOf(1 + al * a, -2 * cw, 1 - al * a, 1 + al / a, -2 * cw, 1 - al / a)
                }
            }
            b[i][0] = c[0] / c[3]; b[i][1] = c[1] / c[3]; b[i][2] = c[2] / c[3]; b[i][3] = c[4] / c[3]; b[i][4] = c[5] / c[3]
        }
    }

    private fun filter(x0: Double, ch: Int): Double {
        var x = x0 * pre
        for (i in 0 until 6) {
            val k = b[i]; val s = z[i * channels + ch]
            val y = k[0] * x + s[0]
            s[0] = k[1] * x - k[3] * y + s[1]
            s[1] = k[2] * x - k[4] * y
            x = y
        }
        return x
    }

    override fun queueInput(input: ByteBuffer) {
        val n = input.remaining()
        if (n == 0) return
        if (changed) setUp()
        val out = replaceOutputBuffer(n)
        if (!active) { out.put(input); out.flip(); return }
        var ch = 0
        if (encoding == C.ENCODING_PCM_FLOAT) {
            while (input.remaining() >= 4) {
                out.putFloat(filter(input.float.toDouble(), ch).toFloat())
                ch = (ch + 1) % channels
            }
        } else {
            while (input.remaining() >= 2) {
                val y = filter(input.short / 32768.0, ch)
                out.putShort((y * 32768.0).roundToInt().coerceIn(-32768, 32767).toShort())
                ch = (ch + 1) % channels
            }
        }
        out.flip()
    }
}
