package io.github.stormamp

import android.os.Bundle
import androidx.media3.common.MediaItem
import androidx.media3.common.MediaMetadata
import org.json.JSONObject

/**
 * A library track as the server and the web screens describe it (ratingKey, title, artist,
 * album, albumKey, duration in ms, ...). The JSON is kept whole, inside the player's queue
 * item, so the queue can be handed back to the web screens exactly as they gave it.
 */
class Track(val json: JSONObject) {
    val rk: String get() = json.optString("ratingKey")
    val title: String get() = json.optString("title")
    val artist: String get() = json.optString("artist")
    val album: String get() = json.optString("album")
    val albumKey: String get() = json.optString("albumKey")
    val durationMs: Long get() = json.optLong("duration")
    /** A Tidal song (the owner's, with Tidarr; static/tidal.js): its Tidal id, else "". It
     *  plays whole through Tidarr's own player via the server, and Plex hears nothing of it. */
    val tidal: String get() = json.optString("tidal")
    val image: String get() = json.optString("image")
    /** Which song it is, Plex's or Tidal's (to compare queues). */
    val key: String get() = rk.ifEmpty { "td:$tidal" }
    /** A song on the phone itself (LocalMusic): played from its content:// link, and nothing about it
     *  goes to the server. Only MediaStore's links and storage documents count (not any address a
     *  queue might carry). */
    val local: Boolean get() = json.optBoolean("local") && (rk.startsWith(LocalMusic.PREFIX) || rk.startsWith(LocalMusic.DOC_PREFIX))
    private val localUri: String get() = json.optString("uri").takeIf {
        it.startsWith("content://media/") || it.startsWith("content://com.android.externalstorage.documents/")
    } ?: "content://media/none"
    /** (A phone song's cover: its MediaStore id.) */
    val localArt: String get() = json.optString("lart").takeIf { it.isNotEmpty() && it.all(Char::isDigit) } ?: ""
    /** A song lent by one of the person's phones while this app plays it for them (Lend, 5 Dec 2026): the
     *  lend's id, else "". Its key is "lent:" and that id; it plays from that phone or through the server
     *  ([Lend.sources]), and never as a file of this phone's, whatever else the track carries. */
    val lent: String get() = json.optJSONObject("lent")?.optString("id")?.takeIf { LendRule.okId(it) && rk == LendRule.KEY + it } ?: ""
    /** Nothing about it goes to the server or to Plex: a song on this phone, or one lent by another. */
    val hidden: Boolean get() = local || lent.isNotEmpty()
    fun streamUrl() = if (local) localUri else if (lent.isNotEmpty()) Lend.playUri(json, lent)
        else if (tidal.isNotEmpty()) Server.tidalUrl(tidal) else Server.streamUrl(rk)

    fun item(): MediaItem {
        val shown = if (tidal.isNotEmpty()) "$artist · Tidal" else artist   // (the lock screen and the car say where it's from)
        val extras = Bundle().apply {
            putString(JSON, json.toString())
            // Now Playing in the car: the artist and album lines open the Playlists list (in
            // cars that support links; the lines have to be given as subtitle and description)
            putString(SUBTITLE_LINK, PLAYLISTS); putString(DESCRIPTION_LINK, PLAYLISTS)
        }
        val meta = MediaMetadata.Builder()
            .setTitle(title)
            .setArtist(shown)
            .setSubtitle(shown)
            .setAlbumTitle(album)
            .setDescription(album)
            .setIsBrowsable(false)
            .setIsPlayable(true)
            .setMediaType(MediaMetadata.MEDIA_TYPE_MUSIC)
            .setExtras(extras)
        if (local) { if (localArt.isNotEmpty()) meta.setArtworkUri(ArtProvider.localUri(localArt, 480)) }
        else if (albumKey.isNotEmpty()) meta.setArtworkUri(ArtProvider.uri(albumKey, 480))
        else if (image.isNotEmpty()) meta.setArtworkUri(ArtProvider.tidalUri(image))
        return MediaItem.Builder()
            .setMediaId("trk:$rk")
            .setUri(streamUrl())
            .setMediaMetadata(meta.build())
            .build()
    }

    companion object {
        private const val JSON = "ppe.track"
        /** The car's list of playlists (PlaybackService's browse tree). */
        const val PLAYLISTS = "playlists"
        // androidx.car.app.mediaextensions.MetadataExtras (the car-app library isn't needed for two strings)
        const val SUBTITLE_LINK = "androidx.car.app.mediaextensions.KEY_SUBTITLE_LINK_MEDIA_ID"
        const val DESCRIPTION_LINK = "androidx.car.app.mediaextensions.KEY_DESCRIPTION_LINK_MEDIA_ID"
        fun of(item: MediaItem): Track? = item.mediaMetadata.extras?.getString(JSON)?.let { Track(JSONObject(it)) }
        /** The track inside a queue item's details alone (ArtLoader is handed those, not the item). */
        fun ofMeta(meta: MediaMetadata): Track? = meta.extras?.getString(JSON)?.let { runCatching { Track(JSONObject(it)) }.getOrNull() }
    }
}
