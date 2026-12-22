package io.github.stormamp

import androidx.test.ext.junit.runners.AndroidJUnit4
import org.json.JSONObject
import org.junit.Assert.assertEquals
import org.junit.Assert.assertTrue
import org.junit.Test
import org.junit.runner.RunWith

/**
 * A playlist's Shuffle Settings: ShuffleRule.kt (Android Auto and the watch) gives the same order as
 * static/shuffle.js and shuffle_rule.py in every shared case (ShuffleRuleCases, written by
 * tests/check_shuffle.py, which checks those two agree), with the same seeded numbers. Needs no server.
 */
@RunWith(AndroidJUnit4::class)
class ShuffleRuleTest {
    @Test
    fun sameOrderAsTheWebScreensAndTheServer() {
        val all = JSONObject(ShuffleRuleCases.JSON)
        val lists = all.getJSONArray("lists").let { ls ->
            (0 until ls.length()).map { n ->
                val l = ls.getJSONArray(n)
                (0 until l.length()).map { k ->
                    val t = l.getJSONArray(k)
                    ShuffleRule.Item(t.optString(0), if (t.isNull(1)) "" else t.optString(1), if (t.isNull(2)) 0.0 else t.optDouble(2))
                }
            }
        }
        val cases = all.getJSONArray("cases")
        assertTrue("no cases", cases.length() > 100)
        for (n in 0 until cases.length()) {
            val c = cases.getJSONObject(n)
            val s = if (c.isNull("s")) null else ShuffleRule.Settings.of(c.getJSONObject("s"))
            val want = c.getJSONArray("want").let { w -> (0 until w.length()).map { w.getInt(it) } }
            val got = ShuffleRule.order(lists[c.getInt("t")], s, ShuffleRule.seeded(c.getLong("seed")), c.getInt("start"), c.getDouble("now"))
            assertEquals("case $n (${c.opt("s")}, seed ${c.getLong("seed")})", want, got)
        }
    }

    /** Play Favourite with the favourite already playing: ShuffleRule.bump moves the same songs as shuffle.js
     *  and shuffle_rule.py in every shared case (null: no change), and its moves make its order. */
    @Test
    fun sameBumpAsTheWebScreensAndTheServer() {
        val all = JSONObject(ShuffleRuleCases.JSON)
        val lists = all.getJSONArray("lists")
        val bumps = all.getJSONArray("bumps")
        assertTrue("no bump cases", bumps.length() > 100)
        for (n in 0 until bumps.length()) {
            val c = bumps.getJSONObject(n)
            val l = lists.getJSONArray(c.getInt("t"))
            val q = (0 until l.length()).map { k ->
                val t = l.getJSONArray(k)
                ShuffleRule.Item(t.optString(0), if (t.isNull(1)) "" else t.optString(1), if (t.isNull(2)) 0.0 else t.optDouble(2))
            }
            val s = if (c.isNull("s")) null else ShuffleRule.Settings.of(c.getJSONObject("s"))
            val got = ShuffleRule.bump(q, c.getInt("at"), s)
            val what = "bump $n (${c.opt("s")}, at ${c.getInt("at")})"
            if (c.isNull("want")) { assertEquals(what, null, got); continue }
            val w = c.getJSONObject("want")
            val order = w.getJSONArray("order").let { o -> (0 until o.length()).map { o.getInt(it) } }
            val moves = w.getJSONArray("moves").let { m -> (0 until m.length()).map { m.getJSONArray(it).getInt(0) to m.getJSONArray(it).getInt(1) } }
            assertEquals(what, order, got?.order)
            assertEquals(what, w.getInt("at"), got?.at)
            assertEquals(what, moves, got?.moves)
        }
    }

    @Test
    fun aFavouriteSongIsFirst() {
        val list = (0 until 20).map { ShuffleRule.Item("${1000 + it}", "Artist ${it % 4}", 0.0) }
        val s = ShuffleRule.Settings(song = "1005", artist = "Artist 1")
        repeat(200) { assertEquals(5, ShuffleRule.order(list, s)[0]) }
    }
}
