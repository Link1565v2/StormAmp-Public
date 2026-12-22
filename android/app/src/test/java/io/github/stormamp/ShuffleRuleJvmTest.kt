package io.github.stormamp

import org.junit.Assert.assertEquals
import org.junit.Assert.assertTrue
import org.junit.Test

/**
 * ShuffleRule.kt (Android Auto and the watch) gives the same order and the same Play Favourite moves as
 * static/shuffle.js and shuffle_rule.py in every shared case: the cases tests/check_shuffle.py writes
 * (src/test/resources/shuffle-cases.json, the same as androidTest's ShuffleRuleCases) after checking those two agree.
 * A plain JVM test (audit 2026-11-27, M22): check_shuffle.py runs it, so an edit to ShuffleRule.kt alone can't pass
 * the checks unnoticed. ShuffleRuleTest (on a phone) still also checks Settings.of reading the prefs as org.json.
 * (org.json is only a stand-in in these tests: the file is read by the small reader at the end, and the settings
 * are made the way Settings.of makes them.)
 */
class ShuffleRuleJvmTest {
    @Suppress("UNCHECKED_CAST")
    private val all: Map<String, Any?> by lazy {
        val text = javaClass.classLoader!!.getResourceAsStream("shuffle-cases.json")!!.readBytes().toString(Charsets.UTF_8)
        Json(text).value() as Map<String, Any?>
    }
    private val lists: List<List<ShuffleRule.Item>> by lazy {
        list(all["lists"]).map { l -> list(l).map { x -> val t = list(x); ShuffleRule.Item(t[0] as String, (t[1] as String?) ?: "", num(t[2])) } }
    }

    @Test fun sameOrderAsTheWebScreensAndTheServer() {
        val cases = list(all["cases"])
        assertTrue("no cases", cases.size > 100)
        for ((n, x) in cases.withIndex()) {
            val c = obj(x)
            val want = list(c["want"]).map { num(it).toInt() }
            val got = ShuffleRule.order(lists[num(c["t"]).toInt()], settings(c["s"]), ShuffleRule.seeded(num(c["seed"]).toLong()),
                num(c["start"]).toInt(), num(c["now"]))
            assertEquals("case $n (${c["s"]}, seed ${c["seed"]})", want, got)
        }
    }

    @Test fun sameBumpAsTheWebScreensAndTheServer() {
        val bumps = list(all["bumps"])
        assertTrue("no bump cases", bumps.size > 100)
        for ((n, x) in bumps.withIndex()) {
            val c = obj(x)
            val got = ShuffleRule.bump(lists[num(c["t"]).toInt()], num(c["at"]).toInt(), settings(c["s"]))
            val what = "bump $n (${c["s"]}, at ${c["at"]})"
            if (c["want"] == null) { assertEquals(what, null, got); continue }
            val w = obj(c["want"])
            assertEquals(what, list(w["order"]).map { num(it).toInt() }, got?.order)
            assertEquals(what, num(w["at"]).toInt(), got?.at)
            assertEquals(what, list(w["moves"]).map { val m = list(it); num(m[0]).toInt() to num(m[1]).toInt() }, got?.moves)
        }
    }

    /** As ShuffleRule.Settings.of reads a playlist's entry in prefs "shuffle" (null or not an object: none). */
    private fun settings(v: Any?): ShuffleRule.Settings? {
        @Suppress("UNCHECKED_CAST") val o = v as? Map<String, Any?> ?: return null
        fun str(k: String) = (o[k] as? String)?.ifEmpty { null }
        @Suppress("UNCHECKED_CAST") fun map(k: String) = (o[k] as? Map<String, Any?>)?.mapValues { (it.value as? String) ?: "" } ?: emptyMap()
        return ShuffleRule.Settings(str("song"), str("artist"), map("songs"), map("artists"), str("recent"),
            o["artistAll"] == true, str("recentWithin"), o["recentFirst"] == true)
    }

    @Suppress("UNCHECKED_CAST") private fun obj(v: Any?) = v as Map<String, Any?>
    @Suppress("UNCHECKED_CAST") private fun list(v: Any?) = v as List<Any?>
    private fun num(v: Any?): Double = (v as Number?)?.toDouble() ?: 0.0

    /** Just enough JSON for the cases: objects, arrays, strings (simple escapes), numbers, true, false, null. */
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
                else -> { val a = p; if (c == '-') p++; while (p < t.length && (t[p].isDigit() || t[p] in ".eE+-")) p++; t.substring(a, p).toDouble() }
            }
        }
        fun str(): String {
            p++
            val b = StringBuilder()
            while (t[p] != '"') {
                if (t[p] == '\\') {
                    p++
                    when (val e = t[p]) {
                        'n' -> b.append('\n'); 't' -> b.append('\t'); 'r' -> b.append('\r'); 'b' -> b.append('\b'); 'f' -> b.append('\u000c')
                        'u' -> { b.append(t.substring(p + 1, p + 5).toInt(16).toChar()); p += 4 }
                        else -> b.append(e)
                    }
                } else b.append(t[p])
                p++
            }
            p++
            return b.toString()
        }
        fun ws() { while (p < t.length && t[p].isWhitespace()) p++ }
    }
}
