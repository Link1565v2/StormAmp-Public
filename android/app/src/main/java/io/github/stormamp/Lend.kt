@file:androidx.annotation.OptIn(androidx.media3.common.util.UnstableApi::class)
package io.github.stormamp

import android.content.Context
import android.net.ConnectivityManager
import android.net.NetworkCapabilities
import android.net.Uri
import android.os.PowerManager
import android.os.SystemClock
import androidx.media3.datasource.DataSource
import androidx.media3.datasource.DataSpec
import androidx.media3.datasource.DefaultHttpDataSource
import androidx.media3.datasource.HttpDataSource
import androidx.media3.datasource.TransferListener
import org.json.JSONArray
import org.json.JSONObject
import java.io.ByteArrayOutputStream
import java.io.FileNotFoundException
import java.io.IOException
import java.io.InputStream
import java.net.Inet4Address
import java.net.InetSocketAddress
import java.net.ServerSocket
import java.net.Socket
import java.security.SecureRandom
import java.util.concurrent.Callable
import java.util.concurrent.ConcurrentHashMap
import java.util.concurrent.Executors
import java.util.concurrent.RejectedExecutionException
import java.util.concurrent.SynchronousQueue
import java.util.concurrent.ThreadPoolExecutor
import java.util.concurrent.TimeUnit

/**
 * Play Phone Songs On Other Devices (5 Dec 2026, asked for by the owner): while this phone plays on another of
 * the person's players (Play On…, [Controlling]), a song that's on the phone itself can be LENT to that player
 * for as long as it plays there. Settings › Play Phone Songs On Other Devices, for each phone, Off unless chosen:
 *
 * - "off": as before - the phone's songs are left out of anything sent to another player.
 * - "direct": the other player fetches the sound straight from this phone over the home Wi-Fi, from a little
 *   server in the app (below). StormAmp's server never holds it.
 * - "both": directly when that can be done; otherwise the phone uploads the song to StormAmp's server when the
 *   other player asks for it (lent.py: /api/lent/…), which hands it on and deletes its copy.
 *
 * What goes in the "play this" message is the lent form of the song ([lend]): a key made for the lend
 * ("lent:" and a random id, never the phone's own id), its title, artist, album, length and year, and where
 * to fetch it. Its address on the phone and its cover never go. The rules are in [LendRule].
 *
 * Nothing here is a service of its own: the waiting and the uploads run on plain threads while the player's
 * service (PlaybackService) is up, and all of it ends ([end]) when playing elsewhere ends, on sign-out, when
 * the setting is turned off and when that service goes. (Review 5 Dec 2026, M5: "Leave It On…" - the other
 * player left playing by itself - keeps them until that player stops: [leave].)
 *
 * The other half is this app as the player being controlled: a lent song from another phone plays through
 * [sources] - straight from that phone, else through the server - and is kept from Plex, the cache and the
 * server's lists like a song on the phone ([Track.lent], [Track.hidden]).
 */
object Lend {
    private const val PREFS = "lend"
    /** A lent song in this app's own player: never an address anything else would fetch ([sources]). */
    const val SCHEME = "stormamp-lent"
    private const val MOST = 2000                  // lends at once (more are left out)
    private const val OFFER = 500                  // ids in one /api/lent/offer (the server's most)
    private val lock = Any()
    private val random = SecureRandom()

    // ------------------------------------------------------------------ the setting
    @Volatile private var modeNow: String? = null
    private val prefs get() = Server.app.getSharedPreferences(PREFS, Context.MODE_PRIVATE)

    /** "off", "direct" or "both". */
    fun mode(): String = modeNow ?: LendRule.mode(prefs.getString("mode", null)).also { modeNow = it }

    fun setMode(v: String) {
        val m = LendRule.mode(v)
        val was = mode()
        prefs.edit().putString("mode", m).apply()
        modeNow = m
        if (m == LendRule.OFF) end("the setting was turned off")
        else if (was == LendRule.BOTH && m != LendRule.BOTH) noMoreVia()
    }

    // ------------------------------------------------------------------ what's lent
    /** One lend: the song's address on the phone, and the song as the phone has it (for its own screens). */
    private class Entry(val id: String, val uri: Uri, val orig: String, val doc: Boolean) {
        @Volatile var via = false                  // the server may be asked for it
        @Volatile var offered = false              // ...and has been told so
        var tries = 0                              // uploads that failed, in a row
    }
    private val table = ConcurrentHashMap<String, Entry>()
    private val bySong = HashMap<String, String>() // a song's address on the phone -> its lend (one lend a song)
    @Volatile private var gen = 0
    private var keeper: Thread? = null

    /** A lend this phone has made and not taken back. */
    fun has(id: String?): Boolean = id != null && table.containsKey(id)

    /** The phone's own song behind "lent:<id>", for its own screens (the car's Now Playing, the notification). */
    fun own(ratingKey: String): Track? = ratingKey.takeIf { it.startsWith(LendRule.KEY) }
        ?.let { table[it.substring(LendRule.KEY.length)] }?.let { e -> runCatching { Track(JSONObject(e.orig)) }.getOrNull() }

    // ------------------------------------------------------------------ the person's players, as the server lists them
    private class Dev(val net: String, val caps: List<String>)
    @Volatile private var devs: Map<String, Dev> = emptyMap()
    @Volatile private var devsAt = 0L

    /** The server's list of the person's players (Controlling hears it while playing elsewhere): each one's
     *  network token ("net") and what it can do ("caps"). */
    fun heard(list: JSONArray?) {
        val m = HashMap<String, Dev>()
        for (i in 0 until (list?.length() ?: 0)) {
            val d = list!!.optJSONObject(i) ?: continue
            m[d.optString("id")] = Dev(d.optString("net"), strings(d.optJSONArray("caps")))
        }
        devs = m; devsAt = System.currentTimeMillis()
    }
    private fun strings(a: JSONArray?) = (0 until (a?.length() ?: 0)).mapNotNull { a!!.opt(it) as? String }

    /** The list asked for now (not on the main thread, which only waits for it), for at most a second and a half. */
    private fun ask() {
        runCatching {
            Hub.io.submit {
                runCatching { heard(JSONObject(Server.getText("/api/remote/devices?v=-1", 1500)).optJSONArray("devices")) }
            }.get(1600, TimeUnit.MILLISECONDS)
        }
    }

    /** This phone's Wi-Fi address when it's a private IPv4 one (not through a VPN), else null. */
    private fun wifiAddress(): Inet4Address? = runCatching {
        val cm = Server.app.getSystemService(ConnectivityManager::class.java) ?: return null
        val n = cm.activeNetwork ?: return null
        val nc = cm.getNetworkCapabilities(n) ?: return null
        if (!nc.hasTransport(NetworkCapabilities.TRANSPORT_WIFI) || nc.hasTransport(NetworkCapabilities.TRANSPORT_VPN)) return null
        cm.getLinkProperties(n)?.linkAddresses?.map { it.address }?.filterIsInstance<Inet4Address>()
            ?.firstOrNull { LendRule.privateV4(it.hostAddress) }
    }.getOrNull()

    // ------------------------------------------------------------------ lending
    /** What [lend] decided last, for the line said when songs are left out. */
    @Volatile var lastRoute: LendRule.Route = LendRule.Route(false, false)
        private set

    /**
     * Songs about to be sent to the player [targetId], each as it may go: one that isn't the phone's own as it
     * is; one of the phone's as its lent form, or null (left out: the setting is Off, there's no way to that
     * player, or it isn't a song this app can lend). A lent form given back in (a queue sent again) is made
     * again for this player. Quick: it only notes the lends; nothing is read or uploaded here.
     *
     * [given]: the player as the server lists it ({id, net, caps}), when the caller has it; else what this app
     * last heard is used. [mayAsk]: the list may be asked of the server first when it isn't known (never on the
     * main thread's own time for long: a second and a half at most).
     */
    fun lend(targetId: String?, given: JSONObject?, tracks: List<JSONObject>, mayAsk: Boolean): List<JSONObject?> {
        val m = mode()
        if (tracks.none { Controlling.onPhone(it) }) return tracks
        if (m == LendRule.OFF) return tracks.map { if (Controlling.onPhone(it)) null else it }
        val cast = targetId.isNullOrEmpty() || targetId.startsWith(Controlling.CAST)
        val me = Server.deviceId
        val addr = if (cast) null else wifiAddress()
        if (mayAsk && !cast && addr != null && (System.currentTimeMillis() - devsAt > 60_000 || devs[me] == null)) ask()
        val known = devs
        val caps = given?.optJSONArray("caps")?.let(::strings) ?: known[targetId]?.caps ?: emptyList()
        val net = given?.optString("net")?.takeIf { it.isNotEmpty() } ?: known[targetId]?.net
        var route = LendRule.route(m, caps, net, known[me]?.net, addr != null, cast)
        // (review 5 Dec 2026, M7: "needs updating" is only said of a player that's been heard of)
        if (route.old && given == null && known[targetId] == null) route = LendRule.Route(false, false)
        synchronized(lock) {
            // (review 5 Dec 2026, L30: the setting turned Off just now - its taking back may already be done)
            if (mode() == LendRule.OFF) return tracks.map { if (Controlling.onPhone(it)) null else it }
            // (review 5 Dec 2026, M5: lending to another player than the one left playing by itself ends what
            // was kept for that one - a fresh set, as when another device is controlled)
            if (!route.out) left?.let { if (it != targetId) end("songs are being lent to another device") }
            val door = if (route.direct) doorAt(addr!!) else null
            if (route.direct && door == null) route = LendRule.Route(false, route.via)   // (the little server wouldn't open)
            lastRoute = route
            if (route.out) return tracks.map { if (Controlling.onPhone(it)) null else it }
            val out = tracks.map { t ->
                if (!Controlling.onPhone(t)) return@map t
                val e = entryFor(t) ?: return@map null
                if (route.via) e.via = true
                val orig = runCatching { JSONObject(e.orig) }.getOrNull() ?: return@map null
                val lent = JSONObject().put("id", e.id)
                if (door != null) lent.put("direct", "http://${door.addr.hostAddress}:${door.socket.localPort}/${door.token}/${e.id}")
                if (route.via) lent.put("via", true)
                // (only these go: never the song's address on the phone, its cover or the phone's own id for it)
                JSONObject().put("ratingKey", LendRule.KEY + e.id).put("lent", lent).put("local", true)
                    .put("title", orig.optString("title")).put("artist", orig.optString("artist")).put("album", orig.optString("album"))
                    .put("duration", orig.optLong("duration")).apply { if (orig.optInt("year") > 0) put("year", orig.optInt("year")) }
            }
            if (table.isNotEmpty() && keeper == null) {
                val mine = ++gen
                keeper = Thread({ keep(mine) }, "lend").apply { isDaemon = true; start() }
            }
            if (table.isEmpty()) closeDoor()           // (nothing could be lent after all)
            return out
        }
    }

    /** The lend for a song of the phone's (one a song, while lending lasts), or for a lent form of this
     *  phone's own; null: not one this app plays from the phone, or too many lent. Called with [lock] held. */
    private fun entryFor(t: JSONObject): Entry? {
        val rk = t.optString("ratingKey")
        if (rk.startsWith(LendRule.KEY)) return table[rk.substring(LendRule.KEY.length)]
        if (!Track(t).local) return null
        // (review 5 Dec 2026, M9: the address the caller gives isn't trusted - it took any content://media/…
        // or storage-document link, so pictures, videos or any file could be asked for. A song of the phone's
        // ("lcl_") is looked up by its own id in the phone's music list and lent from the address made from
        // that; the one given is ignored. One found through a chosen folder ("lcd_") has only a count for a
        // key, so its link is taken only when it's a file inside a folder the person chose for music, and
        // then served only if Android says it's sound: docOk.)
        val doc = rk.startsWith(LocalMusic.DOC_PREFIX)
        val real: Uri = (if (doc) LocalMusic.inChosenFolder(Server.app, Uri.parse(t.optString("uri")))
            else LendRule.songId(rk, LocalMusic.PREFIX)?.let { LocalMusic.known(Server.app, it) }?.uri) ?: return null
        val uri = real.toString()
        bySong[uri]?.let { id -> table[id]?.let { return it } }
        if (table.size >= MOST) return null
        val id = ByteArray(18).also { random.nextBytes(it) }.let { java.util.Base64.getUrlEncoder().withoutPadding().encodeToString(it) }
        // (the song as the phone's own screens show it, with the address that's really lent)
        val orig = runCatching { JSONObject(t.toString()).put("uri", uri).toString() }.getOrNull() ?: return null
        return Entry(id, real, orig, doc).also { table[id] = it; bySong[uri] = id }
    }

    /** A lend's file may be read: a song from the phone's music list always; one from a chosen folder only
     *  when Android says it's sound (review 5 Dec 2026, M9). */
    private fun docOk(e: Entry): Boolean =
        !e.doc || LendRule.audioType(runCatching { Server.app.contentResolver.getType(e.uri) }.getOrNull())

    /** The bridge's `lend(targetJson, tracksJson)`: a JSON array as long as the tracks, each the song to send or
     *  null. When the server may be asked for any, it's told of them before this answers (up to 1.2 s), so the
     *  other player can't ask before the server knows. */
    fun lendJson(targetJson: String, tracksJson: String): String {
        val a = runCatching { JSONArray(tracksJson) }.getOrNull() ?: return "[]"
        val target = runCatching { JSONObject(targetJson) }.getOrNull()
        val list = (0 until a.length()).map { a.optJSONObject(it) ?: JSONObject() }
        val got = runCatching { lend(target?.optString("id"), target, list, mayAsk = true) }.getOrNull() ?: list.map { null }
        if (table.values.any { it.via && !it.offered }) runCatching { Hub.io.submit { offerNow() }.get(1200, TimeUnit.MILLISECONDS) }
        return JSONArray().apply { got.forEach { put(it ?: JSONObject.NULL) } }.toString()
    }

    // ------------------------------------------------------------------ the server's part ("both")
    private val offerLock = Any()

    /** The server told which lends may be asked of it (not on the main thread). True: it knows them all. Those
     *  it couldn't be told are tried again by [keep]. */
    fun offerNow(): Boolean = synchronized(offerLock) {
        if (mode() != LendRule.BOTH || Server.base.isEmpty()) return true
        val todo = table.values.filter { it.via && !it.offered }
        for (part in todo.chunked(OFFER)) {
            if (runCatching { Server.post("/api/lent/offer", JSONObject().put("ids", JSONArray(part.map { it.id }))) }.isFailure) return false
            part.forEach { it.offered = true }
        }
        true
    }

    private fun takeBack(ids: List<String>) {
        if (ids.isEmpty() || Server.base.isEmpty()) return
        Hub.io.execute { ids.chunked(OFFER).forEach { part -> runCatching { Server.post("/api/lent/done", JSONObject().put("ids", JSONArray(part))) } } }
    }

    /** The setting went from "both" to "direct": the server's copies and offers are taken back; lends that
     *  have a direct way carry on. */
    private fun noMoreVia() {
        val ids = table.values.filter { it.offered }.map { it.id }
        table.values.forEach { it.via = false; it.offered = false }
        takeBack(ids)
    }

    /**
     * While anything is lent: with the setting at "both", waits on the server (`/api/lent/wanted`, held open up
     * to 25 s) for lends another player has asked it for, and uploads those, one at a time. Nothing is uploaded
     * that wasn't asked for, so mobile data is only used for a song about to play. Also the last line of defence
     * for [end]: a minute with no other player being controlled, and everything is taken back - unless a
     * player was left playing by itself ([leave]), which is given [LEFT_MOST] at most.
     */
    private fun keep(mine: Int) {
        var idle = 0L
        while (mine == gen) {
            try {
                val now = System.currentTimeMillis()
                val l = left
                if (l != null && SystemClock.elapsedRealtime() - leftAt > LEFT_MOST) { end("left playing for six hours"); return }
                if (Controlling.id != null || l != null) idle = 0L
                else if (idle == 0L) idle = now
                else if (now - idle > 60_000) { end("nothing is playing elsewhere"); return }
                if (mode() != LendRule.BOTH || Server.base.isEmpty() || table.values.none { it.via }) { Thread.sleep(5000); continue }
                if (!offerNow()) { Thread.sleep(5000); continue }
                val r = JSONObject(Server.getText("/api/lent/wanted?wait=25", 40000))
                if (mine != gen) return
                val ids = strings(r.optJSONArray("ids"))
                val gone = ArrayList<String>()
                for (id in ids) {
                    if (mine != gen) return
                    val e = table[id]
                    if (e == null || !e.via || mode() != LendRule.BOTH || ++e.tries > 3) { gone += id; e?.via = false; continue }
                    val ok = runCatching { upload(e, mine) }
                    // (review 5 Dec 2026, M8: only failures in a row count - a song asked for a fourth time,
                    // a long list on repeat, was refused though every upload had worked)
                    if (ok.isSuccess) e.tries = 0
                    ok.exceptionOrNull()?.let { x ->
                        if (x is SignInNeeded) throw x
                        PlayLog.add("lending: a lent song couldn't be uploaded (${x.javaClass.simpleName})")
                        if (x is TooBig || x is FileNotFoundException || x is SecurityException) { gone += id; e.via = false }
                    }
                }
                if (mine != gen) return
                takeBack(gone)                         // (so the server stops asking for what can't come)
                if (ids.isNotEmpty()) Thread.sleep(1000)
            } catch (e: InterruptedException) {
                return
            } catch (e: SignInNeeded) {
                if (mine == gen) end("signed out")
                return
            } catch (e: Exception) {
                // (no connection, the server restarting - it forgets its offers then, so they're made again -
                // or a server from before lent songs, which answers 404: asked again much later)
                table.values.forEach { it.offered = false }
                try { Thread.sleep(if (e is HttpError && e.code == 404) 60_000 else 5000) } catch (_: InterruptedException) { return }
            }
        }
    }

    private class TooBig : IOException("over the server's 600 MB")

    /** One song to the server, read from the phone as it's sent (never held whole in memory). */
    private fun upload(e: Entry, mine: Int) {
        val cr = Server.app.contentResolver
        if (!docOk(e)) throw FileNotFoundException()
        var size = cr.openAssetFileDescriptor(e.uri, "r")?.use { it.length } ?: throw FileNotFoundException()
        if (size < 0) size = cr.openInputStream(e.uri)?.use { i -> val b = ByteArray(65536); var n = 0L; while (true) { val k = i.read(b); if (k < 0) break; n += k }; n }
            ?: throw FileNotFoundException()
        if (size <= 0) throw FileNotFoundException()
        if (size > LendRule.MAX_UPLOAD) throw TooBig()
        awake {
            Server.upload("/api/lent/${e.id}", mime(e.uri), size,
                { cr.openInputStream(e.uri) ?: throw FileNotFoundException() }) { mine != gen || table[e.id] !== e || !e.via }
        }
        PlayLog.add("lending: a lent song uploaded for another device (${size / 1024} KB${if (Server.metered()) ", on mobile data" else ""})")
    }

    private fun mime(uri: Uri): String = runCatching { Server.app.contentResolver.getType(uri) }.getOrNull()
        ?.takeIf { Regex("[A-Za-z0-9.+-]+/[A-Za-z0-9.+-]+").matches(it) } ?: "audio/mpeg"

    /** The processor kept awake while a song is being sent (the screen may be off), for ten minutes at most. */
    private inline fun awake(go: () -> Unit) {
        val w = runCatching {
            Server.app.getSystemService(PowerManager::class.java)?.newWakeLock(PowerManager.PARTIAL_WAKE_LOCK, "stormamp:lend")?.apply { acquire(10 * 60_000L) }
        }.getOrNull()
        try { go() } finally { runCatching { if (w?.isHeld == true) w.release() } }
    }

    // ------------------------------------------------------------------ lending ends
    /** Everything taken back: no lends, the little server closed, the waiting stopped, the server's copies
     *  withdrawn. Any thread. */
    fun end(why: String) {
        val offered: List<String>
        synchronized(lock) {
            left = null
            if (table.isEmpty() && door == null && keeper == null) return
            offered = table.values.filter { it.offered || it.via }.map { it.id }
            val n = table.size
            table.clear(); bySong.clear()
            gen++
            keeper?.takeIf { it !== Thread.currentThread() }?.interrupt(); keeper = null
            closeDoor()
            lastRoute = LendRule.Route(false, false)
            PlayLog.add("lending ended ($why): $n lent songs taken back")
        }
        takeBack(offered)
    }

    // ------------------------------------------------------------------ "Leave It On…" (review 5 Dec 2026, M5)
    // The screens' "Leave It On…" stops controlling the other player and leaves it playing by itself. That ended
    // every lend at once (Controlling.set(null)), so the song playing there was cut and the rest failed. Now the
    // screens say so first - the bridge's lendLeave(id), BEFORE control("", "") - and the lends are kept for
    // that player until: the screens say it stopped or went (lendEnd), another device is controlled or lent
    // to, sign-out, the setting turned Off, the player's service going, or LEFT_MOST since (the screens may
    // be gone). Controlling that same player again carries on as before.
    private const val LEFT_MOST = 6 * 3600_000L
    @Volatile private var left: String? = null     // the player left playing by itself (its device id); written with [lock] held
    @Volatile private var leftAt = 0L              // ...since when (elapsedRealtime)

    /** The bridge's `lendLeave(id)`: the player being controlled, [id], is about to be left playing by itself. */
    fun leave(id: String) {
        synchronized(lock) {
            if (id.isEmpty() || id.startsWith(Controlling.CAST) || id != Controlling.id || table.isEmpty()) return
            left = id; leftAt = SystemClock.elapsedRealtime()
            PlayLog.add("lending: the other device is left playing by itself, ${table.size} lent songs kept for it")
        }
    }

    /** Controlling (main thread): no other player is controlled any more. Everything is taken back, unless
     *  that player was left playing by itself. */
    fun controlEnded() { if (left == null) end("playing elsewhere ended") }

    /** Controlling (main thread): [id] is now the player controlled. The one left playing by itself: carries
     *  on, under the usual rules again. Another: what was kept for the one left is taken back. */
    fun controlStarted(id: String) {
        synchronized(lock) {
            val l = left ?: return
            if (l == id) left = null else end("another device is being controlled")
        }
    }

    // ------------------------------------------------------------------ the phone's own little server ("direct")
    // A plain ServerSocket on the Wi-Fi address and a port Android picks, open only while something is lent.
    // It answers GET (and HEAD) /<token>/<id> for a lend that's still out, with Range, and 404 to anything else;
    // the token is made new each time it opens.
    private class Door(val addr: Inet4Address, val socket: ServerSocket, val token: String) {
        val open: MutableSet<Socket> = ConcurrentHashMap.newKeySet()
        val pool = ThreadPoolExecutor(0, 6, 20, TimeUnit.SECONDS, SynchronousQueue()) { r -> Thread(r, "lend-serve").apply { isDaemon = true } }
        fun close() {
            runCatching { socket.close() }
            open.toList().forEach { runCatching { it.close() } }
            pool.shutdownNow()
        }
    }
    private var door: Door? = null
    private val starter = Executors.newSingleThreadExecutor { r -> Thread(r, "lend-start").apply { isDaemon = true } }

    /** The little server on [addr], opened if it isn't (again when the Wi-Fi address changed). [lock] held. */
    private fun doorAt(addr: Inet4Address): Door? {
        door?.let { if (it.addr == addr && !it.socket.isClosed) return it }
        closeDoor()
        // (opened off the caller's thread, which may be the main one, and waited for briefly; one that opens
        // too late to be used is closed again)
        val f = starter.submit(Callable { openDoor(addr) })
        val d = try { f.get(800, TimeUnit.MILLISECONDS) } catch (e: Exception) {
            starter.execute { runCatching { f.get()?.close() } }
            null
        }
        door = d
        return d
    }

    private fun openDoor(addr: Inet4Address): Door? {
        val s = ServerSocket()
        return try {
            s.reuseAddress = true
            s.bind(InetSocketAddress(addr, 0), 16)
            val abc = "ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789"
            val d = Door(addr, s, String(CharArray(32) { abc[random.nextInt(abc.length)] }))
            Thread({ accept(d) }, "lend-door").apply { isDaemon = true; start() }
            d
        } catch (e: Exception) { runCatching { s.close() }; null }
    }

    /** (its sockets are closed off the caller's thread, which may be the main one) */
    private fun closeDoor() { val d = door ?: return; door = null; starter.execute { d.close() } }

    private fun accept(d: Door) {
        while (!d.socket.isClosed) {
            val s = try { d.socket.accept() } catch (e: IOException) { break }
            try { d.pool.execute { serve(d, s) } } catch (e: RejectedExecutionException) { runCatching { s.close() } }
        }
    }

    private fun serve(d: Door, s: Socket) {
        d.open.add(s)
        try {
            if (d.socket.isClosed) return
            s.soTimeout = 10_000
            val head = readHead(s.getInputStream()) ?: return
            val lines = head.split("\r\n")
            val out = s.getOutputStream()
            val asked = LendRule.path(lines[0])
            val e = asked?.takeIf { LendRule.same(it.first, d.token) }?.let { table[it.second] }
            if (e == null) { answer(out, "404 Not Found", emptyList()); return }
            val headOnly = lines[0].startsWith("HEAD ")
            val rangeLine = lines.drop(1).firstOrNull { it.startsWith("range:", ignoreCase = true) }?.substringAfter(':')
            val afd = if (!docOk(e)) null else runCatching { Server.app.contentResolver.openAssetFileDescriptor(e.uri, "r") }.getOrNull()
            if (afd == null) { answer(out, "404 Not Found", emptyList()); return }
            afd.use {
                val size = afd.length
                val type = "Content-Type: ${mime(e.uri)}"
                val r = if (size > 0) LendRule.range(rangeLine, size) else LendRule.Range.Whole
                if (r is LendRule.Range.None) { answer(out, "416 Range Not Satisfiable", listOf("Content-Range: bytes */$size")); return }
                val from = (r as? LendRule.Range.Part)?.start ?: 0L
                // (a file whose length isn't known goes whole, and the connection's end is its end)
                val count = (r as? LendRule.Range.Part)?.length ?: size
                val headers = arrayListOf(type)
                if (count >= 0) headers += "Content-Length: $count"
                if (size > 0) headers += "Accept-Ranges: bytes"
                if (r is LendRule.Range.Part) headers += "Content-Range: bytes ${r.start}-${r.end}/$size"
                answer(out, if (r is LendRule.Range.Part) "206 Partial Content" else "200 OK", headers, done = false)
                if (headOnly) { out.flush(); return }
                awake {
                    afd.createInputStream().use { i ->
                        var skip = from
                        while (skip > 0) { val k = i.skip(skip); if (k <= 0) throw IOException("can't skip"); skip -= k }
                        val b = ByteArray(65536)
                        var left = if (count >= 0) count else Long.MAX_VALUE
                        while (left > 0 && !d.socket.isClosed && table[e.id] === e) {   // (taken back: it stops)
                            val k = i.read(b, 0, minOf(b.size.toLong(), left).toInt())
                            if (k < 0) break
                            out.write(b, 0, k); left -= k
                        }
                        out.flush()
                    }
                }
            }
        } catch (_: Exception) {
            // (the other player went away, or the song did: nothing to say, and never the song's name)
        } finally {
            d.open.remove(s)
            runCatching { s.close() }
        }
    }

    /** A request's first line and headers (8 KB at most), or null. */
    private fun readHead(i: InputStream): String? {
        val b = ByteArrayOutputStream()
        var run = 0
        while (b.size() < 8192) {
            val c = i.read()
            if (c < 0) return null
            b.write(c)
            run = if ((c == '\r'.code && run % 2 == 0) || (c == '\n'.code && run % 2 == 1)) run + 1 else 0
            if (run == 4) return b.toString("ISO-8859-1")
        }
        return null
    }

    private fun answer(out: java.io.OutputStream, status: String, headers: List<String>, done: Boolean = true) {
        val all = listOf("HTTP/1.1 $status") + headers + (if (done) listOf("Content-Length: 0") else emptyList()) + listOf(
            "Access-Control-Allow-Origin: *", "Access-Control-Expose-Headers: Content-Length, Content-Range, Accept-Ranges",
            "Cache-Control: no-store", "Connection: close", "", "")
        out.write(all.joinToString("\r\n").toByteArray(Charsets.ISO_8859_1))
        if (done) out.flush()
    }

    // ------------------------------------------------------------------ this app as the player: a lent song played
    /** A lent song's address in this app's own player: only [sources] understands it, so it can't be fetched,
     *  cached or sent the sign-in by anything else. The direct link is kept only when it's one this app will
     *  fetch ([LendRule.directOk]). */
    fun playUri(json: JSONObject, id: String): String {
        val lent = json.optJSONObject("lent")
        val b = Uri.Builder().scheme(SCHEME).authority("song").appendPath(id)
        lent?.optString("direct")?.takeIf { LendRule.directOk(it, id) }?.let { b.appendQueryParameter("d", it) }
        if (lent?.optBoolean("via") == true) b.appendQueryParameter("v", "1")
        return b.build().toString()
    }

    /** A lent track as this app's player keeps it, from one another StormAmp sent: only what a lent song has
     *  (never an address on a phone), or null when it isn't one. */
    fun received(t: JSONObject): JSONObject? {
        val l = t.optJSONObject("lent") ?: return null
        val id = l.optString("id")
        if (!LendRule.okId(id) || t.optString("ratingKey") != LendRule.KEY + id) return null
        val lent = JSONObject().put("id", id)
        l.optString("direct").takeIf { LendRule.directOk(it, id) }?.let { lent.put("direct", it) }
        if (l.optBoolean("via")) lent.put("via", true)
        return JSONObject().put("ratingKey", LendRule.KEY + id).put("lent", lent).put("local", true)
            .put("title", t.optString("title")).put("artist", t.optString("artist")).put("album", t.optString("album"))
            .put("duration", t.optLong("duration")).apply { if (t.optInt("year") > 0) put("year", t.optInt("year")) }
    }

    /** What this app says of a lent song it has, to the server and the person's other apps: that it's one,
     *  and how long - not its name (the phone that lent it shows its own). */
    fun shown(t: Track): JSONObject = JSONObject().put("ratingKey", t.rk).put("local", true).put("lent", JSONObject().put("id", t.lent))
        .put("title", "A song from your phone").put("artist", "").put("album", "").put("duration", t.durationMs)

    /** The player's way to its songs, with lent ones going their own way: straight from the phone that lent
     *  them (no sign-in sent, 8 s to start), else from the server (signed in; it may wait 25 s for the phone's
     *  upload). Never through the player's cache. */
    fun sources(normal: DataSource.Factory): DataSource.Factory = DataSource.Factory {
        Switch(normal.createDataSource(), LentSource(http(4000, 8000), http(15000, 40000)))
    }
    private fun http(connectMs: Int, readMs: Int): HttpDataSource = DefaultHttpDataSource.Factory().setUserAgent("StormAmp Android")
        .setConnectTimeoutMs(connectMs).setReadTimeoutMs(readMs).createDataSource()

    // a phone that didn't answer isn't asked again for half a minute when there's another way
    @Volatile private var badHost = ""
    @Volatile private var badAt = 0L

    private class Switch(private val normal: DataSource, private val lent: DataSource) : DataSource {
        private var now: DataSource = normal
        override fun addTransferListener(transferListener: TransferListener) { normal.addTransferListener(transferListener); lent.addTransferListener(transferListener) }
        override fun open(dataSpec: DataSpec): Long { now = if (dataSpec.uri.scheme == SCHEME) lent else normal; return now.open(dataSpec) }
        override fun read(buffer: ByteArray, offset: Int, length: Int): Int = now.read(buffer, offset, length)
        override fun getUri(): Uri? = now.uri
        override fun getResponseHeaders(): Map<String, List<String>> = now.responseHeaders
        override fun close() = now.close()
    }

    private class LentSource(private val phone: HttpDataSource, private val server: HttpDataSource) : DataSource {
        private var now: DataSource? = null
        private var shownUri: Uri? = null
        override fun addTransferListener(transferListener: TransferListener) { phone.addTransferListener(transferListener); server.addTransferListener(transferListener) }

        override fun open(dataSpec: DataSpec): Long {
            val u = dataSpec.uri
            val id = u.lastPathSegment ?: ""
            // (FileNotFoundException: the player doesn't try the same thing again - the ways are tried here)
            if (!LendRule.okId(id)) throw FileNotFoundException("not a lent song")
            shownUri = Uri.parse("$SCHEME://song/$id")
            val direct = u.getQueryParameter("d")?.takeIf { LendRule.directOk(it, id) }
            val via = u.getQueryParameter("v") == "1"
            if (direct != null) {
                val host = Uri.parse(direct).authority ?: ""
                if (!(via && host == badHost && System.currentTimeMillis() - badAt < 30_000)) {
                    try {
                        // (to the phone: nothing of the sign-in goes)
                        val n = phone.open(dataSpec.buildUpon().setUri(Uri.parse(direct)).setHttpRequestHeaders(emptyMap()).build())
                        now = phone
                        return n
                    } catch (e: IOException) {
                        runCatching { phone.close() }
                        badHost = host; badAt = System.currentTimeMillis()
                    }
                }
            }
            if (!via || Server.base.isEmpty()) throw FileNotFoundException("a lent song couldn't be fetched from the phone")
            val web = Server.base + "/api/lent/" + id
            val first = Server.direct(web)
            fun at(url: String) = dataSpec.buildUpon().setUri(Uri.parse(url))
                .setHttpRequestHeaders(Server.cookie()?.let { mapOf("Cookie" to it) } ?: emptyMap()).build()
            try {
                val n = try { server.open(at(first)) } catch (e: HttpDataSource.HttpDataSourceException) {
                    runCatching { server.close() }
                    // (the home address didn't answer: once more at the web one, as Server.either)
                    if (e is HttpDataSource.InvalidResponseCodeException || first == web || !Server.failed(first)) throw e
                    server.open(at(web))
                }
                now = server
                return n
            } catch (e: IOException) {
                runCatching { server.close() }
                throw FileNotFoundException("a lent song couldn't be fetched")
            }
        }
        override fun read(buffer: ByteArray, offset: Int, length: Int): Int = (now ?: throw IOException("not open")).read(buffer, offset, length)
        override fun getUri(): Uri? = shownUri
        override fun getResponseHeaders(): Map<String, List<String>> = now?.responseHeaders ?: emptyMap()
        override fun close() { val n = now; now = null; n?.close() }
    }
}
