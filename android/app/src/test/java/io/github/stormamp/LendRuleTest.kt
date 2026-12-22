package io.github.stormamp

import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Test

/** LendRule (5 Dec 2026, Play Phone Songs On Other Devices): which way a lent song may go, what may leave the
 *  phone, and the little server's reading of a request. */
class LendRuleTest {
    private val id = "AbCdEfGhIjKlMnOpQrStUv-_"          // 24 url-safe characters
    private val token = "0123456789abcdefghijABCDEFGHIJ01"  // 32

    // ---- direct / via / left out: every setting x what the other device can do x network x Wi-Fi
    @Test fun offNeverLends() {
        for (caps in listOf(emptyList(), listOf("lent-direct"), listOf("lent", "lent-direct")))
            for (net in listOf("aaaa1111", "bbbb2222", "", null))
                for (wifi in listOf(true, false))
                    for (mode in listOf("off", null, "", "nonsense", "DIRECT")) {
                        val r = LendRule.route(mode, caps, net, "aaaa1111", wifi)
                        assertTrue("$mode $caps $net $wifi", r.out)
                        assertFalse(r.direct); assertFalse(r.via)
                    }
    }

    @Test fun everyCombination() {
        for (mode in listOf("direct", "both"))
            for (cap in listOf(true, false))
                for (same in listOf(true, false))
                    for (wifi in listOf(true, false)) {
                        val r = LendRule.route(mode, if (cap) listOf("lent", "x", "lent-direct") else listOf("x", "lent"), if (same) "aaaa1111" else "bbbb2222", "aaaa1111", wifi)
                        val direct = cap && same && wifi
                        val what = "$mode cap=$cap same=$same wifi=$wifi"
                        assertEquals(what, direct, r.direct)
                        assertEquals(what, mode == "both", r.via)
                        // "direct" with no direct way: left out; "both": through the server only
                        assertEquals(what, mode == "direct" && !direct, r.out)
                    }
    }

    // ---- review 5 Dec 2026, M7: only to a player that says it understands lent songs ("lent")
    @Test fun aPlayerThatDoesNotSayLentIsLentNothing() {
        for (mode in listOf("direct", "both"))
            for (caps in listOf(emptyList(), listOf("lent-direct"), listOf("x"), listOf("Lent"), listOf("lent "), listOf("lent-direct", "lentx")))
                for (same in listOf(true, false))
                    for (wifi in listOf(true, false)) {
                        val r = LendRule.route(mode, caps, if (same) "aaaa1111" else "bbbb2222", "aaaa1111", wifi)
                        val what = "$mode $caps same=$same wifi=$wifi"
                        assertTrue(what, r.out); assertFalse(what, r.direct); assertFalse(what, r.via)
                        assertTrue(what, r.old)                    // (so it can be said why)
                    }
        // with it: as before, and not "old"
        val both = LendRule.route("both", listOf("lent"), "bbbb2222", "aaaa1111", true)
        assertTrue(both.via); assertFalse(both.direct); assertFalse(both.old)
        val direct = LendRule.route("direct", listOf("lent", "lent-direct"), "aaaa1111", "aaaa1111", true)
        assertTrue(direct.direct); assertFalse(direct.via); assertFalse(direct.old)
        // Only Directly with no direct way is left out for that, not for being old
        val none = LendRule.route("direct", listOf("lent"), "aaaa1111", "aaaa1111", true)
        assertTrue(none.out); assertFalse(none.old)
        // Off and a Chromecast: left out as ever, nothing to update
        assertFalse(LendRule.route("off", emptyList(), "aaaa1111", "aaaa1111", true).old)
        assertFalse(LendRule.route("both", emptyList(), "aaaa1111", "aaaa1111", true, cast = true).old)
        assertEquals("the other device needs updating or reloading first", LendRule.WHY_OLD)
    }

    // ---- review 5 Dec 2026, M9: which files may be lent
    @Test fun aPhoneSongsOwnId() {
        assertEquals(123L, LendRule.songId("lcl_123", "lcl_"))
        assertEquals(0L, LendRule.songId("lcl_0", "lcl_"))
        for (bad in listOf("lcl_", "lcl_12a", "lcl_-1", "lcl_1/2", "lcl_ 1", "lcd_5", "123", "", "lcl_1234567890123456789", "lcl_١٢"))
            assertNull(bad, LendRule.songId(bad, "lcl_"))
    }

    @Test fun onlyFilesInsideAChosenFolder() {
        assertTrue(LendRule.under("primary:Music", "primary:Music/a.mp3"))
        assertTrue(LendRule.under("primary:Music", "primary:Music/Album/01 x.flac"))
        assertTrue(LendRule.under("primary:", "primary:a.mp3"))
        assertTrue(LendRule.under("1234-ABCD:", "1234-ABCD:Music/a.mp3"))
        // the folder itself, a neighbour with the same start, another drive, or out by way of ".."
        assertFalse(LendRule.under("primary:Music", "primary:Music"))
        assertFalse(LendRule.under("primary:Music", "primary:Music/"))
        assertFalse(LendRule.under("primary:Music", "primary:Music2/a.mp3"))
        assertFalse(LendRule.under("primary:Music", "primary:DCIM/a.jpg"))
        assertFalse(LendRule.under("primary:Music", "1234-ABCD:Music/a.mp3"))
        assertFalse(LendRule.under("primary:Music", "primary:Music/../DCIM/a.jpg"))
        assertFalse(LendRule.under("primary:", "primary:"))
        assertFalse(LendRule.under("primary:", "1234-ABCD:a.mp3"))
        assertFalse(LendRule.under("primary:", "primary:../x"))
        assertFalse(LendRule.under("", "primary:a.mp3")); assertFalse(LendRule.under("Music", "Music/a.mp3"))
    }

    @Test fun onlySoundFromAChosenFolder() {
        for (ok in listOf("audio/mpeg", "audio/flac", "audio/mp4", "AUDIO/ogg", "application/ogg", "application/x-flac"))
            assertTrue(ok, LendRule.audioType(ok))
        for (bad in listOf(null, "", "image/jpeg", "video/mp4", "application/pdf", "application/octet-stream", "text/plain", "audio"))
            assertFalse("$bad", LendRule.audioType(bad))
    }

    @Test fun anUnknownNetworkNeverMatches() {
        val caps = listOf("lent", "lent-direct")
        assertFalse(LendRule.route("direct", caps, "", "", true).direct)
        assertFalse(LendRule.route("direct", caps, null, null, true).direct)
        assertFalse(LendRule.route("both", caps, "aaaa1111", null, true).direct)
        assertFalse(LendRule.route("both", caps, null, "aaaa1111", true).direct)
        assertTrue(LendRule.route("both", caps, null, null, true).via)
        assertTrue(LendRule.route("direct", caps, "", "", true).out)
    }

    @Test fun aChromecastTakesNeither() {
        assertTrue(LendRule.route("both", listOf("lent", "lent-direct"), "aaaa1111", "aaaa1111", true, cast = true).out)
        assertTrue(LendRule.route("direct", listOf("lent", "lent-direct"), "aaaa1111", "aaaa1111", true, cast = true).out)
    }

    @Test fun modeNames() {
        assertEquals("off", LendRule.mode(null)); assertEquals("off", LendRule.mode("on"))
        assertEquals("direct", LendRule.mode("direct")); assertEquals("both", LendRule.mode("both"))
    }

    // ---- the backstop: what may leave the phone in a "play this"
    @Test fun onlyALentSongOfThisPhonesPasses() {
        assertTrue(LendRule.passes("lent:$id", id, hasUri = false, hasLart = false, known = true))
        // the phone's own key, under any id
        assertFalse(LendRule.passes("lcl_123", id, false, false, true))
        assertFalse(LendRule.passes("lcd_4", id, false, false, true))
        assertFalse(LendRule.passes("123", id, false, false, true))
        assertFalse(LendRule.passes("", id, false, false, true))
        // the key and the id must be the same lend
        assertFalse(LendRule.passes("lent:${id}x", id, false, false, true))
        assertFalse(LendRule.passes("lent:", "", false, false, true))
        assertFalse(LendRule.passes("lent:$id", null, false, false, true))
        // a file's address or a cover id: never
        assertFalse(LendRule.passes("lent:$id", id, hasUri = true, hasLart = false, known = true))
        assertFalse(LendRule.passes("lent:$id", id, hasUri = false, hasLart = true, known = true))
        // not a lend this phone has made (the setting Off, or lending ended)
        assertFalse(LendRule.passes("lent:$id", id, false, false, known = false))
        // an id the server wouldn't take: too short, or with a path in it
        assertFalse(LendRule.passes("lent:short", "short", false, false, true))
        assertFalse(LendRule.passes("lent:../../etc/passwd-0123456789", "../../etc/passwd-0123456789", false, false, true))
    }

    @Test fun ids() {
        assertTrue(LendRule.okId(id)); assertTrue(LendRule.okId("a".repeat(22))); assertTrue(LendRule.okId("a".repeat(64)))
        assertFalse(LendRule.okId("a".repeat(21))); assertFalse(LendRule.okId("a".repeat(65)))
        assertFalse(LendRule.okId(null)); assertFalse(LendRule.okId("a".repeat(21) + "/")); assertFalse(LendRule.okId("a".repeat(21) + " "))
    }

    @Test fun whereToStartWhenSomeAreLeftOut() {
        fun at(kept: List<Boolean>, i: Int) = LendRule.place(kept, i).let { it.index to it.startKept }
        val t = true; val f = false
        assertEquals(2 to true, at(listOf(t, t, t), 2))             // nothing left out: as it was
        assertEquals(1 to true, at(listOf(f, t, t), 2))             // one before it left out: it moves up
        assertEquals(1 to false, at(listOf(t, f, t), 1))            // it was left out itself: the next, from its start
        assertEquals(0 to false, at(listOf(t, f, f), 2))            // ...or the last one kept, when there's none after
        assertEquals(0 to true, at(listOf(f, f, t), 2))
        assertEquals(-1 to false, at(listOf(f, f), 0))              // nothing to send
        assertEquals(-1 to false, at(emptyList(), 0))
        assertEquals(0 to false, at(listOf(t, t), -3))              // (a start out of range)
        assertEquals(1 to false, at(listOf(t, t), 9))
    }

    // ---- the little server
    @Test fun onlyGetOfATokenAndAnId() {
        assertEquals(token to id, LendRule.path("GET /$token/$id HTTP/1.1"))
        assertEquals(token to id, LendRule.path("HEAD /$token/$id HTTP/1.0"))
        assertNull(LendRule.path("POST /$token/$id HTTP/1.1"))
        assertNull(LendRule.path("GET / HTTP/1.1"))
        assertNull(LendRule.path("GET /$token HTTP/1.1"))
        assertNull(LendRule.path("GET /$token/ HTTP/1.1"))
        assertNull(LendRule.path("GET /$token/$id/ HTTP/1.1"))
        assertNull(LendRule.path("GET /$token/$id?x=1 HTTP/1.1"))
        assertNull(LendRule.path("GET /$token/../$id HTTP/1.1"))
        assertNull(LendRule.path("GET /short/$id HTTP/1.1"))
        assertNull(LendRule.path("GET http://x/$token/$id HTTP/1.1"))
        assertNull(LendRule.path("GET /$token/$id"))
        assertNull(LendRule.path(""))
        assertTrue(LendRule.same(token, token))
        assertFalse(LendRule.same(token, token.dropLast(1) + "2"))
        assertFalse(LendRule.same(token, token.dropLast(1)))
    }

    @Test fun ranges() {
        val whole = LendRule.Range.Whole; val none = LendRule.Range.None
        fun part(a: Long, b: Long) = LendRule.Range.Part(a, b)
        assertEquals(whole, LendRule.range(null, 1000))
        assertEquals(part(0, 999), LendRule.range("bytes=0-", 1000))
        assertEquals(part(0, 0), LendRule.range("bytes=0-0", 1000))
        assertEquals(part(100, 199), LendRule.range("bytes=100-199", 1000))
        assertEquals(100L, part(100, 199).length)
        assertEquals(part(500, 999), LendRule.range("bytes=500-", 1000))
        assertEquals(part(500, 999), LendRule.range(" Bytes=500-5000 ", 1000))   // past the end: to the end
        assertEquals(part(900, 999), LendRule.range("bytes=-100", 1000))          // the last 100
        assertEquals(part(0, 999), LendRule.range("bytes=-5000", 1000))
        assertEquals(part(999, 999), LendRule.range("bytes=999-", 1000))
        assertEquals(none, LendRule.range("bytes=1000-", 1000))                   // nothing there: 416
        assertEquals(none, LendRule.range("bytes=5000-6000", 1000))
        assertEquals(none, LendRule.range("bytes=-0", 1000))
        // not understood: the whole file
        assertEquals(whole, LendRule.range("bytes=0-99,200-299", 1000))
        assertEquals(whole, LendRule.range("items=0-5", 1000))
        assertEquals(whole, LendRule.range("bytes=abc-", 1000))
        assertEquals(whole, LendRule.range("bytes=5-2", 1000))
        assertEquals(whole, LendRule.range("bytes=", 1000))
        assertEquals(whole, LendRule.range("bytes=0-", 0))                         // (a length that isn't known)
        assertEquals(whole, LendRule.range("bytes=0-", -1))
    }

    // ---- the receiving side: which direct links are fetched at all
    @Test fun directLinks() {
        assertTrue(LendRule.directOk("http://192.168.1.23:41873/$token/$id", id))
        assertTrue(LendRule.directOk("http://10.0.0.5:5000/$token/$id", id))
        assertTrue(LendRule.directOk("http://172.20.1.1:40000/$token/$id", id))
        assertFalse(LendRule.directOk(null, id))
        assertFalse(LendRule.directOk("https://192.168.1.23:41873/$token/$id", id))
        assertFalse(LendRule.directOk("http://8.8.8.8:41873/$token/$id", id))           // not a home address
        assertFalse(LendRule.directOk("http://172.32.0.1:41873/$token/$id", id))
        assertFalse(LendRule.directOk("http://music.example.com:41873/$token/$id", id))
        assertFalse(LendRule.directOk("http://192.168.1.23/$token/$id", id))            // no port
        assertFalse(LendRule.directOk("http://192.168.1.23:80/$token/$id", id))
        assertFalse(LendRule.directOk("http://192.168.1.23:41873/$token/${id}x", id))   // another lend's
        assertFalse(LendRule.directOk("http://192.168.1.23:41873/$token/$id?x=1", id))
        assertFalse(LendRule.directOk("http://192.168.1.23:41873/api/stream/1", id))
        assertFalse(LendRule.directOk("http://user@192.168.1.23:41873/$token/$id", id))
        assertTrue(LendRule.privateV4("192.168.0.1")); assertFalse(LendRule.privateV4("192.168.0")); assertFalse(LendRule.privateV4("100.64.0.1"))
        assertFalse(LendRule.privateV4("127.0.0.1")); assertFalse(LendRule.privateV4(null)); assertFalse(LendRule.privateV4("10.0.0.256"))
    }
}
