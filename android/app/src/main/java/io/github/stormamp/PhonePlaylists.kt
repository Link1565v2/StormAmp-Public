package io.github.stormamp

import android.content.Context
import android.net.Uri
import android.provider.DocumentsContract
import android.util.Log
import org.json.JSONArray
import org.json.JSONObject
import java.io.File

/**
 * Playlists kept on the phone (2026-11-12): made in the app, holding songs on the phone and songs
 * from the library (Plex) side by side, in the person's order. Kept only here, in the app's own
 * storage (phone-playlists.json): never sent to the StormAmp server, and not copied into Plex.
 *
 * Each entry is kept as enough to find it again:
 *  - a phone song: its MediaStore id, path and tags ("phone"). Looked for by id (same path), then
 *    by path, then by artist and title, as MediaStore's ids change when the phone looks again;
 *  - a song from a chosen folder MediaStore doesn't list: its document link ("doc");
 *  - a library song: the track as the page had it ("plex"), with the Plex server's id, so one from
 *    another server isn't played as whatever has that number there.
 *
 * Ids are "lpl_<n>" (the page's guard stops any request that carries one). Everything runs on
 * LocalMusic's one thread, so changes never cross.
 */
object PhonePlaylists {
    private const val TAG = "PhonePlaylists"
    const val PREFIX = "lpl_"
    private const val MAX_ITEMS = 10_000

    private fun file(c: Context) = File(c.filesDir, "phone-playlists.json")
    private fun bak(c: Context) = File(c.filesDir, "phone-playlists.json.bak")

    @Volatile private var data: JSONObject? = null

    private fun load(c: Context): JSONObject {
        data?.let { return it }
        val d = read(file(c)) ?: read(bak(c)) ?: JSONObject().put("v", 1).put("next", 1).put("lists", JSONArray())
        data = d
        return d
    }
    private fun read(f: File): JSONObject? = if (!f.isFile) null else runCatching {
        JSONObject(f.readText()).takeIf { it.optJSONArray("lists") != null }
    }.onFailure { Log.w(TAG, "Couldn't read ${f.name}: ${it.javaClass.simpleName}") }.getOrNull()

    /** Written whole to a new file, then put in place; the one before kept as .bak. */
    private fun save(c: Context, d: JSONObject) {
        val f = file(c); val tmp = File(f.path + ".tmp")
        tmp.writeText(d.toString())
        if (JSONObject(tmp.readText()).optJSONArray("lists") == null) throw java.io.IOException("the playlists couldn't be saved")
        if (f.isFile) { bak(c).delete(); f.renameTo(bak(c)) }
        if (!tmp.renameTo(f)) { tmp.copyTo(f, overwrite = true); tmp.delete() }
        data = d
    }

    private fun lists(c: Context): JSONArray = load(c).getJSONArray("lists")
    private fun find(c: Context, id: String): JSONObject? {
        val a = lists(c)
        for (i in 0 until a.length()) if (a.getJSONObject(i).optString("id") == id) return a.getJSONObject(i)
        return null
    }
    private fun need(c: Context, id: String) = find(c, id) ?: throw IllegalArgumentException("That playlist isn't on the phone any more")
    private fun cleanName(s: String) = s.trim().replace(Regex("\\s+"), " ").take(120)

    // ------------------------------------------------------------------ what's kept of a song
    private val KEEP_OUT = setOf("local", "uri", "itemId", "playlistItemID", "viewOffset", "uid", "lart", "lalbum", "lartist")

    /** The page's track as an entry to keep, or null if it isn't one that can be (a Tidal song, an audiobook). */
    private fun entry(c: Context, t: JSONObject, srv: String): JSONObject? {
        val rk = t.optString("ratingKey")
        if (rk.startsWith(LocalMusic.PREFIX)) {
            val s = rk.removePrefix(LocalMusic.PREFIX).toLongOrNull()?.let { LocalMusic.song(c, it) } ?: return null
            return JSONObject().put("k", "phone").put("id", s.id).put("path", s.path).put("title", s.title)
                .put("artist", s.artist).put("albumArtist", s.albumArtist).put("album", s.album).put("duration", s.durationMs)
        }
        if (rk.startsWith(LocalMusic.DOC_PREFIX)) {
            val u = t.optString("uri").takeIf { it.startsWith("content://com.android.externalstorage.documents/") } ?: return null
            return JSONObject().put("k", "doc").put("uri", u).put("title", t.optString("title")).put("artist", t.optString("artist"))
                .put("album", t.optString("album")).put("duration", t.optLong("duration"))
        }
        if (!rk.matches(Regex("\\d{1,12}")) || t.optString("tidal").isNotEmpty() || t.has("book")) return null
        val keep = JSONObject()
        for (k in t.keys()) {
            if (k in KEEP_OUT || keep.length() >= 40) continue
            when (val v = t.opt(k)) {
                is String -> if (v.length <= 500) keep.put(k, v)
                is Number, is Boolean -> keep.put(k, v)
            }
        }
        return JSONObject().put("k", "plex").put("srv", srv).put("t", keep)
    }

    /** What makes two entries the same song (a playlist doesn't hold one twice). */
    private fun same(e: JSONObject): String = when (e.optString("k")) {
        "phone" -> "p:" + e.optString("path").lowercase().ifEmpty { e.optLong("id").toString() }
        "doc" -> "d:" + e.optString("uri")
        else -> "x:" + e.optString("srv") + ":" + (e.optJSONObject("t")?.optString("ratingKey") ?: "")
    }

    private fun label(e: JSONObject): String {
        val t = if (e.optString("k") == "plex") e.optJSONObject("t") ?: JSONObject() else e
        return listOf(t.optString("artist"), t.optString("title")).filter { it.isNotEmpty() }.joinToString(" - ").ifEmpty { "A song" }
    }

    /** An entry as a track to play now, or why it can't be: "gone", "noperm" (not allowed to read music), "server". */
    private fun track(c: Context, e: JSONObject, srv: String, idx: LocalMusic.Finder?): Pair<JSONObject?, String> {
        when (e.optString("k")) {
            "phone" -> {
                if (idx == null) return null to "noperm"
                val s = idx.find(e.optLong("id"), e.optString("path"), e.optString("artist"), e.optString("albumArtist"), e.optString("title"))
                return if (s != null) LocalMusic.json(s) to "" else null to "gone"
            }
            "doc" -> {
                val u = Uri.parse(e.optString("uri"))
                val there = runCatching {
                    c.contentResolver.query(u, arrayOf(DocumentsContract.Document.COLUMN_DISPLAY_NAME), null, null, null)?.use { it.moveToFirst() } == true
                }.getOrDefault(false)
                if (!there) return null to "gone"
                return LocalMusic.docTrack(u, e.optString("title"), e.optString("artist"), e.optString("album"), e.optLong("duration")) to ""
            }
            else -> {
                val t = e.optJSONObject("t") ?: return null to "gone"
                if (srv.isNotEmpty() && e.optString("srv").isNotEmpty() && e.optString("srv") != srv) return null to "server"
                return JSONObject(t.toString()) to ""
            }
        }
    }

    // ------------------------------------------------------------------ the page's questions (LocalMusic.call)
    fun handles(fn: String) = fn.startsWith("pl.")

    fun call(c: Context, fn: String, a: JSONObject): Any {
        val srv = a.optString("srv")
        if (srv.isNotEmpty()) remember(c, srv)
        return when (fn) {
            "pl.list" -> JSONArray((0 until lists(c).length()).map { lists(c).getJSONObject(it) }
                .sortedWith(compareBy(String.CASE_INSENSITIVE_ORDER) { it.optString("name") }).map { p ->
                    val items = p.optJSONArray("items") ?: JSONArray()
                    val phone = (0 until items.length()).count { items.getJSONObject(it).optString("k") != "plex" }
                    JSONObject().put("id", p.optString("id")).put("name", p.optString("name")).put("count", items.length())
                        .put("phone", phone).put("updated", p.optLong("updated"))
                })
            "pl.get" -> get(c, a.optString("id"), srv)
            "pl.create" -> {
                val name = cleanName(a.optString("name")).ifEmpty { throw IllegalArgumentException("The playlist needs a name") }
                val d = load(c)
                val id = PREFIX + d.optInt("next", 1)
                val now = System.currentTimeMillis()
                val p = JSONObject().put("id", id).put("name", name).put("created", now).put("updated", now).put("items", JSONArray())
                val r = addTo(c, p, a.optJSONArray("tracks"), srv)
                d.put("next", d.optInt("next", 1) + 1); d.getJSONArray("lists").put(p)
                save(c, d)
                r.put("id", id).put("name", name)
            }
            "pl.add" -> {
                val p = need(c, a.optString("id"))
                val r = addTo(c, p, a.optJSONArray("tracks"), srv)
                if (r.optInt("added") > 0) { p.put("updated", System.currentTimeMillis()); save(c, load(c)) }
                r.put("id", p.optString("id")).put("name", p.optString("name"))
            }
            "pl.rename" -> {
                val p = need(c, a.optString("id"))
                p.put("name", cleanName(a.optString("name")).ifEmpty { throw IllegalArgumentException("The playlist needs a name") })
                p.put("updated", System.currentTimeMillis()); save(c, load(c))
                JSONObject().put("ok", true).put("name", p.optString("name"))
            }
            "pl.delete" -> {
                val id = a.optString("id"); val old = lists(c)
                val keep = JSONArray((0 until old.length()).map { old.getJSONObject(it) }.filter { it.optString("id") != id })
                if (keep.length() == old.length()) throw IllegalArgumentException("That playlist isn't on the phone any more")
                save(c, load(c).put("lists", keep))
                JSONObject().put("ok", true)
            }
            // (by position, and the entry there checked against what the page saw, so a stale page can't take out the wrong one)
            "pl.remove", "pl.move" -> {
                val p = need(c, a.optString("id"))
                val items = p.optJSONArray("items") ?: JSONArray()
                val from = a.optInt("n", -1)
                if (from !in 0 until items.length() || same(items.getJSONObject(from)) != a.optString("was"))
                    throw IllegalStateException("The playlist changed: look again")
                val l = (0 until items.length()).map { items.getJSONObject(it) }.toMutableList()
                val e = l.removeAt(from)
                if (fn == "pl.move") l.add(a.optInt("to", from).coerceIn(0, l.size), e)
                p.put("items", JSONArray(l)).put("updated", System.currentTimeMillis()); save(c, load(c))
                JSONObject().put("ok", true)
            }
            else -> JSONObject().put("error", "unknown: $fn")
        }
    }

    private fun addTo(c: Context, p: JSONObject, tracks: JSONArray?, srv: String): JSONObject {
        val items = p.optJSONArray("items") ?: JSONArray().also { p.put("items", it) }
        val have = (0 until items.length()).map { same(items.getJSONObject(it)) }.toMutableSet()
        var added = 0; var dup = 0; var cant = 0
        for (i in 0 until (tracks?.length() ?: 0)) {
            val e = tracks!!.optJSONObject(i)?.let { entry(c, it, srv) }
            if (e == null) { cant++; continue }
            if (!have.add(same(e))) { dup++; continue }
            if (items.length() >= MAX_ITEMS) { cant++; continue }
            items.put(e); added++
        }
        return JSONObject().put("added", added).put("already", dup).put("cant", cant)
    }

    private fun get(c: Context, id: String, srv: String): JSONObject {
        val p = need(c, id)
        val items = p.optJSONArray("items") ?: JSONArray()
        val idx = if (LocalMusic.granted(c)) LocalMusic.finder(c) else null
        val out = JSONArray(); var found = 0; var missing = 0
        for (i in 0 until items.length()) {
            val e = items.getJSONObject(i)
            val (t, why) = track(c, e, srv, idx)
            val o = JSONObject().put("n", i).put("was", same(e)).put("label", label(e)).put("kind", e.optString("k"))
            if (t != null) { o.put("track", t); found++ } else { o.put("why", why); missing++ }
            out.put(o)
        }
        return JSONObject().put("id", id).put("name", p.optString("name")).put("items", out).put("found", found).put("missing", missing)
            .put("updated", p.optLong("updated"))
    }

    // ------------------------------------------------------------------ for Android Auto (PlaybackService)
    fun forCar(c: Context): List<Pair<String, String>> = runCatching {
        LocalMusic.onThread {
            val a = lists(c)
            (0 until a.length()).map { a.getJSONObject(it) }.sortedWith(compareBy(String.CASE_INSENSITIVE_ORDER) { it.optString("name") })
                .map { it.optString("id") to it.optString("name") }
        }
    }.getOrDefault(emptyList())

    // (which Plex server StormAmp uses now, for the car and the watch, which have no page to say it. It was "" there,
    // and that skipped the check, so after a change of Plex server a library song kept from the old one played as
    // whatever has that number on the new one: audit 2026-12-11, 41. Asked of the server (its status, as the page
    // asks it); out of reach, the last one the page said. Never known: "", as before.)
    private const val PREFS = "phone-playlists"
    @Volatile private var lastSrv: String? = null
    private fun remember(c: Context, srv: String) {
        if (srv == lastSrv) return
        lastSrv = srv
        c.getSharedPreferences(PREFS, Context.MODE_PRIVATE).edit().putString("srv", srv).apply()
    }
    @Volatile private var askedAt = 0L
    private fun currentSrv(c: Context): String {
        // (asked at most once a minute, and not with no connection: browsing in the car asks for each list)
        val now = if (System.currentTimeMillis() - askedAt < 60_000 || !Server.online()) "" else runCatching {
            askedAt = System.currentTimeMillis()
            JSONObject(Server.getText("/api/status", 4000)).optString("machineId")
        }.getOrDefault("")
        if (now.isNotEmpty()) { remember(c, now); return now }
        return lastSrv ?: (c.getSharedPreferences(PREFS, Context.MODE_PRIVATE).getString("srv", "") ?: "").also { lastSrv = it }
    }

    /** A playlist's songs that can be played now (the missing left out), as tracks. */
    fun tracks(c: Context, id: String): Pair<String, List<JSONObject>> = runCatching {
        val srv = currentSrv(c)          // (off LocalMusic's thread: it may ask the server)
        val o = LocalMusic.onThread { get(c, id, srv) }
        val a = o.optJSONArray("items") ?: JSONArray()
        o.optString("name", "Playlist") to (0 until a.length()).mapNotNull { a.getJSONObject(it).optJSONObject("track") }
    }.getOrDefault("Playlist" to emptyList())
}
