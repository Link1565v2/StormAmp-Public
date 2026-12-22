package io.github.stormamp

import android.content.ContentProvider
import android.content.ContentValues
import android.content.Context
import android.net.Uri
import android.os.ParcelFileDescriptor
import java.io.File
import java.io.FileNotFoundException

/**
 * Album art and playlist posters as content:// links, for Android Auto and the media
 * notification: they can't send the app's sign-in, so the app fetches the picture from the
 * server (/api/thumb) and hands over the file. Kept in the cache folder.
 *   content://io.github.stormamp.art/album/<albumKey>/<size>
 *   content://io.github.stormamp.art/tidal/<the cover's address, base64url>
 * (a Tidal song's cover, through the server's /api/tidal/img)
 *   content://io.github.stormamp.art/playlist/<playlistId>/<version>/<size>
 *   content://io.github.stormamp.art/local/<MediaStore id>/<size>
 * (a song on the phone itself: its cover from the phone, LocalMusic.art; nothing asked of the server)
 * (a playlist's version changes when its poster does, so a new one is fetched; Plex also
 * moves it on whenever the playlist is opened, so only the latest copy is kept)
 *
 * Where a cover is kept: a downloaded playlist's are kept beside its songs (filesDir, through
 * [keepFor]), so they're in the car with no connection; the rest are in the cache folder, which
 * Android may clear. [warm] fetches one before it's wanted, which is what Hub.fetchAhead does
 * for the songs coming up, so a song change never waits on the server. An answer that isn't a
 * picture is never kept as one, and a fetch here gives up quickly: the car won't wait either
 * (ArtLoader, which hands the car a plain square rather than the song before's cover).
 */
class ArtProvider : ContentProvider() {
    // (also the first thing of the app's to run, whatever started it: push is started here (Notify.init), so a
    // nudge that wakes the app finds it ready)
    override fun onCreate(): Boolean { context?.let { Server.init(it); Notify.init(it) }; return true }

    override fun openFile(uri: Uri, mode: String): ParcelFileDescriptor {
        // (the notification, lock screen, Android Auto and StormAmp: not any app (Callers))
        val who = try { callingPackage } catch (e: SecurityException) { null }
        if (!Callers.allowed(context!!, who, android.os.Binder.getCallingUid()))
            throw SecurityException("StormAmp's covers are only for the phone's own media controls")
        val seg = uri.pathSegments
        // a song on the phone (LocalMusic): its own cover, from the phone; never the server
        if (seg.getOrNull(0) == "local") {
            val id = seg.getOrNull(1)?.takeIf { it.isNotEmpty() && it.all(Char::isDigit) }?.toLongOrNull()
                ?: throw FileNotFoundException("bad art link")
            val size = seg.getOrNull(2)?.takeIf { it in SIZES }?.toInt() ?: 480
            val f = LocalMusic.art(context!!, id, size) ?: throw FileNotFoundException("no cover")
            return ParcelFileDescriptor.open(f, ParcelFileDescriptor.MODE_READ_ONLY)
        }
        val p = plan(seg) ?: throw FileNotFoundException("bad art link")
        val f = here(context!!, p.name) ?: fetch(context!!, p)
        return ParcelFileDescriptor.open(f, ParcelFileDescriptor.MODE_READ_ONLY)
    }

    // Plex sends uploaded posters as they were (often PNG) while calling them JPEG; so the
    // type comes from the picture itself
    override fun getType(uri: Uri): String = try {
        openFile(uri, "r").use { fd ->
            val head = ByteArray(4)
            ParcelFileDescriptor.AutoCloseInputStream(fd).use { it.read(head) }
            if (head[0] == 0x89.toByte() && head[1] == 'P'.code.toByte()) "image/png" else "image/jpeg"
        }
    } catch (e: Exception) { "image/jpeg" }
    override fun query(uri: Uri, p: Array<out String>?, s: String?, a: Array<out String>?, o: String?) = null
    override fun insert(uri: Uri, values: ContentValues?) = null
    override fun delete(uri: Uri, s: String?, a: Array<out String>?) = 0
    override fun update(uri: Uri, v: ContentValues?, s: String?, a: Array<out String>?) = 0

    companion object {
        private const val BASE = "content://io.github.stormamp.art"
        private val SIZES = setOf("120", "240", "480")
        /** Covers are fetched one at a time; two sizes are kept for a downloaded playlist. */
        private val KEPT_SIZES = listOf(240, 480)
        /** The car and the notification don't wait long for a picture (ArtLoader.BUDGET_MS), so
         *  nor does a fetch: a blocked one would hold a binder thread for half a minute. */
        private const val CONNECT_MS = 6000
        private const val READ_MS = 6000
        private val warming = java.util.Collections.newSetFromMap(java.util.concurrent.ConcurrentHashMap<String, Boolean>())

        // Where a cover lives. The ones belonging to downloaded playlists are kept beside the
        // songs (filesDir), so a kept playlist has its covers in the car with no connection at
        // all; everything else is in the cache, which Android may clear when it needs room.
        private fun keptDir(c: Context) = File(c.filesDir, "art").apply { mkdirs() }
        private fun cacheDir(c: Context) = File(c.cacheDir, "art").apply { mkdirs() }

        /** What a cover link means: the file's name, where to fetch it, and the copies it replaces. */
        private class Plan(val name: String, val path: String, val older: Regex? = null)

        private fun plan(seg: List<String>): Plan? {
            val digits = { i: Int -> seg.getOrNull(i)?.takeIf { it.isNotEmpty() && it.all(Char::isDigit) } }
            return when (seg.getOrNull(0)) {
                "album" -> {
                    val key = digits(1) ?: return null
                    val size = seg.getOrNull(2)?.takeIf { it in SIZES } ?: "480"
                    Plan("${key}_$size.jpg", "/api/thumb?a=$key&s=$size")
                }
                "playlist" -> {
                    val id = digits(1) ?: return null
                    val version = digits(2) ?: "0"
                    val size = seg.getOrNull(3)?.takeIf { it in SIZES } ?: "240"
                    // Plex moves a playlist's version on whenever it's opened, so drop the old copies
                    Plan("pl_${id}_${version}_$size.jpg", "/api/thumb?p=$id&v=$version&s=$size",
                        Regex("pl_${id}_\\d+_$size\\.jpg"))
                }
                "tidal" -> {
                    val url = runCatching { String(android.util.Base64.decode(seg.getOrNull(1), android.util.Base64.URL_SAFE)) }.getOrNull()
                        ?.takeIf { it.startsWith("https://") } ?: return null
                    Plan("td_${Integer.toHexString(url.hashCode())}.jpg", "/api/tidal/img?u=${Server.enc(url)}")
                }
                else -> null
            }
        }

        /** The cover already on the phone, kept copy first, or null. */
        private fun here(c: Context, name: String): File? =
            listOf(File(keptDir(c), name), File(cacheDir(c), name)).firstOrNull { it.isFile && it.length() > 0 }

        /** Is this really a picture? An error page or an empty answer must never be kept as one:
         *  it would be a cover that can't be shown for as long as the file is there. */
        private fun aPicture(b: ByteArray): Boolean = b.size > 100 && (
            (b[0] == 0xFF.toByte() && b[1] == 0xD8.toByte()) ||                       // JPEG
            (b[0] == 0x89.toByte() && b[1] == 'P'.code.toByte()) ||                   // PNG
            String(b, 0, 4) == "RIFF" || String(b, 0, 3) == "GIF")                    // WebP, GIF

        private fun fetch(c: Context, p: Plan, into: File = cacheDir(c)): File {
            val began = System.currentTimeMillis()
            val bytes = try { Server.bytes(p.path, CONNECT_MS, READ_MS) } catch (e: Exception) {
                PlayLog.add("cover ${p.name}: not fetched after ${System.currentTimeMillis() - began} ms" +
                    " (${e.message ?: e.javaClass.simpleName})")
                throw FileNotFoundException(e.message)
            }
            if (!aPicture(bytes)) {
                PlayLog.add("cover ${p.name}: what came back wasn't a picture (${bytes.size} bytes), so not kept")
                throw FileNotFoundException("not a picture")
            }
            val f = File(into, p.name)
            File(into, p.name + ".tmp").apply { writeBytes(bytes) }.renameTo(f)
            p.older?.let { re -> into.listFiles { _, n -> n != p.name && re.matches(n) }?.forEach { it.delete() } }
            PlayLog.add("cover ${p.name}: fetched, ${bytes.size} bytes in ${System.currentTimeMillis() - began} ms")
            return f
        }

        /**
         * Fetches a cover before it's wanted, so the car has it the moment the song starts
         * (Hub.fetchAhead does this for the songs coming up). Does nothing if it's already on
         * the phone, already on its way, or there's no connection. Never on the main thread.
         */
        fun warm(c: Context, uri: Uri?, lasting: Boolean = false) {
            val seg = uri?.pathSegments ?: return
            if (seg.firstOrNull() == "local") return            // (the phone's own: made on the phone)
            val p = plan(seg) ?: return
            val into = if (lasting) keptDir(c) else cacheDir(c)
            if (File(into, p.name).let { it.isFile && it.length() > 0 }) return
            if (!lasting && here(c, p.name) != null) return
            if (!warming.add(p.name)) return
            Hub.io.execute {
                try { if (Server.online()) runCatching { fetch(c, p, into) } } finally { warming.remove(p.name) }
            }
        }

        /**
         * The covers of the downloaded playlists, kept beside the songs so they're there in the
         * car with no connection, and only those: a playlist no longer downloaded loses its own.
         * [Downloads.setLists] calls this when the screens hand the lists over.
         */
        fun keepFor(c: Context, lists: List<org.json.JSONObject>) {
            val keys = LinkedHashSet<String>()
            for (l in lists) {
                val a = l.optJSONArray("tracks") ?: continue
                for (i in 0 until a.length()) a.optJSONObject(i)?.optString("albumKey")?.takeIf { it.isNotEmpty() && it.all(Char::isDigit) }?.let(keys::add)
            }
            val wanted = keys.flatMap { k -> KEPT_SIZES.map { "${k}_$it.jpg" } }.toSet()
            val dir = keptDir(c)
            dir.listFiles { _, n -> n.endsWith(".jpg") || n.endsWith(".tmp") }?.forEach { if (it.name !in wanted) it.delete() }
            if (keys.isEmpty() || !Server.online()) return
            Hub.io.execute {
                for (k in keys) for (s in KEPT_SIZES) {
                    val p = plan(listOf("album", k, s.toString())) ?: continue
                    if (File(dir, p.name).let { it.isFile && it.length() > 0 }) continue
                    if (!Server.online()) return@execute
                    runCatching { fetch(c, p, dir) }
                }
            }
        }

        /**
         * A cover link's picture itself, no bigger than `max` across, for StormAmp's own use (the home-screen
         * widget draws it in: audit 4 Dec, 38). Read here, inside the app, so who may open a cover link
         * (openFile, Callers) is as it was. The copy on the phone, else fetched; null when it can't be had.
         * Never on the main thread.
         */
        fun bitmap(c: Context, uri: Uri, max: Int): android.graphics.Bitmap? {
            val seg = uri.pathSegments
            val f = if (seg.getOrNull(0) == "local") {
                val id = seg.getOrNull(1)?.takeIf { it.isNotEmpty() && it.all(Char::isDigit) }?.toLongOrNull() ?: return null
                val size = seg.getOrNull(2)?.takeIf { it in SIZES }?.toInt() ?: 480
                LocalMusic.art(c, id, size) ?: return null
            } else {
                val p = plan(seg) ?: return null
                here(c, p.name) ?: (if (Server.online()) runCatching { fetch(c, p) }.getOrNull() else null) ?: return null
            }
            val o = android.graphics.BitmapFactory.Options().apply { inJustDecodeBounds = true }
            android.graphics.BitmapFactory.decodeFile(f.path, o)
            if (o.outWidth <= 0 || o.outHeight <= 0) return null
            var s = 1
            while (maxOf(o.outWidth, o.outHeight) / (s * 2) >= max) s *= 2
            val b = android.graphics.BitmapFactory.decodeFile(f.path, android.graphics.BitmapFactory.Options().apply { inSampleSize = s }) ?: return null
            val k = max.toFloat() / maxOf(b.width, b.height)
            return if (k >= 1f) b else android.graphics.Bitmap.createScaledBitmap(b,
                (b.width * k).toInt().coerceAtLeast(1), (b.height * k).toInt().coerceAtLeast(1), true)
        }

        fun uri(albumKey: String, size: Int): Uri = Uri.parse("$BASE/album/$albumKey/$size")
        /** A song on the phone's cover (its MediaStore id): content://io.github.stormamp.art/local/<id>/<size> */
        fun localUri(id: String, size: Int): Uri = Uri.parse("$BASE/local/$id/$size")

        fun tidalUri(image: String): Uri = Uri.parse("$BASE/tidal/" +
            android.util.Base64.encodeToString(image.toByteArray(), android.util.Base64.URL_SAFE or android.util.Base64.NO_WRAP or android.util.Base64.NO_PADDING))

        /** A playlist's poster, from its Plex thumb path (".../<version>" at the end); null
         *  if it has none. */
        fun playlistUri(id: String, thumb: String?, size: Int): Uri? {
            val version = thumb?.substringAfterLast('/')?.takeIf { it.isNotEmpty() && it.all(Char::isDigit) } ?: return null
            return Uri.parse("$BASE/playlist/$id/$version/$size")
        }
    }
}
