package io.github.stormamp

import android.content.ContentValues
import android.content.Context
import android.content.Intent
import android.os.Build
import android.os.Environment
import android.provider.MediaStore
import android.util.Base64
import android.util.Log
import java.io.File

/**
 * The year in review as a picture (static/foryou.js fyShareCard, 2026-12-03): the page draws it and hands it
 * over as base64 PNG, because a WebView has no share sheet or downloads of its own. Shared through Android's
 * share sheet (lent from cache/share by the FileProvider), or saved to Pictures/StormAmp.
 */
object SharePicture {
    private const val TAG = "StormAmpShare"
    private val SAFE = Regex("[^A-Za-z0-9._-]")

    private fun bytes(b64: String): ByteArray? = runCatching { Base64.decode(b64, Base64.DEFAULT) }.getOrNull()
        ?.takeIf { it.size in 8..(30 shl 20) && it[1] == 'P'.code.toByte() && it[2] == 'N'.code.toByte() }   // (a PNG, not huge)

    private fun clean(name: String) = SAFE.replace(name, "_").take(60).ifBlank { "stormamp.png" }
        .let { if (it.endsWith(".png")) it else "$it.png" }

    fun share(ctx: Context, b64: String, name: String, title: String) {
        val data = bytes(b64) ?: return
        try {
            val dir = File(ctx.cacheDir, "share").apply { mkdirs() }
            dir.listFiles()?.forEach { it.delete() }                     // (only the latest is kept)
            val f = File(dir, clean(name)).apply { writeBytes(data) }
            val uri = androidx.core.content.FileProvider.getUriForFile(ctx, "${ctx.packageName}.update", f)
            // (the picture alone: no title, text or link with it; `title` only heads the share sheet)
            val send = Intent(Intent.ACTION_SEND).setType("image/png")
                .putExtra(Intent.EXTRA_STREAM, uri)
                .addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION)
            send.clipData = android.content.ClipData.newRawUri("", uri)   // (the preview in the share sheet)
            ctx.startActivity(Intent.createChooser(send, title))
        } catch (e: Exception) { Log.w(TAG, "Couldn't share the picture: ${e.message}") }
    }

    /** Saved to Pictures/StormAmp (Android 10 and later: no permission needed). False: not saved. */
    fun save(ctx: Context, b64: String, name: String): Boolean {
        val data = bytes(b64) ?: return false
        if (Build.VERSION.SDK_INT < Build.VERSION_CODES.Q) return false   // (older: Share… can save it instead)
        return try {
            val v = ContentValues().apply {
                put(MediaStore.Images.Media.DISPLAY_NAME, clean(name))
                put(MediaStore.Images.Media.MIME_TYPE, "image/png")
                put(MediaStore.Images.Media.RELATIVE_PATH, Environment.DIRECTORY_PICTURES + "/StormAmp")
            }
            val r = ctx.contentResolver
            val uri = r.insert(MediaStore.Images.Media.EXTERNAL_CONTENT_URI, v) ?: return false
            r.openOutputStream(uri)?.use { it.write(data) } ?: return false
            true
        } catch (e: Exception) { Log.w(TAG, "Couldn't save the picture: ${e.message}"); false }
    }
}
