package io.github.stormamp

import android.content.ComponentName
import android.content.Context
import android.graphics.Bitmap
import android.graphics.BitmapFactory
import android.net.Uri
import android.os.Build
import android.os.Handler
import android.os.Looper
import android.os.SystemClock
import android.util.Log
import androidx.media3.common.MediaItem
import androidx.media3.session.LibraryResult
import androidx.media3.session.MediaBrowser
import androidx.media3.session.SessionToken
import com.google.android.gms.wearable.CapabilityClient
import com.google.android.gms.wearable.Wearable
import org.json.JSONArray
import org.json.JSONObject
import java.io.ByteArrayOutputStream
import java.io.File
import java.util.concurrent.Executors

/**
 * More of StormAmp on a watch (2026-11-11; with [WearLink]): the library to browse from the watch
 * and play on the phone, the recent playlists for the watch's Recent tile, a word to the watch when
 * the phone starts playing (so it can show its player), and the watch's own sign-in, for playing
 * on the watch itself.
 *
 * The library is the one Android Auto browses (PlaybackService's): asked for through a
 * MediaBrowser of the phone's own player, so a watch's choice plays exactly as a car's does.
 *
 * Messages (under /stormamp):
 *  watch -> phone  browse {id}; playid {id}; thumb {u}; recent; signin {model}
 *  phone -> watch  list {id, items: [{id, t, s, b(rowsable), p(layable), u(cover)}], error}; thumb/<hash of u> (JPEG);
 *                  recent {items: [{id, t, u}]}; account {base, home, cookie, token} | {error}; started {t, a}
 */
object WearLibrary {
    private const val TAG = "StormAmpWear"
    const val CAPABILITY = "stormamp_watch"                 // (the watch app's: wear/src/main/res/values/wear.xml)
    private val main = Handler(Looper.getMainLooper())
    private val work = Executors.newSingleThreadExecutor()
    private var browser: MediaBrowser? = null
    private var browserAsked = false
    private val waiting = ArrayList<(MediaBrowser?) -> Unit>()
    private val idleTask = Runnable { browser?.release(); browser = null }

    /** A watch's message for this part (true), or not one of these (false). On the main thread. */
    fun heard(c: Context, node: String, path: String, data: ByteArray): Boolean {
        val o = runCatching { if (data.isEmpty()) JSONObject() else JSONObject(String(data)) }.getOrDefault(JSONObject())
        when (path) {
            "/stormamp/browse" -> browse(c, node, o.optString("id", "root"))
            "/stormamp/playid" -> playId(c, o.optString("id"))
            "/stormamp/thumb" -> thumb(node, o.optString("u"))
            "/stormamp/recent" -> recent(node)
            "/stormamp/signin" -> signIn(node, o.optString("model"))
            else -> return false
        }
        return true
    }

    // ---- the library, through a MediaBrowser of the phone's own player (let in: Callers, this app's own)
    private fun withBrowser(c: Context, f: (MediaBrowser?) -> Unit) {
        main.removeCallbacks(idleTask); main.postDelayed(idleTask, 3 * 60_000L)    // (let go after a while unused)
        browser?.let { return f(it) }
        waiting.add(f)
        if (browserAsked) return
        browserAsked = true
        val app = c.applicationContext
        val fut = MediaBrowser.Builder(app, SessionToken(app, ComponentName(app, PlaybackService::class.java))).buildAsync()
        fut.addListener({
            browserAsked = false
            val b = runCatching { fut.get() }.onFailure { Log.w(TAG, "No browser for the watch: $it") }.getOrNull()
            browser = b
            val all = waiting.toList(); waiting.clear()
            all.forEach { it(b) }
        }, { main.post(it) })
    }

    private fun browse(c: Context, node: String, id: String): Unit = withBrowser(c) { b ->
        if (b == null) return@withBrowser reply(node, "/stormamp/list", JSONObject().put("id", id).put("error", "StormAmp on the phone didn't answer"))
        val fut = if (id == "root") b.getLibraryRoot(null) else b.getChildren(id, 0, 300, null)
        fut.addListener({
            val out = JSONObject().put("id", id)
            try {
                val r = fut.get()
                @Suppress("UNCHECKED_CAST")
                val items: List<MediaItem> = when (val v = r.value) {
                    is MediaItem -> {                         // (the root: its folders, asked for next)
                        return@addListener browse(c, node, v.mediaId)
                    }
                    is List<*> -> v as List<MediaItem>
                    else -> emptyList()
                }
                if (r.resultCode != LibraryResult.RESULT_SUCCESS) out.put("error", "Couldn't load that: can't reach StormAmp")
                val a = JSONArray()
                for (m in items) {
                    val md = m.mediaMetadata
                    a.put(JSONObject().put("id", m.mediaId).put("t", md.title?.toString() ?: "")
                        .put("s", (md.subtitle ?: md.artist)?.toString() ?: "")
                        .put("b", md.isBrowsable == true).put("p", md.isPlayable == true)
                        .put("u", md.artworkUri?.toString() ?: ""))
                }
                out.put("items", a)
            } catch (e: Exception) { out.put("error", "Couldn't load that: ${e.message ?: e}") }
            reply(node, "/stormamp/list", out)
        }, { main.post(it) })
    }

    /** Something chosen on the watch (a track, Shuffle, ★): played as a car's choice is. */
    private fun playId(c: Context, id: String) {
        if (id.isEmpty()) return
        noteRecent(id)
        withBrowser(c) { b ->
            b ?: return@withBrowser
            runCatching { b.setMediaItem(MediaItem.Builder().setMediaId(id).build()); b.prepare(); b.play() }
                .onFailure { Log.w(TAG, "Couldn't play the watch's choice: $it") }
        }
    }

    // ---- covers, small, for the watch's lists and tile
    private val thumbs = object : LinkedHashMap<String, ByteArray>(64, 0.75f, true) {
        override fun removeEldestEntry(e: MutableMap.MutableEntry<String, ByteArray>?) = size > 120
    }
    fun thumbId(u: String) = u.hashCode().toUInt().toString(16)

    private fun thumb(node: String, u: String) {
        if (!u.startsWith("content://io.github.stormamp.art/")) return   // (only StormAmp's own covers: ArtProvider's, the ones it gave the watch)
        work.execute {
            val jpeg = synchronized(thumbs) { thumbs[u] } ?: small(Uri.parse(u), 128)?.also { synchronized(thumbs) { thumbs[u] = it } } ?: return@execute
            main.post { post(node, "/stormamp/thumb/${thumbId(u)}", jpeg) }
        }
    }

    fun small(uri: Uri, px: Int): ByteArray? = try {
        val bytes = Server.app.contentResolver.openInputStream(uri)?.use { it.readBytes() }
        bytes?.let {
            val b0 = BitmapFactory.decodeByteArray(it, 0, it.size) ?: return null
            val s = px.toFloat() / maxOf(b0.width, b0.height)
            val b = if (s < 1f) Bitmap.createScaledBitmap(b0, (b0.width * s).toInt().coerceAtLeast(1), (b0.height * s).toInt().coerceAtLeast(1), true) else b0
            ByteArrayOutputStream().also { o -> b.compress(Bitmap.CompressFormat.JPEG, 80, o) }.toByteArray()
        }
    } catch (e: Exception) { null }

    // ---- recent playlists (the Recent tile): what the phone played from lately, newest first
    private val recentFile get() = File(File(Server.app.filesDir, "browse").apply { mkdirs() }, "wear_recent.json")
    private var lastFrom = ""

    /** The player's playlist changed (WearLink's listener: the screens' Hub.from is its name): noted, by its id. */
    fun fromChanged() {
        val from = Hub.from
        if (from.isEmpty() || from == lastFrom || Controlling.id != null) return
        lastFrom = from
        work.execute {
            val lists = runCatching { JSONArray(File(File(Server.app.filesDir, "browse"), "playlists.json").readText()) }.getOrNull() ?: return@execute
            val p = (0 until lists.length()).map { lists.getJSONObject(it) }.firstOrNull { it.optString("title") == from } ?: return@execute
            noteRecent((if (Hub.shuffled) "shuf:" else "plt:") + p.optString("id") + if (Hub.shuffled) "" else ":0")
        }
    }

    private fun noteRecent(id: String) {
        val pid = when {
            id.startsWith("shuf:") -> id.removePrefix("shuf:")
            id.startsWith("fav:") -> return                  // (the favourite has its own place on the tile)
            id.startsWith("plt:") -> id.removePrefix("plt:").substringBeforeLast(":")
            else -> return
        }
        work.execute {
            val old = runCatching { JSONArray(recentFile.readText()) }.getOrDefault(JSONArray())
            val a = JSONArray().put(JSONObject().put("pid", pid).put("id", if (id.startsWith("shuf:")) id else "plt:$pid:0"))
            for (i in 0 until old.length()) { val o = old.optJSONObject(i) ?: continue; if (o.optString("pid") != pid && a.length() < 8) a.put(o) }
            runCatching { recentFile.writeText(a.toString()) }
        }
    }

    /** The favourite first, then the recent playlists: each with its name and poster, from the kept playlists. */
    private fun recent(node: String) = work.execute {
        val lists = runCatching { JSONArray(File(File(Server.app.filesDir, "browse"), "playlists.json").readText()) }.getOrDefault(JSONArray())
        val byId = (0 until lists.length()).map { lists.getJSONObject(it) }.associateBy { it.optString("id") }
        val out = JSONArray()
        PlaybackService.keptFavourite()?.takeIf { it.isNotEmpty() }?.let { f -> byId[f]?.let { p ->
            out.put(JSONObject().put("id", "fav:$f").put("t", "★ " + p.optString("title"))
                .put("u", ArtProvider.playlistUri(f, p.optString("thumb"), 240)?.toString() ?: ""))
        } }
        val rec = runCatching { JSONArray(recentFile.readText()) }.getOrDefault(JSONArray())
        for (i in 0 until rec.length()) {
            if (out.length() >= 4) break
            val o = rec.optJSONObject(i) ?: continue
            val p = byId[o.optString("pid")] ?: continue
            out.put(JSONObject().put("id", o.optString("id")).put("t", p.optString("title"))
                .put("u", ArtProvider.playlistUri(o.optString("pid"), p.optString("thumb"), 240)?.toString() ?: ""))
        }
        // (too few played lately: the first playlists, to fill the tile)
        for (p in byId.values.sortedBy { it.optString("title").lowercase() }) {
            if (out.length() >= 4) break
            val id = p.optString("id")
            if ((0 until out.length()).any { out.getJSONObject(it).optString("id").contains(id) }) continue
            out.put(JSONObject().put("id", "shuf:$id").put("t", p.optString("title"))
                .put("u", ArtProvider.playlistUri(id, p.optString("thumb"), 240)?.toString() ?: ""))
        }
        main.post { post(node, "/stormamp/recent", JSONObject().put("items", out).toString().toByteArray()) }
    }

    // ---- the phone started playing: a word to each watch with the app, so it can show its player
    private var startedAt = 0L
    fun started(title: String, artist: String) {
        val now = SystemClock.elapsedRealtime()
        if (now - startedAt < 20_000) return
        startedAt = now
        Wearable.getCapabilityClient(Server.app).getCapability(CAPABILITY, CapabilityClient.FILTER_REACHABLE)
            .addOnSuccessListener { cap ->
                val data = JSONObject().put("t", title).put("a", artist).toString().toByteArray()
                cap.nodes.forEach { post(it.id, "/stormamp/started", data) }
            }
            .addOnFailureListener { }                         // (no watch, or no Wear OS on this phone)
    }

    // ---- the watch's own sign-in: a session of its own from the server, as this person (/api/watch/session)
    private fun signIn(node: String, model: String) = work.execute {
        val out = try {
            val r = Server.postObject("/api/watch/session", JSONObject().put("model", model))
            val o = JSONObject().put("base", Server.base).put("home", Server.home)
                .put("cookie", r.getString("cookie")).put("token", r.getString("token"))
            // (with a home address: what the watch checks it with, its own sign-in's - Server.homeSecretOf. Over the
            // watch link only, kept in the watch app's own settings, and no use for signing in)
            if (Server.home.isNotEmpty()) Server.homeSecretOf(r.getString("cookie") + "=" + r.getString("token"))
                ?.let { o.put("homeSid", it.first).put("homeSecret", it.second) }
            o
        } catch (e: SignInNeeded) { JSONObject().put("error", "Sign in to StormAmp on the phone first")
        } catch (e: Exception) { JSONObject().put("error", "Couldn't reach StormAmp: ${e.message ?: e}") }
        main.post { post(node, "/stormamp/account", out.toString().toByteArray()) }
    }

    /** A list for the watch, trimmed (with "more") if it's too big for one message, rather than not sent at all. */
    private fun reply(node: String, path: String, o: JSONObject) {
        var data = o.toString().toByteArray()
        val items = o.optJSONArray("items")
        if (data.size > LIMIT && items != null) {
            var n = items.length()
            while (data.size > LIMIT && n > 0) {
                n = n * 3 / 4
                val a = JSONArray(); for (i in 0 until n) a.put(items.get(i))
                data = JSONObject(o.toString()).put("items", a).put("more", items.length() - n).toString().toByteArray()
            }
        }
        post(node, path, data)
    }

    private const val LIMIT = 90_000

    private fun post(node: String, path: String, data: ByteArray) {
        if (data.size > LIMIT) { Log.w(TAG, "Too big for the watch: ${data.size} bytes"); return }
        Wearable.getMessageClient(Server.app).sendMessage(node, path, data)
            .addOnFailureListener { Log.w(TAG, "Couldn't reach the watch: $it") }
    }
}
