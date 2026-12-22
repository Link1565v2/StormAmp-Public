package io.github.stormamp

import android.Manifest
import android.content.ContentUris
import android.content.Context
import android.content.pm.PackageManager
import android.graphics.Bitmap
import android.graphics.BitmapFactory
import android.media.MediaMetadataRetriever
import android.net.Uri
import android.os.Build
import android.provider.DocumentsContract
import android.provider.MediaStore
import android.util.Log
import org.json.JSONArray
import org.json.JSONObject
import java.io.ByteArrayOutputStream
import java.io.File
import java.nio.ByteBuffer
import java.nio.charset.CharacterCodingException
import java.nio.charset.Charset
import java.nio.charset.CodingErrorAction
import java.util.concurrent.ConcurrentHashMap
import java.util.concurrent.Executors

/**
 * Music on the phone itself (2026-11-12): its songs as Android's MediaStore has them, and the
 * .m3u/.m3u8 playlists on it (MediaStore's, and those in folders the person has chosen).
 *
 * Kept on the phone, always: nothing here (names, paths, tags, what's played) goes to the
 * StormAmp server. The web screens get it through the app's bridge (MainActivity: localCall,
 * answered by ppeLocalDone), the player plays it from content:// links, and Hub/Remote leave it
 * out of everything they tell the server (Plex's Now Playing, the loudness lookups, tracks kept
 * ahead, "Play on…").
 *
 * A phone song is a queue track like the library's, with ratingKey "lcl_<MediaStore id>",
 * "local": true and "uri" (its content:// link). One found only through a chosen folder (a
 * playlist's entry in a folder MediaStore doesn't index) is "lcd_<n>", with its document link.
 *
 * Playlists are read afresh each time they're opened, never copied into StormAmp's own. Each
 * entry is looked for by its path (absolute, or relative to the playlist), then in the chosen
 * folder, then by its last folders and file name (a playlist made on a PC: L:\Music\...), then
 * by its #EXTINF artist and title; one that isn't found is shown as missing.
 */
object LocalMusic {
    private const val TAG = "LocalMusic"
    const val PREFIX = "lcl_"
    const val DOC_PREFIX = "lcd_"

    /** Android 13+: READ_MEDIA_AUDIO; before: READ_EXTERNAL_STORAGE. */
    val PERMISSION: String = if (Build.VERSION.SDK_INT >= 33) Manifest.permission.READ_MEDIA_AUDIO else Manifest.permission.READ_EXTERNAL_STORAGE

    fun granted(c: Context) = c.checkSelfPermission(PERMISSION) == PackageManager.PERMISSION_GRANTED

    private fun prefs(c: Context) = c.getSharedPreferences("localmusic", Context.MODE_PRIVATE)
    /** Settings › Search Music on This Phone (on unless turned off; it only shows anything once allowed). */
    fun searchOn(c: Context) = prefs(c).getBoolean("search", true)
    fun setSearch(c: Context, on: Boolean) { prefs(c).edit().putBoolean("search", on).apply() }
    /** Whether Android's question has been put already (so a "don't ask again" can be told). */
    fun asked(c: Context) = prefs(c).getBoolean("asked", false)
    fun setAsked(c: Context) { prefs(c).edit().putBoolean("asked", true).apply() }

    // ------------------------------------------------------------------ the songs
    class Song(val id: Long, val title: String, val artist: String, val albumArtist: String, val album: String, val albumId: Long,
               val durationMs: Long, val track: Int, val disc: Int, val year: Int, val path: String) {
        /** Who it's listed under in Artists: the album's artist if it says, else the song's. */
        val who: String get() = albumArtist.ifEmpty { artist }
        val uri: Uri get() = ContentUris.withAppendedId(MediaStore.Audio.Media.EXTERNAL_CONTENT_URI, id)
    }

    @Volatile private var songs: List<Song>? = null
    @Volatile private var scannedAt = 0L
    private val scanLock = Any()

    /** The phone's songs (MediaStore's music), looked at again after 30 s, or now if [fresh]. */
    fun songs(c: Context, fresh: Boolean = false): List<Song> {
        if (!granted(c)) { songs = null; return emptyList() }
        synchronized(scanLock) {
            val have = songs
            if (have != null && !fresh && System.currentTimeMillis() - scannedAt < 30_000) return have
            val got = try { scan(c) } catch (e: Exception) { Log.w(TAG, "Couldn't read the phone's music: ${e.javaClass.simpleName}"); have ?: emptyList() }
            songs = got; scannedAt = System.currentTimeMillis(); byId = got.associateBy { it.id }
            return got
        }
    }
    @Volatile private var byId: Map<Long, Song> = emptyMap()
    fun song(c: Context, id: Long): Song? { songs(c); return byId[id] }
    /** (review 5 Dec 2026, M9) A song of this phone's by its own id, for lending it (Lend): from the list as
     *  last read when it's in it (no new look at the phone's music for a song already listed), else as [song]. */
    fun known(c: Context, id: Long): Song? = if (!granted(c)) null else byId[id] ?: song(c, id)

    /** (review 5 Dec 2026, M9) A song found through a chosen folder ("lcd_": its key is only a count, so it
     *  can't be looked up by it): [doc] made again as a link inside one of the folders the person chose for
     *  music, or null when it isn't a file in one of them. */
    fun inChosenFolder(c: Context, doc: Uri): Uri? = runCatching {
        val p = doc.pathSegments
        if (doc.scheme != "content" || doc.authority != "com.android.externalstorage.documents") return null
        if (p.size != 4 || p[0] != "tree" || p[2] != "document") return null
        val tree = folders(c).firstOrNull { it.authority == doc.authority && DocumentsContract.getTreeDocumentId(it) == p[1] } ?: return null
        if (!LendRule.under(p[1], p[3])) return null
        DocumentsContract.buildDocumentUriUsingTree(tree, p[3])
    }.getOrNull()

    private fun unknown(s: String?) = s?.trim()?.takeIf { it.isNotEmpty() && it != "<unknown>" } ?: ""

    private fun scan(c: Context): List<Song> {
        val cols = mutableListOf(MediaStore.Audio.Media._ID, MediaStore.Audio.Media.TITLE, MediaStore.Audio.Media.ARTIST,
            MediaStore.Audio.Media.ALBUM, MediaStore.Audio.Media.ALBUM_ID, MediaStore.Audio.Media.DURATION,
            MediaStore.Audio.Media.TRACK, MediaStore.Audio.Media.YEAR, MediaStore.Audio.Media.DATA, MediaStore.Audio.Media.DISPLAY_NAME)
        if (Build.VERSION.SDK_INT >= 30) cols += "album_artist"   // (public from Android 11; asking for it before could fail)
        if (Build.VERSION.SDK_INT >= 29) { cols += MediaStore.Audio.Media.RELATIVE_PATH; cols += MediaStore.Audio.Media.VOLUME_NAME }
        if (Build.VERSION.SDK_INT >= 30) cols += MediaStore.Audio.Media.DISC_NUMBER
        val out = ArrayList<Song>()
        c.contentResolver.query(MediaStore.Audio.Media.EXTERNAL_CONTENT_URI, cols.toTypedArray(),
            "${MediaStore.Audio.Media.IS_MUSIC} != 0", null, null)?.use { cur ->
            fun s(name: String) = cur.getColumnIndex(name).let { if (it < 0 || cur.isNull(it)) "" else cur.getString(it) ?: "" }
            fun n(name: String) = cur.getColumnIndex(name).let { if (it < 0 || cur.isNull(it)) 0L else runCatching { cur.getLong(it) }.getOrDefault(0L) }
            while (cur.moveToNext()) {
                val name = s(MediaStore.Audio.Media.DISPLAY_NAME)
                var path = s(MediaStore.Audio.Media.DATA)
                if (path.isEmpty() && Build.VERSION.SDK_INT >= 29) {
                    val vol = s(MediaStore.Audio.Media.VOLUME_NAME)
                    val root = if (vol.isEmpty() || vol == MediaStore.VOLUME_EXTERNAL_PRIMARY) "/storage/emulated/0/" else "/storage/${vol.uppercase()}/"
                    path = root + s(MediaStore.Audio.Media.RELATIVE_PATH) + name
                }
                var track = n(MediaStore.Audio.Media.TRACK).toInt()
                var disc = if (Build.VERSION.SDK_INT >= 30) s(MediaStore.Audio.Media.DISC_NUMBER).substringBefore('/').trim().toIntOrNull() ?: 0 else 0
                if (track >= 1000) { if (disc == 0) disc = track / 1000; track %= 1000 }   // (older Androids: disc × 1000 + track)
                out += Song(n(MediaStore.Audio.Media._ID), unknown(s(MediaStore.Audio.Media.TITLE)).ifEmpty { name.substringBeforeLast('.') },
                    unknown(s(MediaStore.Audio.Media.ARTIST)), unknown(s("album_artist")), unknown(s(MediaStore.Audio.Media.ALBUM)),
                    n(MediaStore.Audio.Media.ALBUM_ID), n(MediaStore.Audio.Media.DURATION), track, disc, n(MediaStore.Audio.Media.YEAR).toInt(), path)
            }
        }
        return out
    }

    /** A song as a queue track (see the class's notes). */
    fun json(s: Song): JSONObject = JSONObject().put("ratingKey", PREFIX + s.id).put("local", true).put("uri", s.uri.toString())
        .put("title", s.title).put("artist", s.artist.ifEmpty { "Unknown Artist" }).put("album", s.album)
        .put("lalbum", s.albumId.toString()).put("lartist", key(s.who)).put("lart", s.id.toString())
        .put("duration", s.durationMs).put("track", s.track).put("disc", s.disc).put("year", s.year)

    private fun key(name: String) = name.lowercase().ifEmpty { "~" }
    private fun fold(s: String) = TextFold.fold(s)   // (the Library search's spelling rules: TextFold.kt)
    private val CI = String.CASE_INSENSITIVE_ORDER
    private fun sortName(s: String) = s.removePrefix("The ").removePrefix("the ")
    private fun inAlbum(a: Song, b: Song) = compareValuesBy(a, b, { it.disc }, { it.track }, { it.title.lowercase() })

    private fun albumJson(id: Long, list: List<Song>): JSONObject {
        val first = list.minWith(::inAlbum)
        val artists = list.map { it.who }.distinct()
        return JSONObject().put("key", id.toString()).put("title", first.album.ifEmpty { "Unknown Album" })
            .put("artist", if (artists.size > 1) "Various Artists" else first.who.ifEmpty { "Unknown Artist" })
            .put("lartist", key(first.who)).put("year", list.maxOf { it.year }).put("tracks", list.size)
            .put("duration", list.sumOf { it.durationMs }).put("lart", first.id.toString())
    }

    private fun artistsJson(c: Context): JSONArray {
        val by = songs(c).groupBy { key(it.who) }
        return JSONArray(by.values.sortedWith(compareBy(CI) { sortName(it[0].who) }).map { l ->
            JSONObject().put("key", key(l[0].who)).put("name", l[0].who.ifEmpty { "Unknown Artist" })
                .put("albums", l.map { it.albumId }.distinct().size).put("tracks", l.size).put("lart", l[0].id.toString())
        })
    }

    private fun albumsJson(list: List<Song>) = JSONArray(list.groupBy { it.albumId }.map { (id, l) -> albumJson(id, l) }
        .sortedWith(compareBy(CI) { sortName(it.optString("title")) }))

    private fun artistJson(c: Context, k: String): JSONObject {
        val all = songs(c)
        val own = all.filter { key(it.who) == k }
        val also = all.filter { key(it.who) != k && key(it.artist) == k }      // (on others' albums)
        val name = (own.firstOrNull()?.who ?: also.firstOrNull()?.artist).orEmpty().ifEmpty { "Unknown Artist" }
        return JSONObject().put("key", k).put("name", name).put("albums", albumsJson(own))
            .put("tracks", JSONArray((own + also).sortedWith(compareBy(CI) { it.title }).map(::json)))
    }

    private fun albumPage(c: Context, k: String): JSONObject {
        val id = k.toLongOrNull() ?: -1
        val list = songs(c).filter { it.albumId == id }.sortedWith(::inAlbum)
        if (list.isEmpty()) return JSONObject().put("error", "That album isn't on the phone any more")
        return JSONObject().put("album", albumJson(id, list)).put("tracks", JSONArray(list.map(::json)))
    }

    /** Library search's phone part: artists, albums and songs whose names have every word. */
    fun search(c: Context, q: String, n: Int = 50): JSONObject {
        val words = TextFold.words(q)
        val none = JSONObject().put("artists", JSONArray()).put("albums", JSONArray()).put("tracks", JSONArray())
            .put("totals", JSONArray(listOf(0, 0, 0)))
        if (words.isEmpty() || !granted(c)) return none
        val all = songs(c)
        fun has(vararg text: String) = TextFold.hay(*text).let { t -> words.all { TextFold.wordIn(t, it) } }
        val artists = all.groupBy { key(it.who) }.values.filter { has(it[0].who) }
            .sortedWith(compareBy<List<Song>> { !fold(it[0].who).startsWith(words[0]) }.thenBy(CI) { it[0].who })
        val albums = all.groupBy { it.albumId }.filter { (_, l) -> has(l[0].album, l[0].who) }
            .map { (id, l) -> albumJson(id, l) }
            .sortedWith(compareBy<JSONObject> { !fold(it.optString("title")).startsWith(words[0]) }.thenBy(CI) { it.optString("title") })
        val tracks = all.filter { has(it.title, it.artist, it.album, it.albumArtist) }
            .sortedWith(compareBy<Song> { !fold(it.title).startsWith(words[0]) }.thenBy(CI) { it.title })
        return JSONObject()
            .put("artists", JSONArray(artists.take(10).map { l -> JSONObject().put("key", key(l[0].who)).put("name", l[0].who.ifEmpty { "Unknown Artist" })
                .put("albums", l.map { it.albumId }.distinct().size).put("tracks", l.size).put("lart", l[0].id.toString()) }))
            .put("albums", JSONArray(albums.take(20)))
            .put("tracks", JSONArray(tracks.take(n).map(::json)))
            .put("totals", JSONArray(listOf(artists.size, albums.size, tracks.size)))
    }

    // ------------------------------------------------------------------ chosen folders (for playlists MediaStore doesn't list)
    fun folders(c: Context): List<Uri> = runCatching {
        val a = JSONArray(prefs(c).getString("folders", "[]"))
        (0 until a.length()).map { Uri.parse(a.getString(it)) }
    }.getOrDefault(emptyList())

    fun addFolder(c: Context, tree: Uri) {
        val now = folders(c).map { it.toString() }.toMutableList()
        if (tree.toString() !in now) now += tree.toString()
        prefs(c).edit().putString("folders", JSONArray(now).toString()).apply()
    }

    fun removeFolder(c: Context, tree: String) {
        prefs(c).edit().putString("folders", JSONArray(folders(c).map { it.toString() }.filter { it != tree }).toString()).apply()
        runCatching { c.contentResolver.releasePersistableUriPermission(Uri.parse(tree), android.content.Intent.FLAG_GRANT_READ_URI_PERMISSION) }
    }

    /** "Music" for content://…/tree/primary%3AMusic; the folder's path as the phone shows it. */
    fun folderName(tree: Uri): String = runCatching { DocumentsContract.getTreeDocumentId(tree) }.getOrNull()
        ?.let { id -> id.substringAfter(':', id).ifEmpty { "Phone storage" } } ?: tree.toString()

    /** A storage document id ("primary:Music/x.m3u", "1234-ABCD:…") as a file path, if it's that kind. */
    private fun docPath(docId: String): String? {
        if (':' !in docId) return null
        val (vol, rest) = docId.substringBefore(':') to docId.substringAfter(':')
        return (if (vol == "primary") "/storage/emulated/0/" else if (vol.matches(Regex("[0-9A-Fa-f]{4}-[0-9A-Fa-f]{4}"))) "/storage/$vol/" else return null) + rest
    }

    // ------------------------------------------------------------------ playlists (.m3u, .m3u8)
    private class Pl(val id: String, val title: String, val where: String, val uri: Uri, val path: String?, val tree: Uri?, val docId: String?)
    private val known = ConcurrentHashMap<String, Pl>()

    private fun playlistFiles(c: Context): List<Pl> {
        val out = LinkedHashMap<String, Pl>()   // by path (lower case) where known, so one file isn't listed twice
        if (granted(c)) runCatching {
            val files = MediaStore.Files.getContentUri("external")
            c.contentResolver.query(files, arrayOf(MediaStore.Files.FileColumns._ID, MediaStore.Files.FileColumns.DISPLAY_NAME, MediaStore.Files.FileColumns.DATA),
                "lower(${MediaStore.Files.FileColumns.DISPLAY_NAME}) LIKE '%.m3u' OR lower(${MediaStore.Files.FileColumns.DISPLAY_NAME}) LIKE '%.m3u8'", null, null)?.use { cur ->
                while (cur.moveToNext()) {
                    val id = cur.getLong(0); val name = cur.getString(1) ?: continue
                    val path = cur.getString(2)
                    val p = Pl("m$id", name.substringBeforeLast('.'), path?.substringBeforeLast('/')?.let(::shortWhere) ?: "On the phone",
                        ContentUris.withAppendedId(files, id), path, null, null)
                    out[path?.lowercase() ?: p.id] = p
                }
            }
        }.onFailure { Log.w(TAG, "MediaStore's playlists: ${it.javaClass.simpleName}") }
        for (tree in folders(c)) runCatching {
            val root = DocumentsContract.getTreeDocumentId(tree)
            walk(c, tree, root, 0) { docId, name ->
                val path = docPath(docId)
                val p = Pl("s" + Integer.toHexString((tree.toString() + "\n" + docId).hashCode()) + docId.length, name.substringBeforeLast('.'),
                    path?.substringBeforeLast('/')?.let(::shortWhere) ?: folderName(tree),
                    DocumentsContract.buildDocumentUriUsingTree(tree, docId), path, tree, docId)
                out[path?.lowercase() ?: p.id] = p   // (a chosen folder's copy wins: it can find files MediaStore doesn't index)
            }
        }.onFailure { Log.w(TAG, "A chosen folder couldn't be read: ${it.javaClass.simpleName}") }
        val list = out.values.sortedWith(compareBy(CI) { it.title })
        for (p in list) known[p.id] = p
        return list
    }

    private fun shortWhere(dir: String) = dir.removePrefix("/storage/emulated/0").removePrefix("/").ifEmpty { "Phone storage" }

    /** Each .m3u/.m3u8 under a chosen folder, five folders deep at most, a thousand at most. */
    private fun walk(c: Context, tree: Uri, docId: String, depth: Int, seen: IntArray = IntArray(1), found: (String, String) -> Unit) {
        if (depth > 5 || seen[0] > 1000) return
        val kids = DocumentsContract.buildChildDocumentsUriUsingTree(tree, docId)
        val dirs = ArrayList<String>()
        c.contentResolver.query(kids, arrayOf(DocumentsContract.Document.COLUMN_DOCUMENT_ID, DocumentsContract.Document.COLUMN_DISPLAY_NAME,
            DocumentsContract.Document.COLUMN_MIME_TYPE), null, null, null)?.use { cur ->
            while (cur.moveToNext()) {
                val id = cur.getString(0) ?: continue; val name = cur.getString(1) ?: continue
                if (cur.getString(2) == DocumentsContract.Document.MIME_TYPE_DIR) { if (!name.startsWith(".")) dirs += id }
                else if (name.lowercase().let { it.endsWith(".m3u") || it.endsWith(".m3u8") }) { seen[0]++; found(id, name) }
            }
        }
        for (d in dirs) walk(c, tree, d, depth + 1, seen, found)
    }

    private fun playlistsJson(c: Context) = JSONArray(playlistFiles(c).map {
        JSONObject().put("id", it.id).put("title", it.title).put("where", it.where)
    })

    /** Text from a playlist's bytes: UTF-8 (an .m3u8, or an .m3u that is), else UTF-16 by its mark, else Windows' Latin. */
    private fun decode(b: ByteArray): String {
        if (b.size >= 2 && ((b[0] == 0xFF.toByte() && b[1] == 0xFE.toByte()) || (b[0] == 0xFE.toByte() && b[1] == 0xFF.toByte())))
            return String(b, Charsets.UTF_16)
        val bytes = if (b.size >= 3 && b[0] == 0xEF.toByte() && b[1] == 0xBB.toByte() && b[2] == 0xBF.toByte()) b.copyOfRange(3, b.size) else b
        return try {
            Charsets.UTF_8.newDecoder().onMalformedInput(CodingErrorAction.REPORT).onUnmappableCharacter(CodingErrorAction.REPORT)
                .decode(ByteBuffer.wrap(bytes)).toString()
        } catch (e: CharacterCodingException) { String(bytes, Charset.forName("windows-1252")) }
    }

    /** "a/./b/../c" → "a/c" (a ".." past the start is dropped). */
    private fun tidy(p: String): String {
        val abs = p.startsWith("/")
        val parts = ArrayList<String>()
        for (s in p.split('/')) when (s) { "", "." -> {}; ".." -> if (parts.isNotEmpty()) parts.removeAt(parts.size - 1); else -> parts += s }
        return (if (abs) "/" else "") + parts.joinToString("/")
    }

    private class Index(all: List<Song>) {
        val byPath = HashMap<String, Song>()
        val byName = HashMap<String, MutableList<Song>>()
        val byTags = HashMap<String, MutableList<Song>>()
        init {
            for (s in all) {
                val p = s.path.lowercase()
                byPath[p] = s
                // (the same file by its other name: /sdcard/… and /storage/emulated/0/…)
                if (p.startsWith("/storage/emulated/0/")) byPath["/sdcard/" + p.removePrefix("/storage/emulated/0/")] = s
                byName.getOrPut(p.substringAfterLast('/')) { ArrayList() } += s
                byTags.getOrPut(tags(s.artist, s.title)) { ArrayList() } += s
                if (s.albumArtist.isNotEmpty()) byTags.getOrPut(tags(s.albumArtist, s.title)) { ArrayList() } += s
            }
        }
        companion object { fun tags(artist: String, title: String) = "${artist.trim().lowercase()}\u0000${title.trim().lowercase()}" }
    }

    /** A kept song found again (PhonePlaylists): by its id if it's still the same file, else by its path, else by its artist and title if just one song has them. */
    class Finder internal constructor(private val byId: Map<Long, Song>, all: List<Song>) {
        private val idx = Index(all)
        fun find(id: Long, path: String, artist: String, albumArtist: String, title: String): Song? {
            byId[id]?.takeIf { path.isEmpty() || it.path.equals(path, ignoreCase = true) }?.let { return it }
            if (path.isNotEmpty()) idx.byPath[path.lowercase()]?.let { return it }
            for (who in listOf(artist, albumArtist).filter { it.isNotEmpty() }.distinct()) {
                val l = idx.byTags[Index.tags(who, title)].orEmpty().distinctBy { it.id }
                if (l.size == 1) return l[0]
            }
            return null
        }
    }
    fun finder(c: Context): Finder { val all = songs(c); return Finder(byId, all) }

    /** A song from a chosen folder (its document link) as a queue track, with a new "lcd_" key. */
    fun docTrack(doc: Uri, title: String, artist: String, album: String, durationMs: Long): JSONObject =
        JSONObject().put("ratingKey", DOC_PREFIX + docSeq.incrementAndGet()).put("local", true).put("uri", doc.toString())
            .put("title", title.ifEmpty { Uri.decode(doc.lastPathSegment ?: "").substringAfterLast('/').substringBeforeLast('.') })
            .put("artist", artist).put("album", album).put("duration", durationMs)

    /** A playlist's entries, read now (nothing kept): each the phone's song it names, or missing. */
    private fun playlistJson(c: Context, id: String): JSONObject {
        val pl = known[id] ?: playlistFiles(c).firstOrNull { it.id == id } ?: return JSONObject().put("error", "That playlist isn't on the phone any more")
        val bytes = try {
            c.contentResolver.openInputStream(pl.uri)?.use { s ->
                val o = ByteArrayOutputStream(); val buf = ByteArray(65536); var total = 0
                while (true) { val n = s.read(buf); if (n < 0) break; total += n; if (total > 8_000_000) break; o.write(buf, 0, n) }
                o.toByteArray()
            } ?: throw java.io.IOException("can't be opened")
        } catch (e: Exception) {
            Log.w(TAG, "Couldn't read a playlist: ${e.javaClass.simpleName}")   // (its message can hold the file's name)
            return JSONObject().put("error", "Couldn't read “${pl.title}”: ${e.message ?: "it can't be opened"}")
        }
        val idx = Index(songs(c))
        val baseDir = pl.path?.substringBeforeLast('/')
        val items = JSONArray()
        var hint: Pair<Long, String>? = null   // the #EXTINF before an entry: (seconds, "Artist - Title")
        var found = 0; var missing = 0; var n = 0
        for (raw in decode(bytes).lines()) {
            val line = raw.trim()
            if (line.isEmpty()) continue
            if (line.startsWith("#")) {
                if (line.startsWith("#EXTINF:", ignoreCase = true)) {
                    val rest = line.substring(8)
                    val secs = rest.substringBefore(',').trim().substringBefore(' ').toDoubleOrNull()?.toLong() ?: -1
                    hint = secs to rest.substringAfter(',', "").trim()
                }
                continue
            }
            val (how, t) = resolve(c, line, baseDir, pl, idx, hint)
            val o = JSONObject().put("n", ++n).put("entry", line)
            hint?.second?.takeIf { it.isNotEmpty() }?.let { o.put("label", it) }
            if (t != null) { o.put("track", t).put("how", how); found++ } else missing++
            items.put(o)
            hint = null
        }
        return JSONObject().put("id", pl.id).put("title", pl.title).put("where", pl.where).put("items", items)
            .put("found", found).put("missing", missing)
    }

    /** One entry: (how it was found, its track), or (null, null). */
    private fun resolve(c: Context, entry: String, baseDir: String?, pl: Pl, idx: Index, hint: Pair<Long, String>?): Pair<String?, JSONObject?> {
        var e = entry
        if (e.startsWith("http://", true) || e.startsWith("https://", true)) return null to null   // (a web address: not the phone's)
        if (e.startsWith("content://")) {
            val u = Uri.parse(e)
            if (u.authority == "media") {
                val sid = u.lastPathSegment?.toLongOrNull()
                if (sid != null) song(c, sid)?.let { return "link" to json(it) }
            }
            return null to null
        }
        if (e.startsWith("file:", true)) e = Uri.decode(e.substringAfter(':').trimStart('/').let { "/$it" })
        e = e.replace('\\', '/')
        val drive = Regex("^[A-Za-z]:/").containsMatchIn(e) || e.startsWith("//")      // (a PC's: C:\Music\…, \\server\share\…)
        val absolute = e.startsWith("/") && !e.startsWith("//")
        // 1. the path itself: absolute, or from the playlist's folder
        val full = when { drive -> null; absolute -> tidy(e); baseDir != null -> tidy("$baseDir/$e"); else -> null }
        full?.let { p -> idx.byPath[p.lowercase()]?.let { return "path" to json(it) } }
        // 2. in the chosen folder the playlist is in (a file MediaStore doesn't list)
        if (!drive && !absolute && pl.tree != null && pl.docId != null) inFolder(c, pl, e, hint)?.let { return "folder" to it }
        // 3. by its last folders and file name, the closest one (e.g. a PC's L:\Music\Artist\Album\01.flac)
        val parts = tidy(e.removePrefix("//")).lowercase().split('/').filter { it.isNotEmpty() && !Regex("^[a-z]:$").matches(it) }
        val name = parts.lastOrNull() ?: return null to null
        val cands = idx.byName[name].orEmpty()
        if (cands.isNotEmpty()) {
            fun same(s: Song): Int {
                val sp = s.path.lowercase().split('/')
                var k = 0
                while (k < parts.size && k < sp.size && parts[parts.size - 1 - k] == sp[sp.size - 1 - k]) k++
                return k
            }
            val scored = cands.map { it to same(it) }.sortedByDescending { it.second }
            val best = scored[0]
            if (scored.size == 1 || best.second > scored[1].second) return "near" to json(best.first)
        }
        // 4. by the #EXTINF's "Artist - Title", if just one song has those
        hint?.second?.takeIf { " - " in it }?.let { h ->
            val list = idx.byTags[Index.tags(h.substringBefore(" - "), h.substringAfter(" - "))].orEmpty().distinctBy { it.id }
            if (list.size == 1) return "tags" to json(list[0])
        }
        return null to null
    }

    private val docSeq = java.util.concurrent.atomic.AtomicInteger()

    /** A relative entry looked for inside the playlist's chosen folder (storage documents only: their ids are paths). */
    private fun inFolder(c: Context, pl: Pl, rel: String, hint: Pair<Long, String>?): JSONObject? {
        val docId = pl.docId ?: return null
        val tree = pl.tree ?: return null
        if (':' !in docId) return null
        val vol = docId.substringBefore(':')
        val dir = docId.substringAfter(':').substringBeforeLast('/', "")
        val target = "$vol:" + tidy(if (dir.isEmpty()) rel else "$dir/$rel").removePrefix("/")
        val root = runCatching { DocumentsContract.getTreeDocumentId(tree) }.getOrNull() ?: return null
        if (target != root && !target.startsWith(root.trimEnd('/') + "/") && !(root.endsWith(":") && target.startsWith(root))) return null
        val doc = DocumentsContract.buildDocumentUriUsingTree(tree, target)
        val exists = runCatching {
            c.contentResolver.query(doc, arrayOf(DocumentsContract.Document.COLUMN_DISPLAY_NAME), null, null, null)?.use { it.moveToFirst() } == true
        }.getOrDefault(false)
        if (!exists) return null
        val file = target.substringAfterLast('/').substringBeforeLast('.')
        val h = hint?.second.orEmpty()
        return docTrack(doc, if (" - " in h) h.substringAfter(" - ") else h.ifEmpty { file }, if (" - " in h) h.substringBefore(" - ") else "", "",
            (hint?.first ?: -1).let { if (it > 0) it * 1000 else 0 })
    }

    // ------------------------------------------------------------------ covers
    private val noArt = java.util.Collections.newSetFromMap(ConcurrentHashMap<String, Boolean>())

    /** A song's cover as a JPEG file kept in the cache (Android's thumbnail of it, else the picture in the file), or null. */
    fun art(c: Context, id: Long, size: Int): File? {
        val name = "lm_${id}_$size.jpg"
        val f = File(File(c.cacheDir, "art").apply { mkdirs() }, name)
        if (f.isFile && f.length() > 0) return f
        if (name in noArt || !granted(c)) return null
        val uri = ContentUris.withAppendedId(MediaStore.Audio.Media.EXTERNAL_CONTENT_URI, id)
        var bmp: Bitmap? = if (Build.VERSION.SDK_INT >= 29)
            runCatching { c.contentResolver.loadThumbnail(uri, android.util.Size(size, size), null) }.getOrNull() else null
        if (bmp == null) bmp = runCatching {
            MediaMetadataRetriever().run {
                try { setDataSource(c, uri); embeddedPicture?.let { BitmapFactory.decodeByteArray(it, 0, it.size) } } finally { release() }
            }
        }.getOrNull()
        if (bmp == null) { noArt += name; return null }
        val s = size.toFloat() / maxOf(bmp.width, bmp.height)
        val b = if (s < 1f) Bitmap.createScaledBitmap(bmp, (bmp.width * s).toInt().coerceAtLeast(1), (bmp.height * s).toInt().coerceAtLeast(1), true) else bmp
        runCatching { File(f.path + ".tmp").apply { outputStream().use { b.compress(Bitmap.CompressFormat.JPEG, 85, it) } }.renameTo(f) }
        return f.takeIf { it.isFile }
    }

    private fun artJson(c: Context, arg: JSONObject): JSONObject {
        val size = arg.optInt("size", 120).coerceIn(48, 480)
        val ids = arg.optJSONArray("ids") ?: JSONArray()
        val o = JSONObject()
        for (k in 0 until minOf(ids.length(), 200)) {
            val id = ids.optString(k)
            val f = id.toLongOrNull()?.let { art(c, it, size) }
            o.put(id, f?.let { "data:image/jpeg;base64," + android.util.Base64.encodeToString(it.readBytes(), android.util.Base64.NO_WRAP) } ?: "")
        }
        return o
    }

    // ------------------------------------------------------------------ the web screens' questions
    private val exec = Executors.newSingleThreadExecutor()

    /** What the page asked (MainActivity.localCall), answered on [done] with JSON, off the main thread. */
    fun call(c: Context, fn: String, arg: String, done: (String) -> Unit) = exec.execute {
        val out: Any = try {
            val a = runCatching { JSONObject(arg) }.getOrDefault(JSONObject())
            // (the phone's own playlists: kept by the app, so usable without leave to read music; their phone songs then show as such)
            if (PhonePlaylists.handles(fn)) PhonePlaylists.call(c, fn, a)
            else if (fn != "status" && !granted(c)) JSONObject().put("error", "denied")
            else when (fn) {
                "status" -> JSONObject().put("granted", granted(c)).put("asked", asked(c)).put("search", searchOn(c))
                    .put("folders", JSONArray(folders(c).map { JSONObject().put("uri", it.toString()).put("name", folderName(it)) }))
                    .put("count", if (granted(c)) songs(c).size else 0)
                "rescan" -> JSONObject().put("count", songs(c, fresh = true).size)
                "artists" -> artistsJson(c)
                "artist" -> artistJson(c, a.optString("key"))
                "albums" -> albumsJson(songs(c))
                "album" -> albumPage(c, a.optString("key"))
                "tracks" -> JSONArray(songs(c).sortedWith(compareBy(CI) { it.title }).map(::json))
                "search" -> search(c, a.optString("q"), a.optInt("n", 50))
                "playlists" -> playlistsJson(c)
                "playlist" -> playlistJson(c, a.optString("id"))
                "art" -> artJson(c, a)
                "removeFolder" -> { removeFolder(c, a.optString("uri")); JSONObject().put("ok", true) }
                else -> JSONObject().put("error", "unknown: $fn")
            }
        } catch (e: Exception) {
            Log.w(TAG, "$fn failed: ${e.javaClass.simpleName}")
            JSONObject().put("error", e.message ?: e.toString())
        }
        done(out.toString())
    }

    /** [f] run on the same one thread as the page's questions (so a playlist isn't read while it's being changed), and waited for. */
    fun <T> onThread(f: () -> T): T = exec.submit(java.util.concurrent.Callable { f() }).get(30, java.util.concurrent.TimeUnit.SECONDS)

    // ------------------------------------------------------------------ for Android Auto (PlaybackService)
    fun albums(c: Context): List<Pair<Long, List<Song>>> = songs(c).groupBy { it.albumId }.map { (k, v) -> k to v.sortedWith(::inAlbum) }
        .sortedWith(compareBy(CI) { sortName(it.second[0].album) })
    fun playlistsForCar(c: Context): List<Pair<String, String>> = playlistFiles(c).map { it.id to it.title }
    /** A playlist's songs that are on the phone (the missing left out), as tracks. */
    fun playlistTracks(c: Context, id: String): Pair<String, List<JSONObject>> {
        val o = playlistJson(c, id)
        val a = o.optJSONArray("items") ?: JSONArray()
        return o.optString("title", "Playlist") to (0 until a.length()).mapNotNull { a.getJSONObject(it).optJSONObject("track") }
    }
}
