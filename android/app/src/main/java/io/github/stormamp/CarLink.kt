package io.github.stormamp

import android.content.BroadcastReceiver
import android.content.Context
import android.content.Intent
import android.content.IntentFilter
import android.net.Uri
import android.net.wifi.SupplicantState
import android.net.wifi.WifiManager
import android.os.Handler
import android.os.HandlerThread
import android.os.Looper
import androidx.core.content.ContextCompat

/**
 * How the phone's link to the car is doing, written into [PlayLog] during an Android Auto drive
 * (2026-11-24: glitches in the car with the player itself clean, and nothing kept to say whether
 * the wireless link was to blame). A reading every 2 s; a line every 30 s while playing, and one
 * straight away when the Wi-Fi is lost, comes back, or turns weak. Only numbers: never the
 * network's name or address.
 *
 * [mark] is the car's Mark Glitch button: the moment, where the song was, and the link just then.
 *
 * Android Auto's own "is a car connected" provider (what androidx.car.app's CarConnection reads)
 * says when a drive starts and ends: a media controller staying connected doesn't, as Android
 * Auto can keep one after the car has gone.
 *
 * Only with Playback Logging on ([PlayLog.on]): off, there are no readings and no button.
 */
object CarLink {
    private const val PROVIDER = "content://androidx.car.app.connection"
    private const val STATE = "CarConnectionState"
    private const val UPDATED = "androidx.car.app.connection.action.CAR_CONNECTION_UPDATED"
    private const val PROJECTION = 2
    private const val EVERY_MS = 2_000L
    private const val PER_LINE = 15          // readings to a line: 30 s
    private const val RECENT = 5             // readings a mark looks back over: 10 s
    const val WEAK = -75                     // dBm: said at once when it falls to this...
    const val FINE = -70                     // ...and again when it's back up to this

    data class Reading(val rssi: Int, val tx: Int, val rx: Int, val mhz: Int)

    /** Turns readings into lines. Apart from the phone so it can be tested with made-up ones. */
    class Watch {
        private val window = ArrayList<Reading?>()
        private val recent = ArrayDeque<Reading?>()
        private var had = false
        private var lost = false
        private var weak = false

        /** A reading (null: no Wi-Fi). Returns the lines it calls for, if any. */
        fun add(r: Reading?, playing: Boolean): List<String> {
            val out = ArrayList<String>()
            recent.addLast(r); while (recent.size > RECENT) recent.removeFirst()
            if (r == null) {
                if (had && !lost) { lost = true; weak = false; out.add("car link LOST: no Wi-Fi") }
            } else {
                if (lost) { lost = false; out.add("car link back: ${r.rssi} dBm, ${r.tx}/${r.rx} Mbps, ${r.mhz} MHz") }
                had = true
                if (!weak && r.rssi <= WEAK) { weak = true; out.add("car link WEAK: ${r.rssi} dBm, ${r.tx}/${r.rx} Mbps") }
                else if (weak && r.rssi >= FINE) { weak = false; out.add("car link fine again: ${r.rssi} dBm") }
            }
            if (playing) window.add(r)
            if (window.size >= PER_LINE) { summary()?.let { out.add(it) }; window.clear() }
            return out
        }

        private fun summary(): String? {
            val got = window.filterNotNull()
            if (got.isEmpty()) return if (had) "car link ${window.size * 2} s: no Wi-Fi" else null   // (by cable: nothing to say)
            return "car link ${window.size * 2} s: signal ${got.map { it.rssi }.sorted()[got.size / 2]} dBm (worst ${got.minOf { it.rssi }}), " +
                "send ${got.minOf { it.tx }}-${got.maxOf { it.tx }} Mbps, receive ${got.minOf { it.rx }}-${got.maxOf { it.rx }} Mbps, " +
                "${got.last().mhz} MHz, ${window.size - got.size} of ${window.size} readings without Wi-Fi"
        }

        /** The link over the last 10 s, for a mark. */
        fun now(): String {
            val got = recent.filterNotNull()
            if (got.isEmpty()) return "no Wi-Fi reading"
            val r = got.last()
            return "link ${r.rssi} dBm (worst in 10 s ${got.minOf { it.rssi }}), ${r.tx}/${r.rx} Mbps, ${r.mhz} MHz, " +
                "${recent.size - got.size} of ${recent.size} readings without Wi-Fi"
        }
    }

    /** Is Android Auto connected? On the main thread. */
    @Volatile var inCar = false
        private set
    var onChange: (() -> Unit)? = null           // (the session's buttons follow it)

    private val main = Handler(Looper.getMainLooper())
    private var app: Context? = null
    private var thread: HandlerThread? = null
    private var worker: Handler? = null
    private var watch = Watch()

    private val updated = object : BroadcastReceiver() {
        // (anyone could send this, so it only prompts asking the provider)
        override fun onReceive(c: Context, i: Intent) = check()
    }

    private val tick = object : Runnable {
        override fun run() {
            if (!inCar) return
            val playing = Hub.player?.isPlaying == true
            val c = app
            worker?.post {
                val r = c?.let { read(it) }
                main.post { if (inCar) watch.add(r, playing).forEach { PlayLog.add(it) } }
            }
            main.postDelayed(this, EVERY_MS)
        }
    }

    fun start(c: Context) {
        if (app != null) return
        app = c.applicationContext
        thread = HandlerThread("car-link").also { it.start(); worker = Handler(it.looper) }
        ContextCompat.registerReceiver(c.applicationContext, updated, IntentFilter(UPDATED), ContextCompat.RECEIVER_EXPORTED)
        check()
    }

    fun stop() {
        val c = app ?: return
        runCatching { c.unregisterReceiver(updated) }
        main.removeCallbacks(tick)
        onChange = null
        set(false)
        thread?.quitSafely(); thread = null; worker = null
        app = null
    }

    /** Playback Logging was switched: starts or stops mid-drive. From any thread. */
    fun refresh() { main.post { check() } }

    private fun check() {
        val c = app ?: return
        if (!PlayLog.on) { set(false); return }
        worker?.post {
            val now = runCatching {
                c.contentResolver.query(Uri.parse(PROVIDER), arrayOf(STATE), null, null, null)?.use { q ->
                    q.moveToFirst() && q.getInt(q.getColumnIndexOrThrow(STATE)) == PROJECTION
                }
            }.getOrNull() ?: false
            main.post { if (app != null) set(now) }
        }
    }

    /** A drive starting or ending. On the main thread. */
    fun set(connected: Boolean) {
        val now = connected && PlayLog.on
        if (now == inCar) return
        inCar = now
        main.removeCallbacks(tick)
        if (now) {
            watch = Watch()
            PlayLog.add("car: Android Auto connected")
            main.post(tick)
        } else PlayLog.add("car: Android Auto gone")
        onChange?.invoke()
    }

    /** The Wi-Fi as it is now, or null for none. Needs no location permission for these numbers. */
    @Suppress("DEPRECATION")
    fun read(c: Context): Reading? = runCatching {
        val i = (c.getSystemService(Context.WIFI_SERVICE) as WifiManager).connectionInfo ?: return null
        if (i.supplicantState != SupplicantState.COMPLETED || i.frequency <= 0 || i.rssi <= -127) null
        else Reading(i.rssi, i.txLinkSpeedMbps, i.rxLinkSpeedMbps, i.frequency)
    }.getOrNull()

    /** The car's Mark Glitch button. */
    fun mark(where: String) = PlayLog.add("GLITCH MARKED in the car | $where | ${watch.now()}")
}
