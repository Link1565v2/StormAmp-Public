package io.github.stormamp

import android.util.Base64
import android.webkit.CookieManager
import android.webkit.WebResourceRequest
import android.webkit.WebResourceResponse
import java.io.ByteArrayInputStream
import java.io.FilterInputStream
import java.io.IOException
import java.io.InputStream
import java.net.ConnectException
import java.net.HttpURLConnection
import java.net.NoRouteToHostException
import java.net.URL
import java.util.UUID
import java.util.concurrent.ConcurrentHashMap

/**
 * The screens' requests sent to the home address while it answers (2026-11-15: the music already
 * went there, Server.direct; now everything of the page's does). The page stays open at the web
 * address, so its sign-in, downloads and settings (kept by the WebView for that address) are the
 * same at home and away; this answers its requests from the home address in its place, and the
 * screens work at home even with the web address down.
 *
 * Android doesn't show an app what a page sends with a request (a POST's body), so the page hands
 * it over first (static/boot.js: PlaylistsApp.stashBody) and names it in an X-PPE-Body header; a
 * request with a body and no such header is left to go to the web address as the page sent it.
 * A few paths always go to the web address ([Server.byHome]).
 */
object HomeRoute {
    /** Bodies the page has handed over, by id, until their request comes (or a minute passes). */
    private val bodies = ConcurrentHashMap<String, Pair<Long, ByteArray>>()

    fun stash(b64: String): String {
        val now = System.currentTimeMillis()
        bodies.entries.removeIf { now - it.value.first > 60_000 }
        val id = UUID.randomUUID().toString()
        bodies[id] = now to Base64.decode(b64, Base64.NO_WRAP)
        return id
    }

    /** (not passed on: the connection's own, the cookie (the WebView's, added here), the body's id; and
     *  "have you changed" questions, as a 304 can't be handed back to the WebView) */
    private val SKIP = setOf("host", "cookie", "connection", "content-length", "transfer-encoding", "accept-encoding",
        "x-ppe-body", "expect", "if-none-match", "if-modified-since", "if-range")

    /** The page's request answered from the home address; null: left to the WebView (the web address). */
    fun answer(req: WebResourceRequest): WebResourceResponse? {
        val url = req.url.toString()
        val base = Server.base
        val b = base.trimEnd('/')
        if (b.isEmpty() || !(url == b || url.startsWith("$b/") || url.startsWith("$b?"))) return null
        val bodyId = req.requestHeaders.entries.firstOrNull { it.key.equals("X-PPE-Body", true) }?.value
        val method = req.method.uppercase()
        val home = Server.routesHome(url)
        // (handed over a body: sent from here wherever it goes, as the page sent it without one)
        if (!home && bodyId == null) return null
        if (method != "GET" && method != "HEAD" && bodyId == null) return null
        val body = when (bodyId) { null -> null; "none" -> ByteArray(0); else -> bodies.remove(bodyId)?.second }
        if (bodyId != null && body == null) return plain(500, "Internal Server Error", "The request's body went missing: try again")
        val target = if (home) Server.home + url.substring(base.length) else url
        return try {
            fetch(target, method, req.requestHeaders, body, base)
        } catch (e: IOException) {
            android.util.Log.i("HomeRoute", "$method ${req.url.path}: ${e.javaClass.simpleName} ${e.message}")
            if (!home) return plain(502, "Bad Gateway", "StormAmp can't be reached")
            Server.failed(target)                           // (the web address from now on, until home answers again)
            // without a body: the WebView asks the web address itself. With one: sent there from here only if
            // it never reached home (refused); otherwise it may have, so it isn't sent twice
            if (body == null) return null
            val refused = e is ConnectException || e is NoRouteToHostException
            if (!refused) return plain(502, "Bad Gateway", "StormAmp can't be reached")
            runCatching { fetch(url, method, req.requestHeaders, body, base) }
                .getOrElse { plain(502, "Bad Gateway", "StormAmp can't be reached") }
        }
    }

    private fun fetch(target: String, method: String, headers: Map<String, String>, body: ByteArray?, base: String): WebResourceResponse {
        val c = URL(target).openConnection() as HttpURLConnection
        c.requestMethod = method
        c.connectTimeout = 5000
        c.readTimeout = 0                                   // (a song, or a sync's progress: as long as it takes)
        c.instanceFollowRedirects = method == "GET"
        for ((k, v) in headers) if (k.lowercase() !in SKIP) c.setRequestProperty(k, v)
        CookieManager.getInstance().getCookie(base)?.let { c.setRequestProperty("Cookie", it) }
        c.setRequestProperty("X-StormAmp-Origin", base)     // (sign-ins come back to the web address: app.py _page_base)
        if (body != null && method != "GET" && method != "HEAD") {
            c.doOutput = true
            c.setFixedLengthStreamingMode(body.size)
            c.outputStream.use { it.write(body) }
        }
        val code = c.responseCode
        val reason = c.responseMessage?.takeIf { it.isNotBlank() } ?: "OK"
        val out = linkedMapOf<String, String>()
        for ((k, v) in c.headerFields) {
            if (k == null || v.isNullOrEmpty()) continue
            if (k.equals("Set-Cookie", true)) {
                val cm = CookieManager.getInstance()
                v.forEach { cm.setCookie(base, it) }      // (a sign-in: kept as the web address's)
                cm.flush()
                continue
            }
            if (k.equals("Transfer-Encoding", true) || k.equals("Content-Encoding", true)) continue
            out[k] = v.joinToString(", ")
        }
        val type = c.contentType ?: "application/octet-stream"
        val mime = type.substringBefore(';').trim()
        val charset = Regex("charset=([^;]+)", RegexOption.IGNORE_CASE).find(type)?.groupValues?.get(1)?.trim('"', ' ')
        val stream = (if (code >= 400) c.errorStream else runCatching { c.inputStream }.getOrNull()) ?: ByteArrayInputStream(ByteArray(0))
        if (code in 300..399) {                             // (the WebView takes no redirect from here: one that came anyway)
            stream.close(); c.disconnect()
            return plain(502, "Bad Gateway", "Unexpected redirect")
        }
        // (2026-11-23) For a Range request the WebView itself skips to the range's start in the stream it's handed,
        // and this one already starts there: skipped twice, a jump past the middle of a video ran off the end of
        // it and the video hung, asking again and again. So that first skip is answered without moving.
        val from = if (code == 206) rangeStart(headers) else 0L
        return WebResourceResponse(mime, charset, code, reason, out, if (from > 0) AlreadyThere(stream, from) else stream)
    }

    /** Where a request's "Range: bytes=N-" starts; 0 for none (or the last N bytes). */
    internal fun rangeStart(headers: Map<String, String>): Long {
        val r = headers.entries.firstOrNull { it.key.equals("Range", true) }?.value ?: return 0
        return Regex("""\s*bytes\s*=\s*(\d+)\s*-.*""", RegexOption.IGNORE_CASE).matchEntire(r)?.groupValues?.get(1)?.toLongOrNull() ?: 0
    }

    /** A stream already at byte `at` of the file: skipping up to there, before anything's read, doesn't move it. */
    internal class AlreadyThere(s: InputStream, at: Long) : FilterInputStream(s) {
        private var left = at
        override fun skip(n: Long): Long {
            if (left <= 0 || n <= 0) return super.skip(n)
            val m = minOf(n, left)
            left -= m
            return m
        }
        override fun read(): Int { left = 0; return super.read() }
        override fun read(b: ByteArray, off: Int, len: Int): Int { left = 0; return super.read(b, off, len) }
    }

    private fun plain(code: Int, reason: String, text: String) =
        WebResourceResponse("text/plain", "utf-8", code, reason, mapOf("Cache-Control" to "no-store"), ByteArrayInputStream(text.toByteArray()))
}
