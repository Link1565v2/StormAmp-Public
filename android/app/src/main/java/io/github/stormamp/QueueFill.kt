package io.github.stormamp

/**
 * The queue keeps itself filled (25 Nov 2026): the same rule as static/queuefill.js (the web screens,
 * the iPhone, the Windows app and the TV), written again for this app's own player ([Hub]), which
 * Android Auto, the watch and the lock screen drive with the screens closed. See queuefill.js for what
 * it does; tests/check_queuefill.py runs the same cases through both (QueueFillTest, a plain JVM test).
 *
 * Up Next is only a list here: nothing is downloaded for it (Tracks Ahead does that, [Hub.fetchAhead]).
 *
 * A queue: [queue] the songs in it, [i] the one playing, [base] the list it was started from, in its own
 * order, [order] and [k] the time round being put in (indexes into base, how many are in already),
 * [passAt] where in the queue each later time round starts, [radioAt] where Keep Playing's songs start,
 * [ords] the order each time round in the queue went in (null: as the list is; one more than passAt), for [nums].
 */
object QueueFill {
    const val MAX_LEAST = 50; const val MAX_MOST = 5000; const val MAX_NORMAL = 500
    const val PREV_LEAST = 0; const val PREV_MOST = 500; const val PREV_NORMAL = 50

    class State<T>(
        val queue: MutableList<T>, var i: Int, var base: List<T>,
        var order: List<Int>, var k: Int,
        var passAt: MutableList<Int> = mutableListOf(), var radioAt: Int? = null,
        var ords: MutableList<List<Int>?>? = null,
    )
    /** [cut] from the front; [kept] of what was left after that, still in front of the ones put in. */
    data class Result(val cut: Int, val kept: Int, val changed: Boolean, val room: Int, val done: Boolean)
    data class Sizes(val max: Int, val prev: Int)

    fun sizes(max: Int?, prev: Int?): Sizes {
        val m = (max ?: MAX_NORMAL).coerceIn(MAX_LEAST, MAX_MOST)
        val p = (prev ?: PREV_NORMAL).coerceIn(PREV_LEAST, PREV_MOST)
        return Sizes(m, p)
    }
    private fun straight(n: Int) = (0 until n).toList()
    private fun clean(order: List<Int>?, n: Int) = order?.filter { it in 0 until n } ?: emptyList()

    /** A new queue: base in [order] (null: as it is), the song at order[at] playing. Only `max` after it now. */
    fun <T> start(base: List<T>, order: List<Int>?, at: Int, max: Int?, prev: Int?): State<T> {
        val z = sizes(max, prev)
        val ord = if (order != null) clean(order, base.size) else straight(base.size)
        val a0 = at.coerceIn(0, maxOf(0, ord.size - 1))
        val a = maxOf(0, a0 - z.prev); val b = minOf(ord.size, a0 + 1 + z.max)
        return State((a until b).map { base[ord[it]] }.toMutableList(), a0 - a, base.toList(), ord, b, ords = mutableListOf(if (order != null) ord else null))
    }

    /** Keep it filled; [same]: the same song (by its key). [hand]: a song added by hand (Play Next, Add to Queue: the
     *  screens and [Hub.addTracks] mark each `byHand`), never taken for the list's own even when the list has that
     *  song too - the review of 27 Nov, see queuefill.js. [nextOrder]: the order of the next time round (null: as it is). */
    /** How many songs Up Next holds still to come: Queue Size; on Repeat all, never more than the list once round
     *  (14 Dec 2026: a 25-song list shows 25 to come, not 500; one song, 1). Songs added by hand still to come are
     *  as well as those. The same as queuefill.js ahead(). */
    private fun <T> ahead(s: State<T>, repeat: String, max: Int, hand: (T) -> Boolean): Int {
        var n = s.base.size
        if (repeat != "all" || n == 0 || n >= max) return max
        for (j in s.i + 1 until s.queue.size) if (hand(s.queue[j])) n++
        return minOf(max, n)
    }

    fun <T> fill(s: State<T>, repeat: String, max: Int?, prev: Int?, same: (T, T) -> Boolean, hand: (T) -> Boolean,
                 nextOrder: ((List<T>) -> List<Int>?)?): Result {
        val z = sizes(max, prev); val q = s.queue
        var changed = false; var cut = 0
        val ords = ordsOf(s); s.ords = ords
        // (a short list on Repeat all: no more played ones kept than the rest of the list, 20 Dec 2026: queuefill.js)
        val keep = if (repeat == "all" && s.base.isNotEmpty() && s.base.size < z.max) minOf(z.prev, s.base.size - 1) else z.prev
        if (s.i > keep) {
            cut = s.i - keep
            q.subList(0, cut).clear(); s.i -= cut; changed = true
            val had = s.passAt.size
            s.passAt = s.passAt.map { it - cut }.filter { it > 0 }.toMutableList()
            ords.subList(0, had - s.passAt.size).clear()
            s.radioAt = s.radioAt?.let { maxOf(0, it - cut) }
        }
        var kept0 = q.size
        val cap = s.i + 1 + ahead(s, repeat, z.max, hand)   // (the longest the queue is now: `max` still to come, or less)
        fun cutTo(n: Int) { if (n < q.size) { q.subList(n, q.size).clear(); changed = true }; if (n < kept0) kept0 = n }
        val base = s.base
        if (q.size > cap) {                       // (Queue Size made smaller)
            val lastAt = s.passAt.lastOrNull() ?: 0
            val gone = maxOf(0, minOf(q.size, s.radioAt ?: q.size) - cap)
            // (cut through an earlier time round: the rest of that one goes in again first, then the next time round)
            val tail = ArrayList<Int>()
            if (gone > 0 && lastAt >= cap) {
                var end = q.size
                for (m in s.passAt) if (m >= cap && m < end) end = m
                s.radioAt?.let { if (it >= cap && it < end) end = it }
                for (j in cap until end) { val at = base.indexOfFirst { same(it, q[j]) }; if (at >= 0) tail.add(at) }
            }
            if (gone > 0 && lastAt < cap) {
                // (the list's own songs give way from its end, never one added by hand - marked so, or a song not in the
                // list - which stays even past Queue Size: Add to Queue's was cut straight back out, audit 2026-11-27. See queuefill.js.)
                val stop = maxOf(s.i, lastAt); val end = s.radioAt?.let { minOf(it, q.size) } ?: q.size
                var took = 0; var j = end - 1
                while (j > stop && took < gone) {
                    if (hand(q[j])) { j--; continue }
                    if (s.k > 0 && same(q[j], base[s.order[s.k - 1]])) s.k--
                    else if (base.indexOfFirst { same(it, q[j]) } < 0) { j--; continue }
                    q.removeAt(j); took++; changed = true
                    if (j < kept0) kept0 = j
                    j--
                }
                s.radioAt = s.radioAt?.let { it - took }
                cutTo(maxOf(cap, end - took))
            } else {
                cutTo(cap)
                if (gone > 0) { s.order = tail; s.k = 0 }
            }
            trimMarks(s)
        }
        val later = s.passAt.indexOfFirst { it > s.i }
        if (repeat == "all" && base.isNotEmpty()) {
            s.radioAt?.let { ra ->
                val r = maxOf(ra, s.i + 1)
                if (r < q.size) { cutTo(r); trimMarks(s) }
                s.radioAt = null
            }
            var guard = 0
            while (q.size < cap && guard++ < 10000) {
                if (s.k >= s.order.size) {
                    val given = clean(nextOrder?.invoke(base), base.size)
                    val ord = given.ifEmpty { straight(base.size) }.toMutableList()
                    val last = q.lastOrNull()
                    if (ord.size > 1 && last != null && same(base[ord[0]], last)) {
                        for (j in 1 until ord.size) if (!same(base[ord[j]], last)) { val x = ord[0]; ord[0] = ord[j]; ord[j] = x; break }
                    }
                    s.order = ord; s.k = 0
                    s.passAt.add(q.size); ords.add(if (given.isEmpty()) null else ord)
                }
                val take = minOf(s.order.size - s.k, cap - q.size)
                for (j in 0 until take) q.add(base[s.order[s.k + j]])
                s.k += take; changed = true
            }
        } else {
            if (repeat == "off" && later >= 0) {
                cutTo(s.passAt[later]); s.passAt = s.passAt.subList(0, later).toMutableList(); ords.subList(later + 1, ords.size).clear()
                s.order = emptyList(); s.k = 0; changed = true
                if (s.radioAt != null && s.radioAt!! >= q.size) s.radioAt = null
            }
            if (s.radioAt == null) {
                val t = minOf(s.order.size - s.k, cap - q.size)
                for (j in 0 until t) q.add(base[s.order[s.k + j]])
                if (t > 0) { s.k += t; changed = true }
            }
        }
        return Result(cut, minOf(kept0, q.size), changed, maxOf(0, cap - q.size), s.k >= s.order.size)
    }

    private fun <T> trimMarks(s: State<T>) {
        val n = s.queue.size
        s.passAt = s.passAt.filter { it < n }.toMutableList()
        s.ords?.let { if (it.size > s.passAt.size + 1) it.subList(s.passAt.size + 1, it.size).clear() }
        if (s.radioAt != null && s.radioAt!! >= n) s.radioAt = null
    }

    /** Keep Playing's songs at the end: how many went in. */
    fun <T> addRadio(s: State<T>, tracks: List<T>, max: Int?): Int {
        val room = room(s, max)
        if (room <= 0 || tracks.isEmpty()) return 0
        if (s.radioAt == null) s.radioAt = s.queue.size
        val add = tracks.take(room)
        s.queue.addAll(add)
        return add.size
    }

    /** Shuffle on or off with a list to go by (see queuefill.js reshuffle). False: no list. */
    fun <T> reshuffle(s: State<T>, on: Boolean, same: (T, T) -> Boolean, hand: (T) -> Boolean, order: ((List<T>, Int) -> List<Int>?)?): Boolean {
        val base = s.base
        if (base.isEmpty() || s.queue.isEmpty()) return false
        val cur = s.queue[s.i]
        var at = -1
        for (j in minOf(s.k, s.order.size) - 1 downTo 0) if (same(base[s.order[j]], cur)) { at = s.order[j]; break }
        if (at < 0) at = base.indexOfFirst { same(it, cur) }
        val ord: MutableList<Int>
        if (on) {
            ord = clean(order?.invoke(base, at), base.size).ifEmpty { straight(base.size) }.toMutableList()
            if (at >= 0 && ord[0] != at) { val w = ord.indexOf(at); if (w > 0) { ord.removeAt(w); ord.add(0, at) } }
        } else ord = straight(base.size).toMutableList()
        // (songs added by hand - marked so, or not in the list - still to come: kept, next after the song playing - audit 2026-11-27)
        val upto = s.radioAt?.let { minOf(it, s.queue.size) } ?: s.queue.size
        val mine = (s.i + 1 until upto).map { s.queue[it] }.filter { t -> hand(t) || base.indexOfFirst { same(it, t) } < 0 }
        s.queue.subList(s.i + 1, s.queue.size).clear()
        s.queue.addAll(mine)
        val ords = ordsOf(s); val keep = s.passAt.filter { it <= s.i }
        s.ords = (ords.take(keep.size) + listOf<List<Int>?>(if (on) ord else null)).toMutableList()
        s.passAt = keep.toMutableList(); s.radioAt = null
        s.order = ord; s.k = if (at < 0) 0 else if (on) 1 else at + 1
        return true
    }

    /** The orders of the times round in the queue, one for each (queuefill.js ordsOf). */
    private fun <T> ordsOf(s: State<T>): MutableList<List<Int>?> {
        val n = s.passAt.size + 1
        s.ords?.let { if (it.size == n) return it }
        val out = MutableList<List<Int>?>(n) { null }
        if (s.base.isNotEmpty() && s.order.size >= s.base.size) out[n - 1] = s.order
        return out
    }

    /** Each song's number on the screens: its place in the list the queue was started from, the same whatever Repeat is
     *  (queuefill.js nums, 20 Dec 2026). 0: none (added by hand, or Keep Playing's). Null: no list to go by.
     *  [baseKeys], [keys]: the songs' keys, the list's and the queue's ("" none). */
    fun nums(baseKeys: List<String>, keys: List<String>, hand: (Int) -> Boolean, order: List<Int>, passAt: List<Int>,
             radioAt: Int?, ordsHad: MutableList<List<Int>?>?): IntArray? {
        if (baseKeys.isEmpty()) return null
        val ords = ordsOf(State(mutableListOf(), 0, baseKeys, order, 0, passAt.toMutableList(), radioAt, ordsHad))
        val out = IntArray(keys.size); var kept: HashMap<String, MutableList<Int>>? = null
        val listEnd = radioAt ?: keys.size
        for ((j, ord) in ords.withIndex()) {
            var at = if (ord == null) kept else null
            if (at == null) {
                at = HashMap()
                for (k in 0 until (ord?.size ?: baseKeys.size)) { val x = baseKeys[ord?.get(k) ?: k]; if (x.isNotEmpty()) at.getOrPut(x) { ArrayList(1) }.add(k + 1) }
                if (ord == null) kept = at
            }
            val a = if (j > 0) passAt[j - 1] else 0; val b = if (j < passAt.size) passAt[j] else keys.size
            val rows = ArrayList<Pair<Int, List<Int>>>(); var first = -1
            for (k in a until b) {
                val w = if (k < listEnd && !hand(k)) at[keys[k]] else null
                if (w != null) { if (first < 0 && w.size == 1) first = rows.size; rows.add(k to w) }
            }
            if (first < 0) first = 0
            for (r in first until rows.size) {
                val last = if (r > first) out[rows[r - 1].first] else 0
                out[rows[r].first] = rows[r].second.firstOrNull { it > last } ?: rows[r].second.first()
            }
            for (r in first - 1 downTo 0) {
                val next = out[rows[r + 1].first]
                out[rows[r].first] = rows[r].second.lastOrNull { it < next } ?: rows[r].second.last()
            }
        }
        return out
    }

    /** The list a queue already in the player goes round, and the time round it's on, as (base, order): from [src] (its
     *  order before shuffling if that's known, else the queue itself) and [items], the queue. [asList]: the queue is the
     *  whole list it was started from (a playlist, an album, a mix), so a song in it twice is in each time round twice,
     *  as the web's [start] has it (player.js startQueue); else (a queue from elsewhere: Continue, Bring Here, one kept
     *  on the phone) its songs once each, as the web's adoptQueue. A song with no key is left out; one in the queue
     *  that isn't in the list (added by hand) isn't in the order. (Audit 2026-11-27, L25: it was always once each.)
     *  The caller gives [src] with no song marked as added by hand ([Hub] takes the marks off): the list's are its own. */
    fun <T> adopt(src: List<T>, items: List<T>, key: (T) -> String, asList: Boolean): Pair<List<T>, List<Int>> {
        val base = ArrayList<T>(); val at = HashMap<String, MutableList<Int>>()
        for (j in src) {
            val k = key(j)
            if (k.isEmpty()) continue
            val have = at.getOrPut(k) { mutableListOf() }
            if (asList || have.isEmpty()) { have.add(base.size); base.add(j) }
        }
        // (each copy in the queue its own place in the list, in turn; a song shuffled in more often than it's in the
        // list, as More Often does, goes round those places again)
        val seen = HashMap<String, Int>()
        val order = items.mapNotNull { j ->
            val k = key(j)
            val ix = at[k] ?: return@mapNotNull null
            val n = seen.getOrDefault(k, 0); seen[k] = n + 1
            ix[n % ix.size]
        }
        return base to order
    }

    fun <T> left(s: State<T>) = maxOf(0, s.queue.size - s.i - 1)
    /** How many more would fit in Up Next (Keep Playing asks this). */
    fun <T> room(s: State<T>, max: Int?) = maxOf(0, sizes(max, 0).max - left(s))
}
