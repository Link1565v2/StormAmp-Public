package io.github.stormamp

import android.content.Context
import android.webkit.CookieManager
import org.json.JSONArray
import org.json.JSONObject
import java.io.IOException
import java.net.HttpURLConnection
import java.net.URL
import java.net.URLEncoder
import java.util.UUID

/** The app's server is told apart by its own sign-in: 401 means "open the app and sign in". */
class SignInNeeded : IOException("Open StormAmp on your phone and sign in")
/** The server answered, but not with what was asked for (as against not being reached). */
class HttpError(val code: Int, msg: String) : IOException(msg)

/**
 * The StormAmp server (app.py): its address, and calls to its API with the sign-in the web
 * screens made (the WebView's session cookie), so the player and Android Auto act as the
 * same person.
 *
 * Two addresses, as Home Assistant's app has: the web one ([base], e.g. through Cloudflare),
 * and optionally a home one ([home], e.g. http://192.168.1.10:8765). The screens always open at
 * the web one (their sign-in, settings and downloads list belong to that address), but the
 * music, downloads and the app's own calls go straight to the home one whenever it answers
 * (checked when the phone's connection changes, and again 15 s after it didn't): faster
 * at home, and not through the internet. [direct] makes a web address the one to use now.
 */
object Server {
    const val PREFS = "stormamp"
    private const val OLD_PREFS = "playlists"
    /** (only an example: there's no default server) */
    const val EXAMPLE = "https://music.example.com"
    lateinit var app: Context

    fun init(c: Context) {
        if (::app.isInitialized) return
        app = c.applicationContext
        moveSettings(app, OLD_PREFS, PREFS)
        // a new connection (Wi-Fi to mobile data and back): the web address until the home
        // one's known to answer on it
        runCatching {
            app.getSystemService(android.net.ConnectivityManager::class.java)?.registerDefaultNetworkCallback(
                object : android.net.ConnectivityManager.NetworkCallback() {
                    override fun onAvailable(network: android.net.Network) { atHome = false; checkHome() }
                    override fun onLost(network: android.net.Network) { atHome = false }
                })
        }
        checkHome()
    }

    /** The settings kept under the old name (until 26 Dec 2026: the server's address, this phone's id and name), into
     *  the new one, once. The old file goes only when the new one is safely written, so if that fails it's tried
     *  again next time; settings already in the new file are never written over. */
    internal fun moveSettings(c: Context, from: String, to: String) {
        val old = c.getSharedPreferences(from, Context.MODE_PRIVATE).all
        if (old.isEmpty()) return
        val now = c.getSharedPreferences(to, Context.MODE_PRIVATE)
        val e = now.edit()
        for ((k, v) in old) if (!now.contains(k)) when (v) {
            is String -> e.putString(k, v)
            is Boolean -> e.putBoolean(k, v)
            is Int -> e.putInt(k, v)
            is Long -> e.putLong(k, v)
            is Float -> e.putFloat(k, v)
            is Set<*> -> e.putStringSet(k, v.filterIsInstance<String>().toSet())
        }
        if (e.commit()) c.deleteSharedPreferences(from)
    }

    private val prefs get() = app.getSharedPreferences(PREFS, Context.MODE_PRIVATE)

    /** e.g. https://music.example.com, or "" before it's been chosen */
    var base: String
        get() = prefs.getString("server", "") ?: ""
        set(v) = prefs.edit().putString("server", v.trimEnd('/')).apply()

    /** This phone's own id for Plex's dashboard ("StormAmp on Pixel 8" etc.). */
    val deviceId: String
        get() = prefs.getString("device", null) ?: UUID.randomUUID().toString().also { prefs.edit().putString("device", it).apply() }

    /** e.g. http://192.168.1.10:8765, or "" for none */
    var home: String
        get() = prefs.getString("home", "") ?: ""
        set(v) { prefs.edit().putString("home", v.trimEnd('/')).apply(); atHome = false; checkHome() }

    /** The servers used before (and this one), the last used first: SavedServers. */
    val saved: List<SavedServers.Saved> get() = SavedServers.read(prefs.getString("servers", null))
    private fun keep(l: List<SavedServers.Saved>) = prefs.edit().putString("servers", SavedServers.write(l)).apply()
    /** This server from now on, the one before it remembered. */
    fun use(web: String, homeAddr: String) {
        keep(SavedServers.used(SavedServers.used(saved, base, home), web, homeAddr))
        base = web
        home = homeAddr
    }
    fun forget(web: String) = keep(SavedServers.without(saved, web))

    /** The home address answered last time it was checked (on this connection). */
    @Volatile var atHome = false
        private set(v) {
            val was = field
            field = v
            if (was != v) homeListeners.forEach { runCatching { it(v) } }
        }
    /** Told when [atHome] changes (MainActivity: the screens again, from home, after they couldn't open). */
    val homeListeners = java.util.concurrent.CopyOnWriteArrayList<(Boolean) -> Unit>()

    /** Paths that always go to the web address, even at home: sign-ins coming back from Tidal and Spotify
     *  (a redirect, which the app can't hand the screens), share links (for other people), and a YouTube Music
     *  sign-in being handed over (the server only takes that over https). */
    fun byHome(path: String) = !(path.startsWith("/tidal/") || path.startsWith("/spotify/") || path.startsWith("/link/")
        || path.startsWith("/api/ytm/session"))

    /** Whether the screens' request for `url` (at the web address) goes to the home address now (HomeRoute,
     *  2026-11-15). Away from home, asked again whether it's there every 15 s, as [direct] does. */
    fun routesHome(url: String): Boolean {
        val b = base; val h = home
        if (b.isEmpty() || h.isEmpty() || b.equals(h, true) || !url.startsWith(b)) return false
        val rest = url.substring(b.length)
        if (rest.isNotEmpty() && rest[0] != '/' && rest[0] != '?') return false
        if (!atHome) {
            if (System.currentTimeMillis() - checkedAt > 15_000) checkHome()
            return false
        }
        return byHome(rest.substringBefore('?').ifEmpty { "/" })
    }

    /** `then`, once whether the home address answers is known (or after `ms`; at once without one, or off Wi-Fi and
     *  Ethernet, where it can't answer - mobile data shouldn't wait for it). */
    fun whenChecked(ms: Long, then: () -> Unit) {
        if (home.isEmpty() || checkedAt > 0 || !onLocalNetwork()) { then(); if (home.isNotEmpty()) checkHome(); return }
        checkHome()
        Thread {
            val end = System.currentTimeMillis() + ms
            while (checkedAt == 0L && System.currentTimeMillis() < end) Thread.sleep(50)
            then()
        }.start()
    }
    @Volatile private var checkedAt = 0L
    private val checking = java.util.concurrent.atomic.AtomicBoolean(false)

    /** Whether the home address answers, in the background (one check at a time). */
    fun checkHome() {
        val h = home
        if (h.isEmpty()) { atHome = false; return }
        if (!checking.compareAndSet(false, true)) return
        Thread {
            try {
                val up = runCatching { homeIsOurs(h) }.getOrDefault(false)
                atHome = up && home == h
                checkedAt = System.currentTimeMillis()
                android.util.Log.i("StormAmpServer", "home address ${if (atHome) "answers" else "doesn't answer"}: $h")
            } finally { checking.set(false) }
        }.start()
    }

    // ---- the home address proves it's this server (2026-11-20, app.py /api/home/proof, auth.py home_secret)
    // It only had to answer, and then got the page's requests, sign-in cookie and all, over plain http: on someone
    // else's Wi-Fi, anything at that address did. Now the web address (https, signed in) gives the app a secret,
    // the app sends the home address a number it's just made up, and only this server can send it back signed
    // with that secret. A web address that's plain http itself has nothing more to keep: asked as before.

    /** A GET's text (200 only; no redirects followed), or null. */
    private fun text(url: String, cookie: String?, connect: Int, read: Int): String? {
        val c = URL(url).openConnection() as HttpURLConnection
        try {
            c.connectTimeout = connect; c.readTimeout = read
            c.instanceFollowRedirects = false
            if (cookie != null) c.setRequestProperty("Cookie", cookie)
            if (c.responseCode != 200) return null
            return c.inputStream.use { it.readBytes() }.toString(Charsets.UTF_8)
        } finally { c.disconnect() }
    }

    @Volatile private var secretAskedAt = 0L

    /** (the sign-in's name, its secret): the one kept, or (`fresh`, or none kept) asked of the web address now,
     *  at most every half minute. Kept in the app's own settings, so home still works with the web address down. */
    private fun homeSecret(fresh: Boolean): Pair<String, String>? {
        val b = base
        if (!fresh && prefs.getString("homeSecretFor", "") == b) {
            val sid = prefs.getString("homeSid", "") ?: ""; val s = prefs.getString("homeSecret", "") ?: ""
            if (sid.isNotEmpty() && s.isNotEmpty()) return sid to s
        }
        val cookie = CookieManager.getInstance().getCookie(b) ?: return null     // (not signed in yet)
        val now = System.currentTimeMillis()
        if (now - secretAskedAt < 30_000) return null
        secretAskedAt = now
        val o = JSONObject(text("$b/api/home/secret", cookie, 5000, 8000) ?: return null)
        val sid = o.optString("sid"); val s = o.optString("secret")
        if (!Regex("[0-9a-f]{16}").matches(sid) || s.isEmpty()) return null
        prefs.edit().putString("homeSid", sid).putString("homeSecret", s).putString("homeSecretFor", b).apply()
        return sid to s
    }

    /** (name, secret) of another sign-in of this person's: the watch's own, just made (WearLibrary.signIn), asked of
     *  the web address with that sign-in's cookie. The watch can't always ask itself: with a plain http web address
     *  the server gives the secret only straight over Tailscale, which the phone has and the watch on its own Wi-Fi
     *  hasn't, so it could never check the home address and never used it (review 2026-11-27, M14). Null: not given
     *  or not reached; the watch then asks for itself, as before. */
    fun homeSecretOf(cookie: String): Pair<String, String>? {
        return try {
            val o = JSONObject(text("$base/api/home/secret", cookie, 5000, 8000) ?: return null)
            val sid = o.optString("sid"); val s = o.optString("secret")
            if (!Regex("[0-9a-f]{16}").matches(sid) || s.isEmpty()) null else sid to s
        } catch (e: Exception) { null }
    }

    private fun hex(b: ByteArray) = b.joinToString("") { "%02x".format(it) }

    /** Whether `h` answers, and as this server. A wrong answer has the secret asked for once more (the server's
     *  may be new: reinstalled) before it's taken as not ours. With a plain http web address too (audit 2026-11-27,
     *  M14: a bare answer was enough): the server gives the secret over https or straight over Tailscale, and refuses
     *  it any other way, which keeps the app to the web address. */
    private fun homeIsOurs(h: String): Boolean {
        for (fresh in listOf(false, true)) {
            val (sid, secret) = homeSecret(fresh) ?: return false
            val n = hex(ByteArray(16).also { java.security.SecureRandom().nextBytes(it) })
            // (audit 4 Dec, 13: no proof given for the secret kept - it's from a sign-in that has ended (signed
            // out and in again), which the server answers 404 - used to end the check there, so the home address
            // was never used again. Now that's the same as a wrong answer: asked once more with a fresh secret.
            // An address that doesn't answer at all still ends it: that throws, in checkHome's hands.)
            val body = text("$h/api/home/proof?sid=$sid&n=$n", null, 1500, 2500)
            if (body == null) { if (fresh) return false else continue }
            val got = JSONObject(body).optString("proof")
            val mac = javax.crypto.Mac.getInstance("HmacSHA256")
            mac.init(javax.crypto.spec.SecretKeySpec(secret.toByteArray(Charsets.US_ASCII), "HmacSHA256"))
            val want = hex(mac.doFinal(n.toByteArray(Charsets.US_ASCII)))
            if (java.security.MessageDigest.isEqual(want.toByteArray(), got.toByteArray())) return true
            android.util.Log.w("StormAmpServer", "the home address answered, but not as this server: $h")
        }
        return false
    }

    /** On Wi-Fi or Ethernet now (where the home address could answer). */
    private fun onLocalNetwork(): Boolean = runCatching {
        val cm = app.getSystemService(android.net.ConnectivityManager::class.java)
        val nc = cm.getNetworkCapabilities(cm.activeNetwork) ?: return false
        nc.hasTransport(android.net.NetworkCapabilities.TRANSPORT_WIFI) || nc.hasTransport(android.net.NetworkCapabilities.TRANSPORT_ETHERNET)
    }.getOrDefault(true)

    /** A web address (the server's, at [base]) as the one to use now: the same at the home
     *  address while that answers. Anything else as it is. */
    fun direct(url: String): String {
        val b = base
        if (b.isEmpty() || !url.startsWith(b)) return url
        if (!atHome) {
            if (home.isNotEmpty() && System.currentTimeMillis() - checkedAt > 15_000) checkHome()   // (back home, or the PC back on)
            return url
        }
        return home + url.substring(b.length)
    }

    /** A call to `url` (from [direct]) couldn't connect: if it was the home address, the web
     *  one from now on (until it answers again). True: worth trying again at the web one. */
    fun failed(url: String): Boolean {
        val h = home
        if (h.isEmpty() || !url.startsWith(h)) return false
        atHome = false
        checkedAt = System.currentTimeMillis()
        android.util.Log.i("StormAmpServer", "home address didn't answer: using the web one")
        return true
    }

    /** `go` at the address to use now; if that was the home one and it couldn't be reached, once
     *  more at the web one (not after a timeout, which may have reached it: the web one next time). */
    private inline fun <T> either(path: String, go: (String) -> T): T {
        val url = direct(base + path)
        return try { go(url) } catch (e: java.net.ConnectException) { if (failed(url)) go(base + path) else throw e }
        catch (e: java.net.SocketTimeoutException) { failed(url); throw e }   // (it may have got there: not sent twice)
        catch (e: java.net.NoRouteToHostException) { if (failed(url)) go(base + path) else throw e }
    }

    fun cookie(): String? = if (base.isEmpty()) null else CookieManager.getInstance().getCookie(base)

    fun streamUrl(rk: String) = "$base/api/stream/$rk"
    /** A Tidal song, through Tidarr's player (app.py _tidarr_play). */
    fun tidalUrl(id: String) = "$base/api/tidarr/play/$id"

    private fun call(method: String, path: String, body: JSONObject? = null, timeoutMs: Int = 20000): String {
        if (base.isEmpty()) throw SignInNeeded()
        return either(path) { url -> callAt(url, method, body, timeoutMs) }
    }

    private fun callAt(url: String, method: String, body: JSONObject?, timeoutMs: Int): String {
        val c = URL(url).openConnection() as HttpURLConnection
        try {
            c.requestMethod = method
            c.connectTimeout = minOf(15000, timeoutMs)
            c.readTimeout = timeoutMs
            cookie()?.let { c.setRequestProperty("Cookie", it) }
            c.setRequestProperty("Accept", "application/json")
            if (body != null) {
                c.doOutput = true
                c.setRequestProperty("Content-Type", "application/json")
                c.setRequestProperty("X-PPE", "1")  // the server's guard against cross-site writes
                c.outputStream.use { it.write(body.toString().toByteArray()) }
            }
            val code = c.responseCode
            if (code == 401) throw SignInNeeded()
            if (code !in 200..299) {
                val msg = c.errorStream?.bufferedReader()?.use { it.readText() }
                    ?.let { runCatching { JSONObject(it).optString("error") }.getOrNull() }
                throw HttpError(code, msg?.ifEmpty { null } ?: "HTTP $code")
            }
            return c.inputStream.bufferedReader().use { it.readText() }
        } finally {
            c.disconnect()
        }
    }

    fun getText(path: String, timeoutMs: Int = 20000) = call("GET", path, null, timeoutMs)
    fun getObject(path: String) = JSONObject(call("GET", path))
    fun getArray(path: String) = JSONArray(call("GET", path))
    fun post(path: String, body: JSONObject) { call("POST", path, body, 10000) }
    fun postObject(path: String, body: JSONObject, timeoutMs: Int = 20000) = JSONObject(call("POST", path, body, timeoutMs))

    /** `connectMs`/`readMs`: shorter for an album cover, which the car won't wait long for (ArtProvider). */
    fun bytes(path: String, connectMs: Int = 15000, readMs: Int = 20000): ByteArray =
        either(path) { url -> bytesAt(url, connectMs, readMs) }

    private fun bytesAt(url: String, connectMs: Int = 15000, readMs: Int = 20000): ByteArray {
        val c = URL(url).openConnection() as HttpURLConnection
        try {
            c.connectTimeout = connectMs
            c.readTimeout = readMs
            cookie()?.let { c.setRequestProperty("Cookie", it) }
            if (c.responseCode !in 200..299) throw IOException("HTTP ${c.responseCode}")
            return c.inputStream.use { it.readBytes() }
        } finally {
            c.disconnect()
        }
    }

    /** A file from the server, into `to` (the updater's APK). */
    fun download(path: String, to: java.io.File) = either(path) { url -> downloadAt(url, to) }

    private fun downloadAt(url: String, to: java.io.File) {
        val c = URL(url).openConnection() as HttpURLConnection
        try {
            c.connectTimeout = 15000
            c.readTimeout = 30000
            cookie()?.let { c.setRequestProperty("Cookie", it) }
            if (c.responseCode == 401) throw SignInNeeded()
            if (c.responseCode !in 200..299) throw IOException("HTTP ${c.responseCode}")
            c.inputStream.use { i -> to.outputStream().use { i.copyTo(it) } }
        } finally {
            c.disconnect()
        }
    }

    /** A file sent to the server as it's read (Lend, 5 Dec 2026: a lent song, never whole in memory): `length`
     *  bytes from `open()`, which is asked again if the home address couldn't be reached and the web one is
     *  tried. `stop` true part way gives up. */
    fun upload(path: String, mime: String, length: Long, open: () -> java.io.InputStream, stop: () -> Boolean) {
        if (base.isEmpty()) throw SignInNeeded()
        either(path) { url -> uploadAt(url, mime, length, open, stop) }
    }

    private fun uploadAt(url: String, mime: String, length: Long, open: () -> java.io.InputStream, stop: () -> Boolean) {
        val c = URL(url).openConnection() as HttpURLConnection
        try {
            c.requestMethod = "POST"
            c.connectTimeout = 15000
            c.readTimeout = 60000
            c.doOutput = true
            c.setFixedLengthStreamingMode(length)
            cookie()?.let { c.setRequestProperty("Cookie", it) }
            c.setRequestProperty("Content-Type", mime)
            c.setRequestProperty("X-PPE", "1")  // the server's guard against cross-site writes
            open().use { i ->
                c.outputStream.use { o ->
                    val b = ByteArray(65536)
                    var left = length
                    while (left > 0) {
                        if (stop()) throw IOException("stopped")
                        val k = i.read(b, 0, minOf(b.size.toLong(), left).toInt())
                        if (k < 0) throw IOException("the file ended early")
                        o.write(b, 0, k); left -= k
                    }
                }
            }
            val code = c.responseCode
            if (code == 401) throw SignInNeeded()
            if (code !in 200..299) throw HttpError(code, "HTTP $code")
        } finally {
            c.disconnect()
        }
    }

    /** Whether the phone has a working connection at all (no point waiting on the server
     *  in a dead zone). */
    fun online(): Boolean {
        val cm = app.getSystemService(android.net.ConnectivityManager::class.java) ?: return true
        val caps = cm.getNetworkCapabilities(cm.activeNetwork) ?: return false
        return caps.hasCapability(android.net.NetworkCapabilities.NET_CAPABILITY_INTERNET)
    }

    /** On mobile data (or another connection that charges by use), as against Wi-Fi. */
    fun metered(): Boolean {
        val cm = app.getSystemService(android.net.ConnectivityManager::class.java) ?: return false
        return cm.isActiveNetworkMetered
    }

    fun enc(s: String): String = URLEncoder.encode(s, "UTF-8")

    /** An http:// address (not https://) whose host isn't on a home network: the server dialog asks about it
     *  (MainActivity.checkServer). Only the address as typed is looked at - no name is looked up. */
    fun notPrivate(url: String): Boolean {
        if (!url.startsWith("http://", ignoreCase = true)) return false
        val host = android.net.Uri.parse(url).host?.lowercase()?.trim('[', ']')?.trimEnd('.') ?: return false
        return host.isNotEmpty() && !privateHost(host)
    }

    /** A host only reachable at home (or over the phone's own private link): 10/8, 172.16/12, 192.168/16, 127/8,
     *  169.254/16, 100.64/10 (Tailscale and the like), localhost, a bare name like "nas", *.local, *.lan, *.home.arpa,
     *  *.internal, *.ts.net, and IPv6 loopback, link-local (fe80::/10) and private (fc00::/7) ones. */
    fun privateHost(h: String): Boolean {
        if (h == "localhost" || listOf(".localhost", ".local", ".lan", ".home.arpa", ".internal", ".ts.net").any { h.endsWith(it) }) return true
        if (':' in h) {   // IPv6
            val a = h.substringBefore('%')
            return a == "::1" || a.startsWith("fc") || a.startsWith("fd") || Regex("^fe[89ab][0-9a-f]?:").containsMatchIn(a)
        }
        if ('.' !in h) return true   // (a single name: only the home network's own)
        val n = h.split('.').map { it.toIntOrNull() ?: -1 }
        if (n.size != 4 || n.any { it !in 0..255 }) return false   // (a name on the internet)
        val (a, b) = n
        return a == 10 || a == 127 || (a == 172 && b in 16..31) || (a == 192 && b == 168) || (a == 169 && b == 254) ||
            (a == 100 && b in 64..127)
    }
}
