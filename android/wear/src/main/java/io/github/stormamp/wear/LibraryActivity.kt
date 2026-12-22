package io.github.stormamp.wear

import android.Manifest
import android.app.Activity
import android.content.Intent
import android.content.pm.PackageManager
import android.graphics.Bitmap
import android.graphics.Color
import android.graphics.Typeface
import android.graphics.drawable.GradientDrawable
import android.os.Build
import android.os.Bundle
import android.os.SystemClock
import android.text.TextUtils
import android.view.Gravity
import android.view.InputDevice
import android.view.MotionEvent
import android.view.View
import android.view.ViewConfiguration
import android.view.ViewGroup.LayoutParams.MATCH_PARENT
import android.view.ViewGroup.LayoutParams.WRAP_CONTENT
import android.widget.ImageView
import android.widget.LinearLayout
import android.widget.ScrollView
import android.widget.TextView
import org.json.JSONArray
import org.json.JSONObject

/**
 * The library on the watch (2026-11-11), one screen per level ("mode" says which):
 *  home            where it plays (phone or watch), the phone's library, what's on the watch, settings
 *  phone:<id>      a folder of the phone's library (WearLibrary there): tap a song or Shuffle, it plays on the phone
 *  watch           the playlists kept on the watch
 *  server          StormAmp's playlists, read by the watch itself (to play on it, or keep on it)
 *  list:<id>       one playlist for the watch: Shuffle, Download / Remove, its songs (tap: plays on the watch)
 */
class LibraryActivity : Activity() {
    private lateinit var scroll: ScrollView
    private lateinit var list: LinearLayout
    private var mode = "home"
    private var drawnKey = ""
    private val update = { draw() }
    private var serverLists: JSONArray? = null
    private var serverErr: String? = null
    private var playlist: JSONObject? = null                 // (list:<id>: the server's answer)
    private var signing: String? = null                      // (the sign-in's state, shown)
    private var signOutAsked = 0L                            // (Sign Out's first tap: a second within 4 s does it)
    private var oldAsked = 0L                                // (Remove Old Music: a second tap within 5 s does it)
    private var keepAsked = 0L                               // (Download to Watch, too big: a second tap within 5 s downloads what fits)
    private var phoneAskedAt = 0L                            // (phone:<id>: when it was asked for; no answer in 15 s is said)
    private companion object { const val SHOWN = 150 }

    override fun onCreate(b: Bundle?) {
        super.onCreate(b)
        mode = intent.getStringExtra("mode") ?: "home"
        scroll = ScrollView(this).apply { setBackgroundColor(Color.BLACK); isVerticalScrollBarEnabled = false }
        list = LinearLayout(this).apply { orientation = LinearLayout.VERTICAL; setPadding(dpi(22f), dpi(36f), dpi(22f), dpi(56f)) }
        scroll.addView(list, MATCH_PARENT, WRAP_CONTENT)
        scroll.isFocusable = true; scroll.isFocusableInTouchMode = true
        val step = ViewConfiguration.get(this).scaledVerticalScrollFactor
        scroll.setOnGenericMotionListener { v, ev ->
            if (ev.action == MotionEvent.ACTION_SCROLL && ev.isFromSource(InputDevice.SOURCE_ROTARY_ENCODER)) {
                v.scrollBy(0, (-ev.getAxisValue(MotionEvent.AXIS_SCROLL) * step).toInt()); true
            } else false
        }
        setContentView(scroll)
        scroll.requestFocus()
        load()
        // (the update notification's tap: straight to installing it)
        if (intent.getBooleanExtra(WatchUpdate.EXTRA, false)) { WatchUpdate.asked(this); WatchUpdate.checkThenInstall(this) }
    }

    // (each screen hears only what it shows: the phone's player state, every 10 s while it plays, redraws none of these)
    override fun onResume() {
        super.onResume(); Link.open(this)
        if (mode.startsWith("phone:")) Link.listen(update) else Store.listen(update)
        if (mode == "home") {
            Players.listen(update); Link.listen(update); Recent.freshen(this)
            WatchUpdate.front = this; WatchUpdate.changed = { drawnKey = ""; draw() }; WatchUpdate.maybeCheck(this)
        }
        drawnKey = ""; draw()
    }
    override fun onPause() {
        if (WatchUpdate.front === this) { WatchUpdate.front = null; WatchUpdate.changed = null }
        Link.unlisten(update); Link.close(); Store.unlisten(update); Players.unlisten(update); super.onPause()
    }

    private fun load() {
        // (which Plex server StormAmp uses now: music kept from another is set aside, Store.aside. On its own
        // thread: with the server out of reach it waits, and the covers shouldn't wait behind it)
        Thread { Store.checkServer(this) }.start()
        when {
            mode.startsWith("phone:") -> {
                Link.browse(this, mode.removePrefix("phone:"))
                phoneAskedAt = SystemClock.elapsedRealtime()
                list.postDelayed({ drawnKey = ""; draw() }, 15_100)
            }
            mode == "server" -> Store.io.execute {
                val r = runCatching { JSONArray(Account.get(this, "/api/playlists")) }
                runOnUiThread { serverLists = r.getOrNull(); serverErr = r.exceptionOrNull()?.let(::why); draw() }
            }
            mode.startsWith("list:") -> {
                val id = mode.removePrefix("list:")
                Store.list(this, id)?.let { playlist = it }
                Store.io.execute {
                    val r = runCatching { JSONObject(Account.get(this, "/api/playlists/$id")) }
                    runOnUiThread {
                        r.getOrNull()?.let { o -> playlist = JSONObject().put("id", id).put("title", o.optJSONObject("playlist")?.optString("title") ?: "")
                            .put("tracks", o.optJSONArray("items") ?: JSONArray()) }
                        if (playlist == null) serverErr = r.exceptionOrNull()?.let(::why)
                        draw()
                    }
                }
            }
        }
    }

    private fun why(e: Throwable) = if (e is NotSignedIn) "Sign in again with your phone" else "Can't reach StormAmp from the watch"

    private fun open(m: String) = startActivity(Intent(this, LibraryActivity::class.java).putExtra("mode", m))
    private fun toPlayer() { startActivity(Intent(this, MainActivity::class.java).addFlags(Intent.FLAG_ACTIVITY_CLEAR_TOP)); finish() }

    // ---- drawing (again only when what's shown has changed, so the rows don't jump under a finger)
    private fun draw() {
        val rows = ArrayList<View>()
        val key = StringBuilder(mode)
        when {
            mode == "home" -> home(rows, key)
            mode.startsWith("phone:") -> phone(rows, key)
            mode == "watch" -> watchLists(rows, key)
            mode == "server" -> server(rows, key)
            mode.startsWith("list:") -> one(rows, key)
        }
        val k = key.toString()
        if (k == drawnKey) return
        drawnKey = k
        val y = scroll.scrollY
        list.removeAllViews(); rows.forEach { list.addView(it) }
        scroll.post { scroll.scrollTo(0, y) }
    }

    private fun home(rows: MutableList<View>, key: StringBuilder) {
        val w = Players.onWatch(this)
        key.append(w).append(Store.lists(this).size).append(Popup.enabled(this)).append(Speaker.allowed(this)).append(Account.signedIn(this)).append(signing)
        rows += head("Library")
        rows += row(if (w) "Playing on: Watch" else "Playing on: Phone", if (w) "Tap to play on your phone" else if (Speaker.allowed(this)) "Tap to play on the watch: its speaker, or earbuds" else "Tap to play on the watch, through earbuds", null, accent = true) {
            if (!w && !Account.signedIn(this)) return@row signIn { Players.setOnWatch(this, true) }
            Players.setOnWatch(this, !w)
        }
        signing?.let { rows += note(it) }
        // the playlists played lately (as on the Recent tile), one tap to play, where it's playing now
        val recent = Recent.items()
        key.append(recent.joinToString { it.optString("id") + (if (Link.thumb(this, it.optString("u")) != null) "+" else "-") })
        if (recent.isNotEmpty()) {
            rows += head("Recent")
            for (o in recent) {
                val id = o.optString("id")
                rows += row(o.optString("t"), when {
                    id.startsWith("fav:") -> "Your favourite, shuffled"
                    id.startsWith("plt:") -> "Play"
                    else -> "Shuffle"
                } + if (w) " on the watch" else "", Link.thumb(this, o.optString("u")), round = true) {
                    if (w && !Account.signedIn(this) && !Recent.kept(this, id)) signIn { Recent.play(this, id); toPlayer() }
                    else { Recent.play(this, id); toPlayer() }
                }
            }
        }
        // everything else, for where it's playing (the switch above): the phone's library, or the watch's own
        if (!w) {
            rows += head("On your phone")
            rows += row("Playlists", "All of them, to play on your phone", null) { open("phone:playlists") }
            rows += row("Downloaded", "On the phone: plays with no connection", null) { open("phone:downloads") }
        } else {
            rows += head("On the watch")
            rows += row("Playlists", if (Account.signedIn(this)) "Play from StormAmp, or download to the watch" else "Needs a sign-in, from your phone: tap to sign in", null) {
                if (Account.signedIn(this)) open("server") else signIn { open("server") }
            }
            val kept = Store.lists(this)
            rows += row("Downloaded to Watch", if (kept.isEmpty()) "Nothing yet: choose a playlist, then Download to Watch" else "${kept.size} playlist${if (kept.size == 1) "" else "s"}: plays with no phone", null) { open("watch") }
        }
        rows += head("Settings")
        rows += row("Show the player when the phone plays", if (Popup.enabled(this)) "On" else "Off", null) { Popup.setEnabled(this, !Popup.enabled(this)); drawnKey = ""; draw() }
        rows += row("Use the Watch Speaker", if (Speaker.allowed(this)) "On: plays aloud when no earbuds are connected" else "Off: waits for earbuds", null) {
            Speaker.set(this, !Speaker.allowed(this)); drawnKey = ""; draw()
        }
        val (ut, us, ua) = WatchUpdate.row(this)
        key.append(ut).append(us)
        rows += row(ut, us, null, accent = ua) { WatchUpdate.tap(this) }
        // (two taps: a stray one, scrolling, mustn't sign the watch out)
        val sure = SystemClock.elapsedRealtime() < signOutAsked + 4000
        key.append(sure)
        if (Account.signedIn(this)) rows += row("Sign Out on the Watch", if (sure) "Tap again to sign out" else "Its own StormAmp sign-in; the phone stays signed in", null, accent = sure) {
            if (SystemClock.elapsedRealtime() >= signOutAsked + 4000) {
                signOutAsked = SystemClock.elapsedRealtime(); drawnKey = ""; draw()
                list.postDelayed({ drawnKey = ""; draw() }, 4100)
            } else {
                signOutAsked = 0L; Account.signOut(this); Players.setOnWatch(this, false); drawnKey = ""; draw()
            }
        }
    }

    private fun signIn(then: () -> Unit) {
        signing = "Signing in with your phone…"; drawnKey = ""; draw()
        Account.signIn(this) { err -> signing = err; drawnKey = ""; draw(); if (err == null) then() }
    }

    private fun phone(rows: MutableList<View>, key: StringBuilder) {
        val id = mode.removePrefix("phone:")
        val d = Link.lists[id]
        rows += head(when (id) { "playlists" -> "Playlists"; "downloads" -> "Downloaded"; else -> d?.optString("title")?.ifEmpty { null } ?: "Library" })
        val late = d == null && SystemClock.elapsedRealtime() - phoneAskedAt > 15_000
        key.append(d?.toString()?.hashCode()).append(late).append(Link.status)
        if (d == null) {
            rows += note(when {
                Link.status == Link.Status.NO_PHONE -> "Can't reach your phone"
                late -> "Your phone didn't answer. Is StormAmp on it up to date?"
                else -> "Loading…"
            })
            if (late || Link.status == Link.Status.NO_PHONE) rows += row("Try Again", "", null, accent = true) { load(); drawnKey = ""; draw() }
            return
        }
        d.optString("error").takeIf { it.isNotEmpty() }?.let { rows += note(it); return }
        val a = d.optJSONArray("items") ?: JSONArray()
        if (a.length() == 0) rows += note("Nothing here")
        d.optInt("more").takeIf { it > 0 }?.let { rows += note("$it more than the watch can list: on the phone") }
        for (i in 0 until a.length()) {
            val o = a.getJSONObject(i)
            val u = o.optString("u")
            val pic = Link.thumb(this, u)
            key.append(if (pic != null) "+" else "-")
            rows += row(o.optString("t"), o.optString("s"), pic, round = true) {
                if (o.optBoolean("b")) open("phone:" + o.optString("id"))
                else if (o.optBoolean("p")) { Players.setOnWatch(this, false); Link.playOnPhone(this, o.optString("id")); toPlayer() }
            }
        }
    }

    private fun watchLists(rows: MutableList<View>, key: StringBuilder) {
        rows += head("On this watch")
        if (Store.aside(this)) {
            val sure = SystemClock.elapsedRealtime() < oldAsked + 5000
            key.append("aside").append(sure)
            rows += note("The music kept on this watch is from the Plex server used before. It's set aside: it can't play from this one, and nothing new can be kept until it's removed.")
            rows += row(if (sure) "Tap Again to Remove" else "Remove Old Music", if (sure) "It can't be undone" else "Frees its room on the watch", null, accent = sure) {
                if (SystemClock.elapsedRealtime() >= oldAsked + 5000) {
                    oldAsked = SystemClock.elapsedRealtime(); drawnKey = ""; draw()
                    list.postDelayed({ drawnKey = ""; draw() }, 5100)
                    return@row
                }
                oldAsked = 0L
                Store.removeOld(this)
            }
            return
        }
        val kept = Store.lists(this)
        val busy = DownloadService.busy
        key.append(kept.joinToString { it.optString("id") + Store.have(this, it) }).append(DownloadService.now).append(busy).append(Store.problem(this))
        if (DownloadService.now.isNotEmpty()) rows += note(DownloadService.now)
        Store.problem(this).takeIf { it.isNotEmpty() && !busy }?.let { rows += note(it) }
        // (a download cut short: no Wi-Fi, the watch restarted, ...)
        if (!busy && Store.unfinished(this).isNotEmpty()) rows += row("Download the Rest", "Finish getting the playlists below", null, accent = true) { DownloadService.start(this) }
        if (kept.isEmpty()) rows += note("Nothing on the watch yet. Open StormAmp's playlists and choose Download to Watch.")
        for (o in kept) {
            val n = o.optJSONArray("tracks")?.length() ?: 0
            val have = Store.have(this, o)
            rows += row(o.optString("title"), if (have < n) "$have of $n songs on the watch" else "$n songs", coverOf(o), round = true) { open("list:" + o.optString("id")) }
        }
    }

    private fun coverOf(o: JSONObject): Bitmap? {
        val t = o.optJSONArray("tracks") ?: return null
        for (i in 0 until minOf(t.length(), 5)) {
            val k = t.getJSONObject(i).optString("albumKey")
            Store.cover(this, k)?.let { return android.graphics.BitmapFactory.decodeFile(it.path) }
        }
        return null
    }

    private fun server(rows: MutableList<View>, key: StringBuilder) {
        rows += head("StormAmp's playlists")
        val l = serverLists
        key.append(l?.length()).append(serverErr)
        if (l == null) { rows += note(serverErr ?: "Loading…"); return }
        val sorted = (0 until l.length()).map { l.getJSONObject(it) }.sortedWith(compareBy<JSONObject> { it.optBoolean("smart") }.thenBy(String.CASE_INSENSITIVE_ORDER) { it.optString("title") })
        for (p in sorted) {
            val id = p.optString("id")
            val path = "/api/thumb?p=$id&v=${p.optString("thumb").hashCode().toUInt().toString(16)}&s=120"
            val pic = Store.thumb(this, path)
            key.append(if (pic != null) "+" else "-")
            rows += row(p.optString("title"), songs(p.optInt("count")) + if (Store.list(this, id) != null) " · on the watch" else "", pic, round = true) { open("list:$id") }
        }
    }

    private fun one(rows: MutableList<View>, key: StringBuilder) {
        val id = mode.removePrefix("list:")
        val p = playlist
        val kept = Store.list(this, id)
        rows += head(p?.optString("title") ?: kept?.optString("title") ?: "Playlist")
        key.append(p?.optJSONArray("tracks")?.length()).append(kept != null).append(kept?.let { Store.have(this, it) }).append(DownloadService.now).append(serverErr)
        if (p == null) { rows += note(serverErr ?: "Loading…"); return }
        val tracks = WatchHub.tracksOf(p)
        val title = p.optString("title")
        rows += row("Shuffle", "On the watch", null, accent = true) { WatchHub.play(this, title, tracks, 0, true); toPlayer() }
        key.append(Store.aside(this))
        if (Store.aside(this)) {
            rows += note("To keep this on the watch, first remove the music from the Plex server used before: Library, On this watch.")
        } else if (kept == null) {
            // its size first: a big playlist can fill the watch (a second tap to download what fits)
            val need = Store.estimate(this, tracks)
            val room = (Store.freeBytes(this) - Store.SPARE).coerceAtLeast(0)
            val fits = need <= room
            val sure = SystemClock.elapsedRealtime() < keepAsked + 5000
            key.append(sure)
            val sub = when {
                fits -> songs(tracks.size) + ", about " + Store.size(need) + ", to play with no phone"
                sure -> "Tap again to download what fits (" + Store.size(room) + " free)"
                else -> "About " + Store.size(need) + ": more than the " + Store.size(room) + " free on the watch"
            }
            rows += row("Download to Watch", sub, null, accent = !fits && sure) {
                if (!fits && SystemClock.elapsedRealtime() >= keepAsked + 5000) {
                    keepAsked = SystemClock.elapsedRealtime(); drawnKey = ""; draw()
                    list.postDelayed({ drawnKey = ""; draw() }, 5100)
                    return@row
                }
                keepAsked = 0L
                if (Build.VERSION.SDK_INT >= 33 && checkSelfPermission(Manifest.permission.POST_NOTIFICATIONS) != PackageManager.PERMISSION_GRANTED)
                    requestPermissions(arrayOf(Manifest.permission.POST_NOTIFICATIONS), 1)
                Store.keep(this, id, title)
            }
        } else {
            val have = Store.have(this, kept)
            val busy = DownloadService.busy
            key.append(busy).append(Store.problem(this))
            rows += note(if (have < tracks.size) "$have of ${tracks.size} on the watch" + (if (DownloadService.now.isNotEmpty()) ": ${DownloadService.now}" else "") else "All " + songs(tracks.size) + " on the watch")
            Store.problem(this).takeIf { it.isNotEmpty() && !busy }?.let { rows += note(it) }
            if (have < tracks.size && !busy) rows += row("Download the Rest", "About " + Store.size(Store.estimate(this, tracks)) + " still to get", null, accent = true) { DownloadService.start(this) }
            rows += row("Remove from Watch", "Frees its room on the watch", null) { Store.remove(this, id) }
        }
        // (a long playlist: its first songs listed, so a watch isn't drawing thousands of rows; Shuffle and Download have them all)
        tracks.take(SHOWN).forEachIndexed { i, t ->
            val on = Store.file(this, t.optString("ratingKey")) != null
            rows += row(t.optString("title"), t.optString("artist") + if (kept != null && !on) " · not on the watch yet" else "", null) {
                WatchHub.play(this, title, tracks, i, false); toPlayer()
            }
        }
        if (tracks.size > SHOWN) rows += note("and ${tracks.size - SHOWN} more: Shuffle plays them all")
    }

    // ---- the pieces
    private fun head(t: String) = TextView(this).apply {
        text = t; textSize = 15f; setTextColor(AMBER); gravity = Gravity.CENTER; setTypeface(typeface, Typeface.BOLD)
        setPadding(0, dpi(6f), 0, dpi(6f)); maxLines = 2; ellipsize = TextUtils.TruncateAt.END
    }

    private fun note(t: String) = TextView(this).apply {
        text = t; textSize = 12f; setTextColor(0xFFAAAAAA.toInt()); gravity = Gravity.CENTER; setPadding(dpi(6f), dpi(6f), dpi(6f), dpi(6f))
    }

    private fun row(t: String, s: String, pic: Bitmap?, accent: Boolean = false, round: Boolean = false, f: () -> Unit): View {
        val r = LinearLayout(this).apply {
            orientation = LinearLayout.HORIZONTAL; gravity = Gravity.CENTER_VERTICAL
            setPadding(dpi(10f), dpi(8f), dpi(10f), dpi(8f))
            background = GradientDrawable().apply { cornerRadius = dp(22f); setColor(if (accent) 0xFF3A2C0C.toInt() else 0xFF1E1E1E.toInt()) }
            layoutParams = LinearLayout.LayoutParams(MATCH_PARENT, WRAP_CONTENT).apply { setMargins(0, dpi(3f), 0, dpi(3f)) }
            setOnClickListener { f() }
        }
        if (round || pic != null) r.addView(ImageView(this).apply {
            scaleType = ImageView.ScaleType.CENTER_CROP
            if (pic != null) setImageBitmap(pic) else setBackgroundColor(0xFF333333.toInt())
            clipToOutline = true
            outlineProvider = object : android.view.ViewOutlineProvider() {
                override fun getOutline(v: View, o: android.graphics.Outline) { o.setOval(0, 0, v.width, v.height) }
            }
        }, LinearLayout.LayoutParams(dpi(34f), dpi(34f)).apply { setMargins(0, 0, dpi(8f), 0) })
        val col = LinearLayout(this).apply { orientation = LinearLayout.VERTICAL }
        col.addView(TextView(this).apply { text = t; textSize = 14f; setTextColor(if (accent) AMBER else Color.WHITE); maxLines = 2; ellipsize = TextUtils.TruncateAt.END })
        if (s.isNotEmpty()) col.addView(TextView(this).apply { text = s; textSize = 11f; setTextColor(0xFF9A9A9A.toInt()); maxLines = 2; ellipsize = TextUtils.TruncateAt.END })
        r.addView(col, LinearLayout.LayoutParams(0, WRAP_CONTENT, 1f))
        return r
    }
}

/** "1 song", "12 songs". */
internal fun songs(n: Int) = if (n == 1) "1 song" else "$n songs"
