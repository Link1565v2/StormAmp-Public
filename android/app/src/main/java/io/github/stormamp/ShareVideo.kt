package io.github.stormamp

import android.app.Activity
import android.content.ContentValues
import android.content.Intent
import android.os.Build
import android.os.Environment
import android.provider.MediaStore
import android.util.Log
import android.widget.Toast
import java.io.File
import java.net.HttpURLConnection
import java.net.URL

/**
 * The year as a video (static/foryou.js fyShareVideo, 2026-12-07): the server makes it (yearvideo.py), and a
 * WebView has no share sheet or downloads of its own, so it's fetched here (as the person signed in, by their
 * cookie; only from StormAmp's own server, by its path) into cache/share, then shared through Android's share
 * sheet or copied to Movies/StormAmp.
 */
object ShareVideo {
    private const val TAG = "StormAmpShare"
    private const val MOST = 200L shl 20        // (a year's video is a few MB: nothing near this)
    private val SAFE = Regex("[^A-Za-z0-9._-]")

    private fun clean(name: String) = SAFE.replace(name, "_").take(60).ifBlank { "stormamp.mp4" }
        .let { if (it.endsWith(".mp4")) it else "$it.mp4" }

    /** The video at `path` (/api/foryou/video/file?...) fetched into cache/share; null if it couldn't be. */
    private fun fetch(act: Activity, path: String, name: String): File? {
        if (!path.startsWith("/api/foryou/video/file?") || Server.base.isEmpty()) return null
        val dir = File(act.cacheDir, "share").apply { mkdirs() }
        dir.listFiles()?.forEach { it.delete() }                         // (only the latest is kept)
        val f = File(dir, clean(name))
        val c = URL(Server.direct(Server.base + path)).openConnection() as HttpURLConnection
        return try {
            c.connectTimeout = 15000; c.readTimeout = 60000
            Server.cookie()?.let { c.setRequestProperty("Cookie", it) }
            if (c.responseCode != 200 || !(c.contentType ?: "").startsWith("video/mp4")) return null
            var n = 0L
            c.inputStream.use { inp -> f.outputStream().use { out ->
                val buf = ByteArray(64 shl 10)
                while (true) {
                    val k = inp.read(buf); if (k < 0) break
                    n += k; if (n > MOST) return null
                    out.write(buf, 0, k)
                }
            } }
            f
        } catch (e: Exception) { Log.w(TAG, "Couldn't fetch the video: ${e.message}"); null } finally { c.disconnect() }
    }

    private fun say(act: Activity, msg: String) = act.runOnUiThread { Toast.makeText(act, msg, Toast.LENGTH_SHORT).show() }

    fun share(act: Activity, path: String, name: String, title: String) = Thread {
        val f = fetch(act, path, name) ?: return@Thread say(act, "Couldn't get the video from the server")
        act.runOnUiThread {
            try {
                val uri = androidx.core.content.FileProvider.getUriForFile(act, "${act.packageName}.update", f)
                val send = Intent(Intent.ACTION_SEND).setType("video/mp4")
                    .putExtra(Intent.EXTRA_STREAM, uri)
                    .addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION)
                send.clipData = android.content.ClipData.newRawUri("", uri)
                act.startActivity(Intent.createChooser(send, title))
            } catch (e: Exception) { Log.w(TAG, "Couldn't share the video: ${e.message}") }
        }
    }.start()

    /** Copied to Movies/StormAmp (Android 10 and later: no permission needed); a toast says how it went. */
    fun save(act: Activity, path: String, name: String) = Thread {
        if (Build.VERSION.SDK_INT < Build.VERSION_CODES.Q) return@Thread say(act, "Use Share… to save it on this phone")
        val f = fetch(act, path, name) ?: return@Thread say(act, "Couldn't get the video from the server")
        val ok = try {
            val v = ContentValues().apply {
                put(MediaStore.Video.Media.DISPLAY_NAME, clean(name))
                put(MediaStore.Video.Media.MIME_TYPE, "video/mp4")
                put(MediaStore.Video.Media.RELATIVE_PATH, Environment.DIRECTORY_MOVIES + "/StormAmp")
            }
            val r = act.contentResolver
            val uri = r.insert(MediaStore.Video.Media.EXTERNAL_CONTENT_URI, v)
            uri != null && (r.openOutputStream(uri)?.use { out -> f.inputStream().use { it.copyTo(out) }; true } ?: false)
        } catch (e: Exception) { Log.w(TAG, "Couldn't save the video: ${e.message}"); false }
        say(act, if (ok) "Saved to Movies/StormAmp" else "Couldn't save it: use Share…")
    }.start()
}
