package io.github.stormamp

import org.junit.Assert.assertEquals
import org.junit.Assert.assertTrue
import org.junit.Test
import java.util.zip.GZIPInputStream

/**
 * QueueFill.kt gives what the web's static/queuefill.js gives (2026-11-25): the steps tests/check_queuefill.js
 * wrote down (queuefill-cases.json.gz: 11 queues, 7,000 steps of playing on, Repeat and Queue Size changing,
 * Shuffle on and off, Keep Playing's songs, songs added by hand) replayed here, checking the queue, its place, the time round being
 * put in, the marks and what fill() says after every one. A plain JVM test: no phone, no network
 * (gradlew testDebugUnitTest; check_queuefill.py runs it when Android Studio's Java is on this PC).
 * Every order a step uses is written in the case as [a, b] (k -> (a * k + b) % n), so nothing random has to match.
 * (org.json is only a stand-in in these tests, so the file is read by the small reader at the end.)
 */
class QueueFillTest {
    /** A playlist with a song in it twice (audit 2026-11-27, L25): as a whole list, twice each time round, as the web
     *  (player.js startQueue); a queue from elsewhere, once each (adoptQueue), as before. */
    @Test fun aSongTwiceInAList() {
        val list = listOf("a", "b", "a", "c")
        val (base, order) = QueueFill.adopt(list, list, { it }, asList = true)
        assertEquals(listOf("a", "b", "a", "c"), base)
        assertEquals(listOf(0, 1, 2, 3), order)
        // shuffled: the queue in another order, the list before shuffling known (each copy its own place)
        val (b2, o2) = QueueFill.adopt(list, listOf("c", "a", "b", "a"), { it }, asList = true)
        assertEquals(list, b2)
        assertEquals(listOf(3, 0, 1, 2), o2)
        // a song shuffled in more often than it's in the list (More Often), and one added by hand (not in the list)
        assertEquals(listOf(0, 2, 0, 1, 3), QueueFill.adopt(list, listOf("a", "a", "a", "b", "x", "c"), { it }, asList = true).second)
        // a queue from elsewhere: once each
        val (b3, o3) = QueueFill.adopt(list, list, { it }, asList = false)
        assertEquals(listOf("a", "b", "c"), b3)
        assertEquals(listOf(0, 1, 0, 2), o3)
        // songs with no key left out
        assertEquals(listOf("a", "b"), QueueFill.adopt(listOf("a", "", "b"), listOf("a", "", "b"), { it }, asList = true).first)
        // and filled on Repeat all from the whole list: "a" twice each time round
        val s = QueueFill.State(list.toMutableList(), 3, base, order, order.size)
        QueueFill.fill(s, "all", 50, 10, { x, y -> x == y }, { false }) { null }
        assertEquals(list + list, s.queue.take(8))
    }

    @Test fun sameAsTheWeb() {
        val text = GZIPInputStream(javaClass.classLoader!!.getResourceAsStream("queuefill-cases.json.gz")!!).readBytes().toString(Charsets.UTF_8)
        @Suppress("UNCHECKED_CAST") val cases = Json(text).value() as List<Map<String, Any?>>
        assertEquals(11, cases.size)
        var steps = 0
        for ((ci, c) in cases.withIndex()) {
            val n = int(c["n"]); val dup = int(c["dup"])
            val keys = (0 until n).map { "s" + (if (dup > 0) it % dup else it) }
            val st = obj(c["start"])
            val s = QueueFill.start(keys, spec(st["order"])?.let { affine(n, it) }, int(st["at"]), int(st["max"]), int(st["prev"]))
            check("case $ci start", s, obj(c["first"]), null)
            for ((si, x) in list(c["steps"]).withIndex()) {
                val step = obj(x)
                val queue = list(step["orders"]).map { affine(n, spec(it)!!) }.toMutableList()
                val next: (List<String>) -> List<Int>? = { if (queue.isEmpty()) null else queue.removeAt(0) }
                // (a song added by hand and marked so is written here with a "*" after its key: the same song as the list's,
                // told from it by the mark, as the app's are by `byHand` in their JSON)
                val same: (String, String) -> Boolean = { a, b -> a.trimEnd('*') == b.trimEnd('*') }
                val hand: (String) -> Boolean = { it.endsWith("*") }
                val repeat = step["repeat"] as String; val max = int(step["max"]); val prev = int(step["prev"])
                val r = when (step["op"]) {
                    "next" -> { s.i++; QueueFill.fill(s, repeat, max, prev, same, hand, next) }
                    "fill" -> QueueFill.fill(s, repeat, max, prev, same, hand, next)
                    "reshuffle" -> {
                        val o = spec(step["order"])?.let { affine(n, it) }
                        QueueFill.reshuffle(s, step["on"] == true, same, hand, o?.let { ord -> { _: List<String>, _: Int -> ord } })
                        QueueFill.fill(s, repeat, max, prev, same, hand, next)
                    }
                    "radio" -> {
                        assertEquals("case $ci step $si: Keep Playing's songs put in", int(step["added"]),
                            QueueFill.addRadio(s, list(step["keys"]).map { it as String }, max))
                        QueueFill.fill(s, repeat, max, prev, same, hand, next)
                    }
                    "add" -> {                               // (songs added by hand: Play Next / Add to Queue, 2026-11-27)
                        val mark = if (step["mark"] == true) "*" else ""
                        val add = list(step["keys"]).map { (it as String) + mark }; val at = int(step["at"])
                        s.queue.addAll(at, add)
                        s.passAt = s.passAt.map { if (it >= at) it + add.size else it }.toMutableList()
                        s.radioAt = s.radioAt?.let { if (it >= at) it + add.size else it }
                        QueueFill.fill(s, repeat, max, prev, same, hand, next)
                    }
                    else -> throw AssertionError("case $ci step $si: ${step["op"]}?")
                }
                check("case $ci step $si (${step["op"]}, repeat ${repeat}, $max/$prev)", s, obj(step["want"]), r)
                steps++
            }
        }
        assertEquals(7000, steps)
    }

    /** One of the list's own songs added by hand (the review of 27 Nov): Add to Queue of a song from a 2,000-song
     *  playlist, Queue Size 500, was cut straight back out, as only a song not in the list counted as added by hand. */
    @Test fun theListsOwnSongAddedByHandStays() {
        val base = (0 until 2000).map { "s$it" }
        val same: (String, String) -> Boolean = { a, b -> a.trimEnd('*') == b.trimEnd('*') }
        val hand: (String) -> Boolean = { it.endsWith("*") }
        for (n in listOf(5, 1500, 521)) {
            val s = QueueFill.start(base, null, 0, 500, 50)
            QueueFill.fill(s, "off", 500, 50, same, hand, null)
            repeat(20) { s.i++; QueueFill.fill(s, "off", 500, 50, same, hand, null) }
            s.queue.add("s$n*")
            QueueFill.fill(s, "off", 500, 50, same, hand, null)
            assertTrue("song $n added by hand stays in Up Next", s.queue.indexOf("s$n*") > s.i)
            assertEquals(500, QueueFill.left(s))
            val heard = mutableListOf(s.queue[s.i])
            while (s.i + 1 < s.queue.size) { s.i++; QueueFill.fill(s, "off", 500, 50, same, hand, null); heard.add(s.queue[s.i]) }
            assertEquals(1, heard.count { it == "s$n*" })
            assertEquals(base.drop(20), heard.filter { it != "s$n*" })
            // (and without the mark, as before: taken for the list's own)
            val u = QueueFill.start(base, null, 20, 500, 50)
            QueueFill.fill(u, "off", 500, 50, same, hand, null)
            u.queue.add("s$n")
            QueueFill.fill(u, "off", 500, 50, same, hand, null)
            assertEquals(base.subList(0, 521), u.queue.toList())
        }
        // Shuffle on: kept next, and the list's own copy still comes
        val s = QueueFill.start((0 until 50).map { "s$it" }, null, 0, 500, 50)
        s.queue.add("s7*")
        QueueFill.reshuffle(s, true, same, hand) { b, _ -> b.indices.reversed().toList() }
        QueueFill.fill(s, "off", 500, 50, same, hand, null)
        assertEquals("s7*", s.queue[1])
        assertEquals(51, s.queue.size)
        assertTrue(s.queue.drop(2).contains("s7"))
    }

    @Test fun sizesAsTheWeb() {
        assertEquals(QueueFill.Sizes(500, 50), QueueFill.sizes(null, null))
        assertEquals(QueueFill.Sizes(50, 500), QueueFill.sizes(5, 9999))
        assertEquals(QueueFill.Sizes(5000, 0), QueueFill.sizes(99999, -3))
        assertEquals(QueueFill.Sizes(60, 500), QueueFill.sizes(60, 500))   // (kept as well as Queue Size, not out of it)
    }

    @Test fun repeatingListLongerThanTheQueueNeverEmpties() {
        val base = (0 until 3000).map { "s$it" }
        val s = QueueFill.start(base, null, 0, 500, 50)
        val same: (String, String) -> Boolean = { a, b -> a == b }
        QueueFill.fill(s, "all", 500, 50, same, { false }, null)
        val played = mutableListOf(s.queue[s.i])
        repeat(10000) {
            assertTrue("Up Next ran out after ${played.size} songs", s.i + 1 < s.queue.size)
            s.i++; QueueFill.fill(s, "all", 500, 50, same, { false }, null)
            played.add(s.queue[s.i])
            // (500 to come again after every song, a skip too: skipping doesn't run it down)
            assertEquals("Up Next after ${played.size} songs", 500, QueueFill.left(s))
            assertTrue(s.i <= 50)
        }
        for ((k, t) in played.withIndex()) assertEquals(base[k % 3000], t)
    }

    // ---- as check_queuefill.js writes them
    private fun affine(n: Int, ab: List<Int>) = (0 until n).map { ((ab[0].toLong() * it + ab[1]) % n).toInt() }
    private fun fnv(s: String): Int { var h = 0x811c9dc5.toInt(); for (ch in s) { h = h xor ch.code; h *= 0x01000193 }; return h }
    private fun check(what: String, s: QueueFill.State<String>, w: Map<String, Any?>, r: QueueFill.Result?) {
        val q = obj(w["queue"]); val keys = s.queue.map { it.trimEnd('*') }
        assertEquals("$what: queue length", int(q["n"]), keys.size)
        assertEquals("$what: queue's first", list(q["head"]), keys.take(3))
        assertEquals("$what: queue's last", list(q["tail"]), keys.takeLast(3))
        assertEquals("$what: queue", int(q["hash"]), fnv(keys.joinToString(",")))
        assertEquals("$what: the ones marked as added by hand", int(q["hand"]), fnv(s.queue.indices.filter { s.queue[it].endsWith("*") }.joinToString(",")))
        assertEquals("$what: place", int(w["i"]), s.i)
        assertEquals("$what: time round's length", int(w["orderN"]), s.order.size)
        assertEquals("$what: time round's order", int(w["order"]), fnv(s.order.joinToString(",")))
        assertEquals("$what: put in", int(w["k"]), s.k)
        assertEquals("$what: times round marked", int(w["passN"]), s.passAt.size)
        assertEquals("$what: where they start", int(w["passAt"]), fnv(s.passAt.joinToString(",")))
        assertEquals("$what: Keep Playing's start", w["radioAt"]?.let { int(it) }, s.radioAt)
        val nums = QueueFill.nums(s.base, keys, { s.queue[it].endsWith("*") }, s.order, s.passAt, s.radioAt, s.ords)
        assertEquals("$what: the songs' numbers", int(w["nums"]), fnv(nums!!.joinToString(",")))
        val wr = w["result"]
        if (wr == null) return
        val rr = obj(wr)
        assertEquals("$what: result", QueueFill.Result(int(rr["cut"]), int(rr["kept"]), rr["changed"] == true, int(rr["room"]), rr["done"] == true), r)
    }
    private fun int(v: Any?) = (v as Number).toInt()
    @Suppress("UNCHECKED_CAST") private fun obj(v: Any?) = v as Map<String, Any?>
    @Suppress("UNCHECKED_CAST") private fun list(v: Any?) = v as List<Any?>
    private fun spec(v: Any?): List<Int>? = (v as List<*>?)?.map { int(it) }

    /** Just enough JSON for the cases: objects, arrays, plain strings, whole numbers, true, false, null. */
    private class Json(val t: String) {
        var p = 0
        fun value(): Any? {
            ws()
            return when (val c = t[p]) {
                '{' -> { p++; val m = LinkedHashMap<String, Any?>(); ws(); if (t[p] == '}') { p++; return m }
                    while (true) { ws(); val k = str(); ws(); p++; m[k] = value(); ws(); if (t[p++] == '}') return m } }
                '[' -> { p++; val a = ArrayList<Any?>(); ws(); if (t[p] == ']') { p++; return a }
                    while (true) { a.add(value()); ws(); if (t[p++] == ']') return a } }
                '"' -> str()
                't' -> { p += 4; true }
                'f' -> { p += 5; false }
                'n' -> { p += 4; null }
                else -> { val a = p; if (c == '-') p++; while (p < t.length && t[p].isDigit()) p++; t.substring(a, p).toLong() }
            }
        }
        fun str(): String { p++; val a = p; while (t[p] != '"') { if (t[p] == '\\') throw IllegalStateException("escapes"); p++ }; return t.substring(a, p++) }
        fun ws() { while (p < t.length && t[p].isWhitespace()) p++ }
    }
}
