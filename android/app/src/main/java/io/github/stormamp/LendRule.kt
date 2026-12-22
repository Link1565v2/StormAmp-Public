package io.github.stormamp

/**
 * Play Phone Songs On Other Devices (5 Dec 2026): the rules of [Lend], on plain values so they can be tested
 * without a phone (LendRuleTest): which way a lent song may go, what may leave the phone in a "play this"
 * message, and reading the little HTTP server's requests.
 */
object LendRule {
    const val OFF = "off"
    const val DIRECT = "direct"
    const val BOTH = "both"
    /** What a player says it can do, in its state ("caps"): fetch a lent song straight from the phone. */
    const val CAP_DIRECT = "lent-direct"
    /** ...and that it understands lent songs at all (review 5 Dec 2026, M7): it hides their names in what it
     *  reports to the server. A player that doesn't say this (a page from before the update, still open)
     *  would report a lent song's real title, so nothing is lent to it. */
    const val CAP = "lent"
    /** A lent song's ratingKey is this and the lend's id: never the phone's own id for the song. */
    const val KEY = "lent:"
    /** The server takes no bigger file (lent.py). */
    const val MAX_UPLOAD = 600L * 1024 * 1024

    fun mode(v: String?): String = if (v == DIRECT || v == BOTH) v else OFF

    /** How a lent song may reach the other device. */
    class Route(val direct: Boolean, val via: Boolean, val old: Boolean = false) {
        /** Neither way: the song is left out, as with the setting off. */
        val out get() = !direct && !via
        override fun toString() = if (out) "out" else listOfNotNull("direct".takeIf { direct }, "via".takeIf { via }).joinToString("+")
    }

    /** Said after "Songs on this phone can't play on another device" when the other player doesn't say [CAP]. */
    const val WHY_OLD = "the other device needs updating or reloading first"
    /** ...and with the setting at Only Directly and no direct way. */
    const val WHY_NOT_DIRECT = "this device can't reach the phone directly"

    /**
     * Direct only when all hold: the setting isn't Off, this phone is on Wi-Fi with a private IPv4 address
     * ([wifi]), the other device says it can ([caps] has [CAP_DIRECT]), and the server's network token for it
     * ([targetNet]) is the same as this phone's own ([ownNet]; an empty one never matches). Through the
     * server only with the setting at "both". [cast]: a Chromecast, which takes neither.
     * (Review 5 Dec 2026, M7: and in every setting only to a device that says [CAP]; one that doesn't gets
     * neither way - left out, [Route.old] set so it can be said why.)
     */
    fun route(mode: String?, caps: Collection<String>, targetNet: String?, ownNet: String?, wifi: Boolean, cast: Boolean = false): Route {
        val m = mode(mode)
        if (m == OFF || cast) return Route(false, false)
        if (CAP !in caps) return Route(false, false, old = true)
        val direct = wifi && CAP_DIRECT in caps && !targetNet.isNullOrEmpty() && targetNet == ownNet
        return Route(direct, m == BOTH)
    }

    private val ID = Regex("[A-Za-z0-9_-]{22,64}")
    /** A lend's id as the server takes it. */
    fun okId(id: String?): Boolean = id != null && ID.matches(id)

    /**
     * The last look before a song goes in a "play this" for another device (Controlling's backstop): a song
     * of the phone's passes only as a lent one - its key is "lent:" and the id of a lend this phone has made
     * ([known]), and it carries no file address ("uri") and no cover id ("lart"). So the phone's own id for
     * the song, its address and its cover never leave.
     */
    fun passes(ratingKey: String, lentId: String?, hasUri: Boolean, hasLart: Boolean, known: Boolean): Boolean =
        okId(lentId) && ratingKey == KEY + lentId && !hasUri && !hasLart && known

    /** Where to start in a queue some songs were left out of: [kept] says which stayed, [at] is where it was
     *  to start. The start's place among those kept (the next kept one when it was left out itself, which
     *  then starts from its beginning: [startKept] false); -1 with none kept. */
    class Place(val index: Int, val startKept: Boolean)
    fun place(kept: List<Boolean>, at: Int): Place {
        val n = kept.count { it }
        if (n == 0) return Place(-1, false)
        val before = kept.take(at.coerceIn(0, kept.size)).count { it }
        return Place(before.coerceIn(0, n - 1), kept.getOrNull(at) == true)
    }

    // ------------------------------------------------------------------ which files may be lent (review 5 Dec 2026, M9)
    /** A phone song's own number from its key "lcl_<MediaStore id>" ([prefix] is LocalMusic.PREFIX), else null. */
    fun songId(ratingKey: String, prefix: String): Long? =
        ratingKey.takeIf { it.startsWith(prefix) }?.substring(prefix.length)
            ?.takeIf { it.isNotEmpty() && it.length <= 18 && it.all { ch -> ch in '0'..'9' } }?.toLongOrNull()

    /** Is the storage document [doc] ("primary:Music/a/b.mp3") a file inside the chosen folder whose own
     *  document id is [root] ("primary:Music", or "primary:" for a whole drive)? Not the folder itself, and
     *  never by way of "..". */
    fun under(root: String, doc: String): Boolean {
        if (':' !in root || ':' !in doc) return false
        if (doc.substringAfter(':').split('/').any { it == ".." || it == "." || it.isEmpty() }) return false
        return if (root.endsWith(":")) doc.startsWith(root) && doc.length > root.length
        else doc.startsWith(root.trimEnd('/') + "/")
    }

    /** A file from a chosen folder is lent only when Android says it's sound (a folder holds other things too). */
    fun audioType(type: String?): Boolean =
        type != null && (type.startsWith("audio/", ignoreCase = true) || type.equals("application/ogg", ignoreCase = true) ||
            type.equals("application/x-flac", ignoreCase = true))

    // ------------------------------------------------------------------ the phone's own little server
    /** A request's first line: the token and id of `GET /<token>/<id>` (HEAD too), else null (answered 404). */
    fun path(requestLine: String): Pair<String, String>? {
        val p = requestLine.trim().split(' ')
        if (p.size != 3 || (p[0] != "GET" && p[0] != "HEAD") || !p[2].startsWith("HTTP/1.")) return null
        val m = Regex("/([A-Za-z0-9]{32})/([A-Za-z0-9_-]{22,64})").matchEntire(p[1]) ?: return null
        return m.groupValues[1] to m.groupValues[2]
    }

    /** Compared without stopping at the first difference (the token in a direct link). */
    fun same(a: String, b: String): Boolean {
        if (a.length != b.length) return false
        var d = 0
        for (i in a.indices) d = d or (a[i].code xor b[i].code)
        return d == 0
    }

    /** The part of a file a Range header asks for. */
    sealed class Range {
        /** No Range, or one that isn't understood (more than one part, not bytes): the whole file, 200. */
        object Whole : Range()
        /** 206: from [start] to [end], both counted in. */
        data class Part(val start: Long, val end: Long) : Range() { val length get() = end - start + 1 }
        /** 416: nothing of the file is there. */
        object None : Range()
    }

    /** `bytes=a-b`, `bytes=a-` and `bytes=-n` of a file of [size] bytes. */
    fun range(header: String?, size: Long): Range {
        val h = header?.trim() ?: return Range.Whole
        if (size <= 0 || !h.startsWith("bytes=", ignoreCase = true)) return Range.Whole
        val spec = h.substring(6).trim()
        if (',' in spec) return Range.Whole
        val dash = spec.indexOf('-')
        if (dash < 0) return Range.Whole
        val a = spec.substring(0, dash).trim(); val b = spec.substring(dash + 1).trim()
        if (a.isEmpty()) {                               // the last n bytes
            val n = b.toLongOrNull() ?: return Range.Whole
            if (n <= 0) return Range.None
            return Range.Part(maxOf(0, size - n), size - 1)
        }
        val start = a.toLongOrNull() ?: return Range.Whole
        if (start < 0) return Range.Whole
        if (start >= size) return Range.None
        val end = if (b.isEmpty()) size - 1 else (b.toLongOrNull() ?: return Range.Whole)
        if (end < start) return Range.Whole
        return Range.Part(start, minOf(end, size - 1))
    }

    // ------------------------------------------------------------------ the receiving side
    /** 10/8, 172.16/12 and 192.168/16, written as four numbers. */
    fun privateV4(host: String?): Boolean {
        val n = host?.split('.')?.map { it.toIntOrNull() ?: -1 } ?: return false
        if (n.size != 4 || n.any { it !in 0..255 } || host.any { !it.isDigit() && it != '.' }) return false
        return n[0] == 10 || (n[0] == 172 && n[1] in 16..31) || (n[0] == 192 && n[1] == 168)
    }

    /** A direct link this app will fetch for the lend [id]: plain http to a private IPv4 address and a port,
     *  `/<token>/<id>` and nothing more. Anything else isn't asked for at all. */
    fun directOk(url: String?, id: String): Boolean {
        val m = Regex("http://([0-9.]{7,15}):([0-9]{2,5})/[A-Za-z0-9]{32}/([A-Za-z0-9_-]{22,64})").matchEntire(url ?: return false) ?: return false
        return privateV4(m.groupValues[1]) && (m.groupValues[2].toIntOrNull() ?: 0) in 1024..65535 && m.groupValues[3] == id
    }
}
