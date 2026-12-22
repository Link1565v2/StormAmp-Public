package io.github.stormamp

import org.json.JSONObject
import kotlin.math.floor
import kotlin.math.sqrt

/**
 * A playlist's Shuffle Settings (20 Nov 2026): the order it plays in when it's started shuffled, here
 * for Android Auto and the watch (PlaybackService). The same rule as static/shuffle.js (the web screens
 * and the TV) and shuffle_rule.py (the server), line for line: shuffle.js says what the settings are
 * and how the order is made. tests/check_shuffle.py checks the three give the same answers, and
 * ShuffleRuleTest runs the same cases here.
 *
 * Settings, from the person's prefs ("shuffle", by playlist id): song (a ratingKey: first), artist
 * (one of theirs first, with no Favourite Song), artistAll (all of theirs before the rest), songs / artists ({ratingKey or name: level}), recent
 * ("library" | "playlist" | null), recentWithin (d7 d30 d90 d365: added in the last so many days; n10 n25
 * n50 n100: the newest so many), recentFirst (the newest first). Levels: more (2 a pass), much (4), less (1, later), never (0).
 */
object ShuffleRule {
    private val COUNT = mapOf("more" to 2, "much" to 4, "less" to 1, "never" to 0)
    /** Which songs count as new (recentWithin): added in the last so many days, or the newest so many. */
    private val WITHIN_DAYS = mapOf("d7" to 7, "d30" to 30, "d90" to 90, "d365" to 365)
    private val WITHIN_COUNT = mapOf("n10" to 10, "n25" to 25, "n50" to 50, "n100" to 100)

    class Item(val key: String, val artist: String, val addedAt: Double)

    class Settings(
        val song: String? = null, val artist: String? = null,
        val songs: Map<String, String> = emptyMap(), val artists: Map<String, String> = emptyMap(),
        val recent: String? = null, val artistAll: Boolean = false,
        val recentWithin: String? = null, val recentFirst: Boolean = false,
    ) {
        val empty get() = song.isNullOrEmpty() && artist.isNullOrEmpty() && recent.isNullOrEmpty() && songs.isEmpty() && artists.isEmpty()

        companion object {
            /** From a playlist's entry in prefs "shuffle" (null or not an object: none). */
            fun of(o: JSONObject?): Settings? {
                if (o == null) return null
                fun str(k: String) = if (o.isNull(k)) null else o.optString(k).ifEmpty { null }
                fun map(k: String): Map<String, String> = o.optJSONObject(k)?.let { m ->
                    m.keys().asSequence().associateWith { m.optString(it) }
                } ?: emptyMap()
                return Settings(str("song"), str("artist"), map("songs"), map("artists"), str("recent"),
                    o.opt("artistAll") == true, str("recentWithin"), o.opt("recentFirst") == true)
            }
        }
    }

    // (what's trimmed off a name's ends: the same set in shuffle.js and shuffle_rule.py, written out, as each
    // language's own trim differed - a tag starting with a byte-order mark: audit 2026-12-11, 34)
    private const val TRIM = "\t\n\u000b\u000c\r \u001c\u001d\u001e\u001f\u0085\u00a0\u1680\u2000\u2001\u2002\u2003\u2004" +
        "\u2005\u2006\u2007\u2008\u2009\u200a\u2028\u2029\u202f\u205f\u3000\ufeff"
    fun norm(s: String?) = (s ?: "").trim { it in TRIM }.lowercase()

    fun item(t: Track) = Item(t.rk, t.artist, t.json.optDouble("addedAt", 0.0).let { if (it.isNaN()) 0.0 else it })

    /** A track's level: its own, else its artist's, else "". */
    fun level(t: Item, s: Settings): String {
        s.songs[t.key]?.let { if (it in COUNT) return it }
        val arts = HashMap<String, String>()
        for ((n, v) in s.artists) if (v in COUNT) arts[norm(n)] = v
        return arts[norm(t.artist)] ?: ""
    }

    private fun <T> fisherYates(a: List<T>, rand: () -> Double): List<T> {
        val b = a.toMutableList()
        for (i in b.size - 1 downTo 1) {
            val j = floor(rand() * (i + 1)).toInt()
            val x = b[i]; b[i] = b[j]; b[j] = x
        }
        return b
    }

    /** The playing order, as indexes into tracks (a song played More Often comes up more than once). */
    fun order(tracks: List<Item>, s: Settings?, rand: () -> Double = { kotlin.random.Random.nextDouble() }, start: Int = -1,
              now: Double = System.currentTimeMillis() / 1000.0): List<Int> {
        val n = tracks.size
        if (n == 0) return emptyList()
        if (s == null || s.empty) {                       // (as before: a random song first, the rest shuffled)
            val at = if (start in 0 until n) start else floor(rand() * n).toInt()
            return listOf(at) + fisherYates((0 until n).filter { it != at }, rand)
        }
        val lv = tracks.map { level(it, s) }.toMutableList()
        val c = lv.map { if (it.isEmpty()) 1 else COUNT.getValue(it) }.toMutableList()
        if (c.sum() == 0) for (i in 0 until n) { lv[i] = ""; c[i] = 1 }   // (every song Never: the levels don't count)
        // Recently Added First (as shuffle.js): the new ones newest first (fresh), places scaled 0.25 up to 1
        val f = DoubleArray(n) { 1.0 }
        var fresh: List<Int> = emptyList()
        if (s.recent == "library" || s.recent == "playlist") {
            val by = if (s.recent == "library")
                (0 until n).sortedWith(compareByDescending<Int> { tracks[it].addedAt }.thenByDescending { it })
            else (n - 1 downTo 0).toList()
            val days = WITHIN_DAYS[s.recentWithin]; val count = WITHIN_COUNT[s.recentWithin]
            fresh = when {
                days != null && s.recent == "library" -> by.filter { tracks[it].addedAt >= now - days * 86400.0 }
                count != null -> by.take(count)
                else -> by
            }
            if (fresh.size == n) { if (n > 1) for ((k, i) in by.withIndex()) f[i] = 0.25 + 0.75 * (k.toDouble() / (n - 1)) }
            else for ((k, i) in fresh.withIndex()) f[i] = 0.25 + 0.75 * (k.toDouble() / fresh.size)
        }
        var first = if (start in 0 until n) start else -1
        if (first < 0 && !s.song.isNullOrEmpty()) first = tracks.indexOfFirst { it.key == s.song }
        if (first < 0 && s.recentFirst) first = fresh.firstOrNull { c[it] > 0 } ?: -1
        if (first < 0 && !s.artist.isNullOrEmpty()) {
            val fa = norm(s.artist)
            val theirs = (0 until n).filter { norm(tracks[it].artist) == fa }
            val mine = theirs.filter { c[it] > 0 }.ifEmpty { theirs }
            if (mine.isNotEmpty()) first = mine[floor(rand() * mine.size).toInt()]
        }
        // All Their Songs First: everyone else's after the Favourite Artist's
        val fa = if (!s.artist.isNullOrEmpty() && s.artistAll) norm(s.artist) else null
        val after = IntArray(n) { if (fa != null && norm(tracks[it].artist) != fa) 1 else 0 }
        class Place(val i: Int, val key: Double, val seq: Int)
        val items = ArrayList<Place>()
        var seq = 0
        for (i in 0 until n) for (j in 0 until c[i]) {
            if (i == first && j == 0) continue
            val u = rand()
            val place = if (lv[i] == "less") sqrt(u) else (j + u) / c[i]
            items.add(Place(i, place * f[i] + after[i], seq++))
        }
        items.sortWith(compareBy<Place> { it.key }.thenBy { it.seq })
        val out = ArrayList<Int>()
        if (first >= 0) out.add(first)
        items.forEach { out.add(it.i) }
        for (k in 1 until out.size) {                // (never the same song twice in a row: as shuffle.js)
            if (out[k] != out[k - 1]) continue
            val x = out[k]
            val j = (k + 1 until out.size).firstOrNull { out[it] != x }
            if (j != null) { out[k] = out[j]; out[j] = x; continue }
            out.removeAt(k)
            val p = (1..out.size).firstOrNull { out[it - 1] != x && (it == out.size || out[it] != x) } ?: k
            out.add(p, x)
        }
        return out
    }

    /** The tracks in that order (copies of a song played more than once are the same Track). */
    fun shuffled(list: List<Track>, s: Settings?): List<Track> = order(list.map { item(it) }, s).map { list[it] }

    /** ★ Play Favourite with the favourite already playing (22 Nov 2026, the user): its Favourite Song bumped
     *  to now playing, the rest pushed down, then one of the Favourite Artist's straight after it (or to now
     *  playing, with no Favourite Song). As shuffle.js bump(), line for line: null for no change, else the new
     *  order (indexes into queue), where the one playing now is in it, and the moves that make it (taken out
     *  at the first, put in at the second, in turn: as Player.moveMediaItem). */
    class Bump(val order: List<Int>, val at: Int, val moves: List<Pair<Int, Int>>)

    fun bump(queue: List<Item>, at: Int, s: Settings?): Bump? {
        val n = queue.size
        if (s == null || n == 0 || at !in 0 until n || (s.song.isNullOrEmpty() && s.artist.isNullOrEmpty())) return null
        val out = (0 until n).toMutableList()
        val moves = ArrayList<Pair<Int, Int>>()
        var cur = at
        fun find(from: Int, skip: Int, ok: (Item) -> Boolean): Int {
            for (k in 0 until n) { val p = (from + k) % n; if (p != skip && ok(queue[out[p]])) return p }
            return -1
        }
        fun move(p: Int, to: Int) { out.add(to, out.removeAt(p)); moves.add(p to to) }
        fun isSong(t: Item) = t.key == s.song
        if (!s.song.isNullOrEmpty() && !isSong(queue[out[cur]])) {
            val p = find(cur + 1, cur, ::isSong)
            if (p >= 0) { val to = if (p < cur) cur - 1 else cur; move(p, to); cur = to }
        }
        if (!s.artist.isNullOrEmpty()) {
            val fa = norm(s.artist)
            val here = !s.song.isNullOrEmpty() && isSong(queue[out[cur]])
            val slot = if (here) cur + 1 else cur
            fun theirs(t: Item) = norm(t.artist) == fa
            if (!(slot < n && theirs(queue[out[slot]]))) {
                val skip = if (here) cur else -1
                var q = find(slot % n, skip) { theirs(it) && level(it, s) != "never" }
                if (q < 0) q = find(slot % n, skip, ::theirs)
                if (q >= 0) {
                    val dest = if (q < slot) slot - 1 else slot
                    if (!here) cur = dest else if (q < cur) cur--
                    move(q, dest)
                }
            }
        }
        return if (moves.isEmpty()) null else Bump(out, cur, moves)
    }

    /** mulberry32, as shuffle.js has it: the same numbers in JavaScript, Python and here (for the tests). */
    fun seeded(seed: Long): () -> Double {
        var a = seed.toInt()
        return {
            a += 0x6D2B79F5
            var t = a
            t = (t xor (t ushr 15)) * (t or 1)
            t = t xor (t + (t xor (t ushr 7)) * (t or 61))
            ((t xor (t ushr 14)).toLong() and 0xFFFFFFFFL).toDouble() / 4294967296.0
        }
    }
}
