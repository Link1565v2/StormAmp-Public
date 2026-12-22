package io.github.stormamp

import android.content.Context
import android.net.ConnectivityManager
import org.json.JSONObject
import java.net.HttpURLConnection
import java.net.Inet4Address
import java.net.URL
import java.util.concurrent.Executors
import java.util.concurrent.TimeUnit
import java.util.concurrent.atomic.AtomicReference

/**
 * Looking for StormAmp on the home network, so a TV needn't type its address: every address
 * on this device's own network (its /24) is asked for the server's /api/find (app.py) on
 * StormAmp's usual port, a few dozen at a time. The first to answer gives the home address,
 * and its web address (the server's public name, if it has one).
 */
object Find {
    const val PORT = 8765

    /** What was found: the home address (http://ip:8765) and the web address (or ""). */
    data class Found(val home: String, val web: String)

    /** This device's own IPv4 address on its network, or null: only on Wi-Fi or Ethernet (on
     *  mobile data there's no home network to look on, only the phone company's). */
    fun ownIp(ctx: Context): String? {
        val cm = ctx.getSystemService(Context.CONNECTIVITY_SERVICE) as ConnectivityManager
        val net = cm.activeNetwork ?: return null
        val caps = cm.getNetworkCapabilities(net) ?: return null
        if (!caps.hasTransport(android.net.NetworkCapabilities.TRANSPORT_WIFI) && !caps.hasTransport(android.net.NetworkCapabilities.TRANSPORT_ETHERNET)) return null
        val lp = cm.getLinkProperties(net) ?: return null
        return lp.linkAddresses.map { it.address }.firstOrNull { it is Inet4Address && !it.isLoopbackAddress }?.hostAddress
    }

    /** Asks one address; the answer, or null. */
    private fun ask(ip: String): Found? = try {
        val c = URL("http://$ip:$PORT/api/find").openConnection() as HttpURLConnection
        c.connectTimeout = 700; c.readTimeout = 1500
        try {
            if (c.responseCode != 200) null
            else {
                val j = JSONObject(c.inputStream.bufferedReader().use { it.readText() })
                if (j.optString("app") != "StormAmp") null
                else Found("http://$ip:$PORT", if (j.isNull("web")) "" else j.optString("web").trimEnd('/'))
            }
        } finally { c.disconnect() }
    } catch (e: Exception) { null }

    /** Looks (in the background, a few seconds); [done] gets what was found, or null, on a background thread. */
    fun look(ctx: Context, done: (Found?) -> Unit) {
        Thread {
            val ip = ownIp(ctx)
            if (ip == null) { done(null); return@Thread }
            val net = ip.substringBeforeLast('.')
            val found = AtomicReference<Found?>(null)
            val pool = Executors.newFixedThreadPool(48)
            for (i in 1..254) pool.execute { if (found.get() == null) ask("$net.$i")?.let { found.compareAndSet(null, it) } }
            pool.shutdown()
            // (stopping as soon as one answers)
            val until = System.currentTimeMillis() + 15_000
            while (!pool.isTerminated && found.get() == null && System.currentTimeMillis() < until) pool.awaitTermination(150, TimeUnit.MILLISECONDS)
            pool.shutdownNow()
            done(found.get())
        }.start()
    }
}
