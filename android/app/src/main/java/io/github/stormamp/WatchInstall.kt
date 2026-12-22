package io.github.stormamp

import android.content.Context
import android.content.pm.PackageInfo
import android.content.pm.PackageManager
import android.content.pm.Signature
import android.net.nsd.NsdManager
import android.net.nsd.NsdServiceInfo
import android.os.Build
import android.util.Log
import com.flyfishxu.kadb.Kadb
import com.flyfishxu.kadb.cert.KadbCert
import com.flyfishxu.kadb.cert.OkioFilePrivateKeyStore
import kotlinx.coroutines.runBlocking
import okio.Path.Companion.toPath
import org.json.JSONArray
import org.json.JSONObject
import java.io.File
import java.net.Inet4Address
import java.net.NetworkInterface
import java.security.MessageDigest
import java.util.concurrent.Executors

/**
 * Install on Watch (2026-11-13): the phone puts the StormAmp watch app on a Wear OS watch over the watch's
 * Wireless debugging, so nobody needs a PC or adb. The page (app.js watchInstallDialog) drives it and shows where it's
 * at (info(), asked every half second):
 *
 * - find(): looks on the Wi-Fi for watches with Wireless debugging on (their adb services: "_adb-tls-pairing._tcp"
 *   while the watch's Pair new device screen is open, "_adb-tls-connect._tcp" while Wireless debugging is on), with
 *   Android's NsdManager. This phone's own are left out.
 * - pair(): with the code the watch shows (Kadb.pair). The pairing is kept (the key in files/adb, the watch's id in
 *   prefs), so updating later needs only Wireless debugging on, no code.
 * - install(): fetches the watch app from the StormAmp server (/api/app/watch.apk, checked against its size and
 *   SHA-256, and signed with the same key as the phone app), checks the device really is a watch, and installs it (adb install -r: the watch keeps its songs and
 *   settings).
 *
 * The watch must be on the same Wi-Fi as the phone. Nothing here is sent anywhere but the watch and the server.
 */
object WatchInstall {
    private const val TAG = "StormAmpWatchInstall"
    private const val PAIR = "_adb-tls-pairing._tcp"
    private const val CONNECT = "_adb-tls-connect._tcp"

    private val work = Executors.newSingleThreadExecutor()
    private val lock = Any()
    /** Found on the Wi-Fi: service name -> its endpoint. */
    private val found = LinkedHashMap<String, Endpoint>()
    private val infoCallbacks = mutableListOf<Any>()   // (Android 14+: NsdManager.ServiceInfoCallback, let go in stop())
    private data class Endpoint(val name: String, val id: String, val kind: String, val host: String, val port: Int)

    @Volatile private var phase = "idle"       // idle, looking, pairing, paired, connecting, downloading, installing, done, error
    @Volatile private var error = ""
    @Volatile private var detail = ""
    @Volatile private var progress = 0          // (downloading: percent)
    @Volatile private var watchName = ""
    @Volatile private var installedName = ""

    private var nsd: NsdManager? = null
    private val listeners = mutableListOf<NsdManager.DiscoveryListener>()
    private var app: Context? = null
    private var keyReady = false

    private fun prefs(c: Context) = c.getSharedPreferences("watchinstall", Context.MODE_PRIVATE)

    /** The device id in an adb service name: "adb-RFGYB2AYVDP-x1y2z3" -> "RFGYB2AYVDP" (the same for a watch's
     *  pairing and connect services). */
    private fun idOf(name: String) = name.removePrefix("adb-").substringBeforeLast('-').ifEmpty { name }

    private fun ownAddresses(): Set<String> = runCatching {
        NetworkInterface.getNetworkInterfaces().toList().flatMap { it.inetAddresses.toList() }
            .filterIsInstance<Inet4Address>().map { it.hostAddress ?: "" }.toSet()
    }.getOrDefault(emptySet())

    /** For the page: {phase, error, detail, progress, watch, installed, watches: [{id, name, host, pair: port|0,
     *  connect: port|0, paired}]}. */
    fun info(): String {
        val paired = app?.let { prefs(it).getStringSet("paired", emptySet()) } ?: emptySet()
        val byId = LinkedHashMap<String, JSONObject>()
        synchronized(lock) {
            for (e in found.values) {
                val o = byId.getOrPut(e.id) { JSONObject().put("id", e.id).put("host", e.host).put("pair", 0).put("connect", 0).put("paired", e.id in paired) }
                o.put(if (e.kind == PAIR) "pair" else "connect", e.port).put("host", e.host)
            }
        }
        return JSONObject().put("phase", phase).put("error", error).put("detail", detail).put("progress", progress)
            .put("watch", watchName).put("installed", installedName)
            .put("watches", JSONArray(byId.values.toList())).toString()
    }

    private fun set(p: String, d: String = "", e: String = "") { phase = p; detail = d; error = e }

    private fun ensureKey(c: Context) {
        if (keyReady) return
        val dir = File(c.filesDir, "adb").apply { mkdirs() }
        KadbCert.configure(OkioFilePrivateKeyStore(File(dir, "adbkey.pem").absolutePath.toPath()))
        KadbCert.ensureReady()
        keyReady = true
    }

    /** Start looking on the Wi-Fi (again). Main thread. */
    fun find(c: Context) {
        app = c.applicationContext
        stop()
        synchronized(lock) { found.clear() }
        set("looking"); progress = 0; watchName = ""; installedName = ""
        val m = c.applicationContext.getSystemService(NsdManager::class.java) ?: return set("error", e = "This phone can't look on the Wi-Fi")
        nsd = m
        for (type in listOf(PAIR, CONNECT)) {
            val l = object : NsdManager.DiscoveryListener {
                override fun onDiscoveryStarted(t: String) {}
                override fun onDiscoveryStopped(t: String) {}
                override fun onStartDiscoveryFailed(t: String, code: Int) { Log.w(TAG, "discovery $t failed: $code") }
                override fun onStopDiscoveryFailed(t: String, code: Int) {}
                override fun onServiceFound(s: NsdServiceInfo) = resolve(m, s, type)
                override fun onServiceLost(s: NsdServiceInfo) { synchronized(lock) { found.remove(type + "/" + s.serviceName) } }
            }
            runCatching { m.discoverServices(type, NsdManager.PROTOCOL_DNS_SD, l); listeners += l }
                .onFailure { Log.w(TAG, "discover $type: ${it.message}") }
        }
    }

    private fun resolve(m: NsdManager, s: NsdServiceInfo, type: String) {
        val keep = { r: NsdServiceInfo ->
            @Suppress("DEPRECATION")
            val a = (if (Build.VERSION.SDK_INT >= 34) r.hostAddresses.firstOrNull { it is Inet4Address } ?: r.hostAddresses.firstOrNull() else r.host)
            val host = a?.hostAddress
            if (host != null && host !in ownAddresses()) synchronized(lock) {
                found[type + "/" + r.serviceName] = Endpoint(r.serviceName, idOf(r.serviceName), type, host, r.port)
            }
        }
        if (Build.VERSION.SDK_INT >= 34) {
            val cb = object : NsdManager.ServiceInfoCallback {
                override fun onServiceInfoCallbackRegistrationFailed(code: Int) {}
                override fun onServiceUpdated(r: NsdServiceInfo) { keep(r) }
                override fun onServiceLost() { synchronized(lock) { found.remove(type + "/" + s.serviceName) } }
                override fun onServiceInfoCallbackUnregistered() {}
            }
            runCatching { m.registerServiceInfoCallback(s, work, cb); synchronized(lock) { infoCallbacks.add(cb) } }
        } else {
            // (one resolve at a time on older Androids: queued on the worker, waiting for each)
            work.execute {
                val done = java.util.concurrent.CountDownLatch(1)
                @Suppress("DEPRECATION")
                runCatching {
                    m.resolveService(s, object : NsdManager.ResolveListener {
                        override fun onResolveFailed(si: NsdServiceInfo, code: Int) { done.countDown() }
                        override fun onServiceResolved(r: NsdServiceInfo) { keep(r); done.countDown() }
                    })
                }.onFailure { done.countDown() }
                done.await(10, java.util.concurrent.TimeUnit.SECONDS)
            }
        }
    }

    /** Stop looking (the dialog closed). */
    fun stop() {
        val m = nsd ?: return
        listeners.forEach { runCatching { m.stopServiceDiscovery(it) } }
        listeners.clear()
        // (each service found was being watched until the app closed: audit 2026-11-17)
        if (Build.VERSION.SDK_INT >= 34) {
            val cbs = synchronized(lock) { infoCallbacks.toList().also { infoCallbacks.clear() } }
            cbs.forEach { runCatching { m.unregisterServiceInfoCallback(it as NsdManager.ServiceInfoCallback) } }
        }
        nsd = null
    }

    /** Pair with the watch whose Pair new device screen shows `code` (its pairing service: host:port). */
    fun pair(c: Context, id: String, host: String, port: Int, code: String) {
        val a = c.applicationContext
        set("pairing")
        work.execute {
            try {
                ensureKey(a)
                runBlocking { Kadb.pair(host, port, code.trim()) }
                prefs(a).edit().putStringSet("paired", (prefs(a).getStringSet("paired", emptySet()) ?: emptySet()) + id).apply()
                Log.i(TAG, "paired with $id")
                set("paired")
            } catch (e: Throwable) {
                Log.w(TAG, "pairing failed", e)
                set("error", e = "Couldn't pair: " + (e.message ?: "the code may be wrong, or the watch's pairing screen closed") +
                    ". Open Pair new device on the watch again and type the new code.")
            }
        }
    }

    /** Fetch the watch app from the server and install it on the watch at host:port (its connect service). */
    fun install(c: Context, host: String, port: Int) {
        val a = c.applicationContext
        set("downloading"); progress = 0
        work.execute {
            try {
                ensureKey(a)
                val r = Server.getObject("/api/app/watch")
                val v = r.optLong("versionCode", 0)
                if (v <= 0) throw java.io.IOException("There's no watch app on the StormAmp server yet")
                val dir = File(a.cacheDir, "watch").apply { mkdirs() }
                dir.listFiles()?.forEach { if (it.name != "StormAmpWatch-$v.apk") it.delete() }
                val apk = File(dir, "StormAmpWatch-$v.apk")
                if (!apk.isFile || !matches(apk, r)) {
                    val part = File(dir, "StormAmpWatch-$v.part")
                    Server.download("/api/app/watch.apk?v=$v", part)
                    if (!matches(part, r)) { part.delete(); throw java.io.IOException("The download didn't match the server's copy: try again") }
                    part.renameTo(apk)
                }
                progress = 100
                // (audit 2026-11-20: the size and SHA-256 come from the same server as the app; the key it's signed with
                // doesn't - the phone app's own, which signs the watch app too. Another key: not put on the watch)
                if (!sameSigner(a, apk)) { apk.delete(); throw java.io.IOException(NOT_OURS) }
                set("connecting")
                Kadb.create(host, port).use { k ->
                    val kind = k.shell("getprop ro.build.characteristics").output.trim()
                    val model = k.shell("getprop ro.product.model").output.trim()
                    watchName = model
                    if (!kind.split(',').contains("watch"))
                        throw java.io.IOException("$model isn't a watch (it says \"$kind\"): nothing was installed")
                    set("installing", r.optString("versionName"))
                    k.install(apk, "-r")
                    installedName = Regex("versionName=(\\S+)").find(k.shell("dumpsys package io.github.stormamp").output)?.groupValues?.get(1) ?: ""
                }
                Log.i(TAG, "installed ${r.optString("versionName")} on $watchName")
                set("done", r.optString("versionName"))
            } catch (e: Throwable) {
                Log.w(TAG, "install failed", e)
                val m = e.message ?: e.javaClass.simpleName
                set("error", e = when {
                    e is SignInNeeded -> "Sign in to StormAmp first"
                    m.contains("VERSION_DOWNGRADE") -> "The watch has a newer StormAmp than the server's: nothing was changed"
                    m.contains("UPDATE_INCOMPATIBLE") || m.contains("SIGNATURES") -> "The watch's StormAmp was signed with a different key. Uninstall it on the watch first, then try again."
                    else -> m
                })
            }
        }
    }

    private const val NOT_OURS = "The server's watch app isn't signed with the same key as this phone's StormAmp, so it wasn't " +
        "put on the watch. Update the server's watch app, or the phone app, so they come from the same place."

    /** Is the APK at `f` signed with the same key(s) as this app? Not readable: no. */
    private fun sameSigner(c: Context, f: File): Boolean = try {
        val pm = c.packageManager
        @Suppress("DEPRECATION")
        val flags = if (Build.VERSION.SDK_INT >= 28) PackageManager.GET_SIGNING_CERTIFICATES else PackageManager.GET_SIGNATURES
        @Suppress("DEPRECATION")
        var theirs = certs(pm.getPackageArchiveInfo(f.absolutePath, flags))
        // (some Androids give an APK file's signers only the old way)
        @Suppress("DEPRECATION")
        if (theirs.isEmpty() && Build.VERSION.SDK_INT >= 28) theirs = certs(pm.getPackageArchiveInfo(f.absolutePath, PackageManager.GET_SIGNATURES))
        @Suppress("DEPRECATION")
        val ours = certs(pm.getPackageInfo(c.packageName, flags))
        val ok = theirs.isNotEmpty() && theirs == ours
        if (!ok) Log.w(TAG, "watch app signed by ${theirs.joinToString { it.take(16) }}, this app by ${ours.joinToString { it.take(16) }}")
        ok
    } catch (e: Exception) { Log.w(TAG, "couldn't read the watch app's signature", e); false }

    /** SHA-256s of the certificates a package is signed with now (not ones it was signed with before). */
    @Suppress("DEPRECATION")
    private fun certs(pi: PackageInfo?): Set<String> {
        val sigs: Array<Signature>? = if (Build.VERSION.SDK_INT >= 28 && pi?.signingInfo != null) pi.signingInfo?.apkContentsSigners
                                      else pi?.signatures
        return sigs.orEmpty().map { s -> MessageDigest.getInstance("SHA-256").digest(s.toByteArray()).joinToString("") { "%02x".format(it) } }.toSet()
    }

    private fun matches(f: File, r: JSONObject): Boolean {
        if (f.length() != r.optLong("size")) return false
        val md = MessageDigest.getInstance("SHA-256")
        f.inputStream().use { s -> val b = ByteArray(65536); while (true) { val n = s.read(b); if (n < 0) break; md.update(b, 0, n) } }
        return md.digest().joinToString("") { "%02x".format(it) }.equals(r.optString("sha256"), ignoreCase = true)
    }
}
