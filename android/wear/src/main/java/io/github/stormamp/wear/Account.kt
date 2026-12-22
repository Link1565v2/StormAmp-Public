package io.github.stormamp.wear

import android.content.Context
import android.net.ConnectivityManager
import android.net.Network
import android.net.NetworkCapabilities
import android.net.NetworkRequest
import android.os.Build
import android.os.Handler
import android.os.Looper
import org.json.JSONObject
import java.io.File
import java.net.HttpURLConnection
import java.net.URL
import java.util.concurrent.CountDownLatch
import java.util.concurrent.TimeUnit

/** The server said the watch's sign-in is no good (signed out in Signed-In Devices, say). */
class NotSignedIn : Exception("Sign in again with your phone")

/**
 * The watch's own StormAmp sign-in, for playing on the watch itself: a session of its own, which
 * the phone gets from the server for it (WearLibrary.signIn, /api/watch/session) and hands over
 * their link. Signed-In Devices on StormAmp shows it, and can sign it out. Also the server's two
 * addresses, as the phone has them: the home one while it answers, else the web one.
 */
object Account {
    private val main = Handler(Looper.getMainLooper())
    private fun prefs(c: Context) = c.getSharedPreferences("account", Context.MODE_PRIVATE)

    fun signedIn(c: Context) = prefs(c).getString("token", "").orEmpty().isNotEmpty()
    fun base(c: Context) = prefs(c).getString("base", "").orEmpty()
    fun cookie(c: Context) = prefs(c).getString("cookie", "ppe_session") + "=" + prefs(c).getString("token", "")

    private var waiting: ((String?) -> Unit)? = null
    private val timeout = Runnable { waiting?.invoke("Your phone didn't answer. Is StormAmp on it up to date?"); waiting = null }

    /** A sign-in from the phone; `done` gets null, or what went wrong. */
    fun signIn(c: Context, done: (String?) -> Unit) {
        waiting = done
        main.removeCallbacks(timeout); main.postDelayed(timeout, 20_000)
        Link.ask(c, "/stormamp/signin", JSONObject().put("model", Build.MODEL))
    }

    /** The phone's answer (Link). */
    fun received(c: Context, o: JSONObject) {
        main.removeCallbacks(timeout)
        val err = o.optString("error").takeIf { it.isNotEmpty() }
        if (err == null) {
            val base = o.optString("base").trimEnd('/')
            val e = prefs(c).edit().putString("base", base).putString("home", o.optString("home").trimEnd('/'))
                .putString("cookie", o.optString("cookie")).putString("token", o.optString("token"))
            // (what to check the home address with, handed over by the phone for this new sign-in: the watch can't
            // always ask itself, see the phone's Server.homeSecretOf. None handed: the last sign-in's is no use now)
            val kept = handedHomeSecret(o.optString("homeSid"), o.optString("homeSecret"), base)
            if (kept != null) e.putString("homeSid", kept.first).putString("homeSecret", kept.second).putString("homeSecretFor", kept.third)
            else e.remove("homeSid").remove("homeSecret").remove("homeSecretFor")
            e.apply()
            atHome = null       // (asked afresh, with the new sign-in's)
        }
        waiting?.invoke(err); waiting = null
    }

    /** Off the watch now; the server's told too (in the background), so the session doesn't linger in Signed-In Devices. */
    fun signOut(c: Context) {
        val app = c.applicationContext
        val signedIn = signedIn(app); val cookie = cookie(app); val base = base(app); val home = prefs(app).getString("home", "").orEmpty()
        val wasHome = atHome
        prefs(app).edit().clear().apply(); atHome = null
        if (!signedIn) return
        Thread {
            for (a in logoutAddresses(wasHome, home, base)) {
                val ok = runCatching {
                    val k = URL("$a/api/logout").openConnection() as HttpURLConnection
                    try {
                        k.connectTimeout = 5000; k.readTimeout = 8000; k.requestMethod = "POST"; k.doOutput = true
                        k.setRequestProperty("Cookie", cookie); k.setRequestProperty("Content-Type", "application/json")
                        k.outputStream.use { it.write("{}".toByteArray()) }
                        k.responseCode in 200..299
                    } finally { k.disconnect() }
                }.getOrDefault(false)
                if (ok) break
            }
        }.start()
    }

    // ---- the address to use: the home one while it answers (checked at most once a minute), else the web one
    @Volatile private var atHome: Boolean? = null
    @Volatile private var checkedAt = 0L

    /** (off the main thread) */
    fun address(c: Context): String {
        val home = prefs(c).getString("home", "").orEmpty()
        val base = base(c)
        if (home.isEmpty()) return base
        if (homeCheckDue(atHome, checkedAt, System.currentTimeMillis())) {
            atHome = runCatching { homeIsOurs(c, base, home) }.getOrDefault(false)
            checkedAt = System.currentTimeMillis()
        }
        return if (atHome == true) home else base
    }

    // ---- the home address proves it's this server before it's sent the sign-in (2026-11-20; as the phone's
    // Server.kt homeIsOurs, app.py /api/home/proof): a secret from the web address (https, signed in), a number
    // made up here, and the home address has to send that number back signed with the secret
    private fun text(url: String, cookie: String?, connect: Int, read: Int): String? {
        val k = URL(url).openConnection() as HttpURLConnection
        try {
            k.connectTimeout = connect; k.readTimeout = read
            k.instanceFollowRedirects = false
            if (cookie != null) k.setRequestProperty("Cookie", cookie)
            if (k.responseCode != 200) return null
            return k.inputStream.use { it.readBytes() }.toString(Charsets.UTF_8)
        } finally { k.disconnect() }
    }

    @Volatile private var secretAskedAt = 0L

    private fun homeSecret(c: Context, base: String, fresh: Boolean): Pair<String, String>? {
        val p = prefs(c)
        if (!fresh && p.getString("homeSecretFor", "") == base) {
            val sid = p.getString("homeSid", "").orEmpty(); val s = p.getString("homeSecret", "").orEmpty()
            if (sid.isNotEmpty() && s.isNotEmpty()) return sid to s
        }
        if (!signedIn(c)) return null
        val now = System.currentTimeMillis()
        if (now - secretAskedAt < 30_000) return null
        secretAskedAt = now
        val o = JSONObject(text("$base/api/home/secret", cookie(c), 5000, 8000) ?: return null)
        val sid = o.optString("sid"); val s = o.optString("secret")
        if (!goodHomeSecret(sid, s)) return null
        p.edit().putString("homeSid", sid).putString("homeSecret", s).putString("homeSecretFor", base).apply()
        return sid to s
    }

    private fun hex(b: ByteArray) = b.joinToString("") { "%02x".format(it) }

    private fun homeIsOurs(c: Context, base: String, home: String): Boolean {
        // (a plain http web address the same way: audit 2026-11-27, M14; the server gives the secret over https or
        // straight over Tailscale only)
        for (fresh in listOf(false, true)) {
            val (sid, secret) = homeSecret(c, base, fresh) ?: return false
            val n = hex(ByteArray(16).also { java.security.SecureRandom().nextBytes(it) })
            val got = JSONObject(text("$home/api/home/proof?sid=$sid&n=$n", null, 1500, 2500) ?: return false).optString("proof")
            if (proofMatches(secret, n, got)) return true
        }
        return false
    }

    fun url(c: Context, path: String) = address(c) + path

    /** A call to the server (off the main thread): its text. */
    fun get(c: Context, path: String, net: Network? = null): String = open(c, url(c, path), net).let { k ->
        try { k.inputStream.use { it.readBytes() }.toString(Charsets.UTF_8) } finally { k.disconnect() }
    }
    fun bytes(c: Context, path: String, net: Network? = null): ByteArray = open(c, url(c, path), net).let { k ->
        try { k.inputStream.use { it.readBytes() } } finally { k.disconnect() }
    }

    /** A file from the server (off the main thread), through `.part` so a broken one is never kept. */
    fun download(c: Context, path: String, to: File, net: Network?) {
        // (wanted whole, as the phone's Downloads.kt asks: a song the server converts as it sends has no length to
        // check it by, so the server then sends it in chunks and only ends them properly once the conversion really
        // finished. Cut short, the reading below fails instead of ending as if that were all, and the short file is
        // never kept as the song: audit 2026-12-11, 40. A server from before that takes no notice, as it was.)
        val k = open(c, url(c, path), net, read = 60_000, whole = true)
        try {
            val part = File(to.path + ".part")
            try {
                k.inputStream.use { i -> part.outputStream().use { o -> i.copyTo(o, 64 * 1024) } }
            } catch (e: java.io.IOException) { part.delete(); throw e }
            val len = k.contentLengthLong
            if (part.length() == 0L) { part.delete(); throw java.io.IOException("Nothing came") }
            if (len > 0 && part.length() != len) { part.delete(); throw java.io.IOException("Only part of it came") }
            if (!part.renameTo(to)) { part.delete(); throw java.io.IOException("Couldn't keep it") }
        } finally { k.disconnect() }
    }

    private fun open(c: Context, url: String, net: Network?, read: Int = 20_000, whole: Boolean = false): HttpURLConnection {
        val k = ((net?.openConnection(URL(url))) ?: URL(url).openConnection()) as HttpURLConnection
        k.connectTimeout = 10_000; k.readTimeout = read
        k.setRequestProperty("Cookie", cookie(c))
        k.setRequestProperty("User-Agent", "StormAmpWatch (Android ${Build.VERSION.RELEASE}; ${Build.MODEL})")
        if (whole) k.setRequestProperty("X-StormAmp-Whole", "1")
        val code = k.responseCode
        if (code == 401) { k.disconnect(); throw NotSignedIn() }
        if (code !in 200..299) { k.disconnect(); throw java.io.IOException("StormAmp said $code") }
        return k
    }

    /** Wi-Fi for a big download, if the watch can get it within a few seconds (a watch's usual connection is
     *  through the phone's Bluetooth, which is slow); null: the usual one. Give it back with [release]. */
    fun fast(c: Context): Pair<Network?, ConnectivityManager.NetworkCallback?> {
        val cm = c.getSystemService(ConnectivityManager::class.java) ?: return null to null
        val got = CountDownLatch(1)
        var net: Network? = null
        val cb = object : ConnectivityManager.NetworkCallback() {
            override fun onAvailable(n: Network) { net = n; got.countDown() }
        }
        return try {
            cm.requestNetwork(NetworkRequest.Builder().addTransportType(NetworkCapabilities.TRANSPORT_WIFI)
                .addCapability(NetworkCapabilities.NET_CAPABILITY_INTERNET).build(), cb)
            got.await(8, TimeUnit.SECONDS)
            net to cb
        } catch (e: Exception) { runCatching { cm.unregisterNetworkCallback(cb) }; null to null }
    }
    fun release(c: Context, cb: ConnectivityManager.NetworkCallback?) {
        cb ?: return
        runCatching { c.getSystemService(ConnectivityManager::class.java)?.unregisterNetworkCallback(cb) }
    }
}

// ---- Account's rules on their own (no Android in them: AccountRulesTest)

/** Where Sign Out tells the server: the home address first if the watch was using it, then the web one; each once. */
internal fun logoutAddresses(wasHome: Boolean?, home: String, base: String) =
    listOfNotNull(if (wasHome == true && home.isNotEmpty()) home else null, base).distinct()

/** The home address is asked again if it never has been, or not in the last minute. */
internal fun homeCheckDue(atHome: Boolean?, checkedAt: Long, now: Long) = atHome == null || now - checkedAt > 60_000

/** The web address's answer to /api/home/secret is usable: a sign-in name of 16 hex digits, and a secret. */
internal fun goodHomeSecret(sid: String, secret: String) = Regex("[0-9a-f]{16}").matches(sid) && secret.isNotEmpty()

/** The home secret the phone handed over with a sign-in, to keep (name, secret, the web address it's for): only a
 *  whole, well-formed one, with a web address; else null and none is kept. */
internal fun handedHomeSecret(sid: String, secret: String, base: String): Triple<String, String, String>? =
    if (base.isNotEmpty() && goodHomeSecret(sid, secret)) Triple(sid, secret, base) else null

/** What the real server answers for the number `n` (auth.py home_proof): HMAC-SHA256 of it with the secret, in hex. */
internal fun homeProof(secret: String, n: String): String {
    val mac = javax.crypto.Mac.getInstance("HmacSHA256")
    mac.init(javax.crypto.spec.SecretKeySpec(secret.toByteArray(Charsets.US_ASCII), "HmacSHA256"))
    return mac.doFinal(n.toByteArray(Charsets.US_ASCII)).joinToString("") { "%02x".format(it) }
}

/** The home address's proof is the right one (compared in constant time). */
internal fun proofMatches(secret: String, n: String, got: String) =
    java.security.MessageDigest.isEqual(homeProof(secret, n).toByteArray(), got.toByteArray())
