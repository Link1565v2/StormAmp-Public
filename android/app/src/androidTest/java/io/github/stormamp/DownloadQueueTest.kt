package io.github.stormamp

import androidx.test.ext.junit.runners.AndroidJUnit4
import androidx.test.platform.app.InstrumentationRegistry
import org.json.JSONArray
import org.json.JSONObject
import org.junit.After
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Before
import org.junit.Test
import org.junit.runner.RunWith
import java.net.HttpURLConnection
import java.net.URL
import java.security.MessageDigest

/**
 * Downloads handed over a playlist at a time (Downloads.saveAll), against tests/dropper.py
 * on this PC's port 8770 (adb reverse tcp:8770 tcp:8770), which drops connections part way and
 * answers 503s on purpose: a dropped track carries on from where it stopped (or starts over if
 * the server can't), a passing error is tried again, a missing track isn't, one can be stopped
 * while it waits its turn or part way, and the foreground service comes and goes.
 */
@RunWith(AndroidJUnit4::class)
class DownloadQueueTest {
    private val ctx = InstrumentationRegistry.getInstrumentation().targetContext
    private val dropper = InstrumentationRegistry.getArguments().getString("dropper") ?: "http://127.0.0.1:8770"
    private val book = "abs-7001-li_book01"
    private val rks = listOf("5001", "5002", "5003", "5004", "5005", "5006", book)
    private val places get() = ctx.getSharedPreferences("bookplaces", android.content.Context.MODE_PRIVATE)
    private var oldBase = ""

    @Before fun setUp() {
        Server.init(ctx)
        oldBase = Server.base
        Server.base = dropper
        get("/_reset")
        rks.forEach { Downloads.delete(it) }
        places.edit().clear().commit()
    }

    @After fun cleanUp() {
        rks.forEach { Downloads.cancel(it); Downloads.delete(it) }
        places.edit().clear().commit()
        Server.base = oldBase
    }

    private fun get(path: String): String {
        val c = URL(dropper + path).openConnection() as HttpURLConnection
        try { return c.inputStream.bufferedReader().readText() } finally { c.disconnect() }
    }

    private fun waitFor(what: String, secs: Int = 120, ok: () -> Boolean) {
        val until = System.currentTimeMillis() + secs * 1000L
        while (!ok()) {
            if (System.currentTimeMillis() > until) throw AssertionError("timed out: $what")
            Thread.sleep(250)
        }
    }

    /** As offline.js does: wait for each in turn. */
    private fun result(rk: String, secs: Int = 180): String {
        var s = "running"
        waitFor("download of $rk", secs) { s = Downloads.status(rk); s != "running" }
        return s
    }

    private fun sha(rk: String): String =
        MessageDigest.getInstance("SHA-256").digest(Downloads.file(rk)!!.readBytes()).joinToString("") { "%02x".format(it) }

    private fun asked(rk: String): List<JSONObject> {
        val a = JSONArray(get("/_log"))
        return (0 until a.length()).map { a.getJSONObject(it) }.filter { it.optString("rk") == rk }
    }

    private fun serviceRunning(): Boolean {
        val am = ctx.getSystemService(android.app.ActivityManager::class.java)
        @Suppress("DEPRECATION")
        return am.getRunningServices(50).any { it.service.className == DownloadService::class.java.name && it.foreground }
    }

    @Test fun aWholePlaylistCarriesOnThroughDrops() {
        Downloads.saveAll(JSONArray(listOf("5001", "5002", "5003", "5004", "5006")).toString(), "original")
        waitFor("the foreground service", 10) { serviceRunning() }

        // dropped half way, with Range: carried on from there, and the file is whole
        val s1 = result("5001")
        assertTrue(s1, s1.startsWith("done:"))
        val want1 = JSONObject(get("/_sha/5001"))
        assertEquals(want1.getLong("size"), s1.removePrefix("done:").toLong())
        assertEquals(want1.getString("sha"), sha("5001"))
        val a1 = asked("5001")
        assertEquals(2, a1.size)
        assertTrue("carried on: ${a1[1]}", a1[1].optString("range").startsWith("bytes=") && a1[1].optInt("status") == 206)

        // dropped half way, no Range: started over, whole
        val s2 = result("5002")
        assertTrue(s2, s2.startsWith("done:"))
        assertEquals(JSONObject(get("/_sha/5002")).getString("sha"), sha("5002"))
        assertEquals(listOf(200, 200), asked("5002").map { it.optInt("status") })

        // 503 twice, then fine
        val s3 = result("5003")
        assertTrue(s3, s3.startsWith("done:"))
        assertEquals(JSONObject(get("/_sha/5003")).getString("sha"), sha("5003"))
        assertEquals(listOf(503, 503, 200), asked("5003").map { it.optInt("status") })

        // not there: asked once, failed, no file
        val s4 = result("5004")
        assertTrue(s4, s4.startsWith("error:Error:") && s4.contains("404"))
        assertEquals(1, asked("5004").size)
        assertNull(Downloads.file("5004"))

        val s6 = result("5006")
        assertTrue(s6, s6.startsWith("done:"))
        assertEquals("", Downloads.status("5006"))      // told once

        // all done: the service goes
        waitFor("the service to stop", 15) { !serviceRunning() }
        val sizes = JSONObject(Downloads.savedSizes())
        assertEquals(3_000_000L, sizes.getLong("5001"))
        assertTrue(JSONArray(Downloads.saved()).let { a -> (0 until a.length()).map { a.getString(it) } }.containsAll(listOf("5001", "5002", "5003", "5006")))
    }

    @Test fun stoppingPartWayAndWhileWaiting() {
        Downloads.saveAll(JSONArray(listOf("5005", "5006")).toString(), "original")
        Downloads.cancel("5006")                          // (waiting its turn)
        waitFor("5005 under way", 30) { asked("5005").any { it.optLong("sent") > 1_000_000 } }
        Downloads.cancel("5005")                          // (part way)
        val s5 = result("5005", 30)
        assertTrue(s5, s5.startsWith("error:AbortError"))
        assertNull(Downloads.file("5005"))
        val s6 = result("5006", 30)
        assertTrue(s6, s6.startsWith("error:AbortError"))
        assertNull(Downloads.file("5006"))
        assertTrue(asked("5006").isEmpty())
        waitFor("the service to stop", 15) { !serviceRunning() }

        // and asked for again afterwards: fetched
        Downloads.save("5006", "original")
        val again = result("5006")
        assertTrue(again, again.startsWith("done:"))
    }

    /** The page's one call for many (saveStatuses / cancelSaves): only those finished, each
     *  answered once; "" for one never asked for; and stopping many at once. */
    @Test fun manyAtOnce() {
        Downloads.saveAll(JSONArray(listOf("5001", "5005", "5006")).toString(), "original")
        val all = JSONArray(listOf("5001", "5005", "5006", "5003")).toString()
        val first = JSONObject(Downloads.statuses(all))
        assertEquals("", first.getString("5003"))                // (never asked for)
        assertFalse(first.has("5005") || first.has("5006"))     // (still running or waiting)
        waitFor("5001 done", 60) { Downloads.file("5001") != null }
        Downloads.cancelMany(JSONArray(listOf("5005", "5006")).toString())
        val got = mutableMapOf<String, String>()
        waitFor("all answered", 60) {
            val o = JSONObject(Downloads.statuses(JSONArray(listOf("5001", "5005", "5006").filter { it !in got }).toString()))
            o.keys().forEach { got[it] = o.getString(it) }
            got.size == 3
        }
        assertTrue(got["5001"]!!, got["5001"]!!.startsWith("done:"))
        assertTrue(got["5005"]!!, got["5005"]!!.startsWith("error:AbortError"))
        assertTrue(got["5006"]!!, got["5006"]!!.startsWith("error:AbortError"))
        assertEquals("", JSONObject(Downloads.statuses(JSONArray(listOf("5001")).toString())).getString("5001"))   // (told once)
        waitFor("the service to stop", 15) { !serviceRunning() }
    }

    /** The server out of reach for longer than all its tries would take (restarting, the PC off):
     *  it waits, saying so, without using them up, and carries on when it's back. */
    @Test fun waitsForTheServer() {
        if (android.os.Build.VERSION.SDK_INT >= 33)   // (so the notification shows)
            InstrumentationRegistry.getInstrumentation().uiAutomation
                .grantRuntimePermission(ctx.packageName, android.Manifest.permission.POST_NOTIFICATIONS)
        get("/_away/75")
        val started = System.currentTimeMillis()
        Downloads.saveAll(JSONArray(listOf("5006")).toString(), "original")
        waitFor("waiting for the server", 30) { Downloads.waitingForServer }
        val nm = ctx.getSystemService(android.app.NotificationManager::class.java)
        waitFor("the notification to say so", 10) {
            nm.activeNotifications.firstOrNull { it.id == 4721 }?.notification?.extras
                ?.getCharSequence(android.app.Notification.EXTRA_TEXT)?.toString()?.startsWith("Waiting for the server") == true
        }
        val s = result("5006", 150)
        assertTrue(s, s.startsWith("done:"))
        assertTrue("waited", System.currentTimeMillis() - started >= 70_000)
        assertFalse(Downloads.waitingForServer)
        assertEquals(JSONObject(get("/_sha/5006")).getString("sha"), sha("5006"))
        val a = asked("5006").map { it.opt("status").toString() }
        assertEquals("asked: $a", "200", a.last())
        assertTrue("not asked over and over while it was away: $a", a.count { it == "away" } <= 2)
        waitFor("the service to stop", 15) { !serviceRunning() }
    }

    /** Asked for again when it's already here (the page carrying on after a reload): not fetched. */
    @Test fun alreadyHereIsntFetchedAgain() {
        Downloads.save("5006", "original")
        val s = result("5006")
        assertTrue(s, s.startsWith("done:"))
        Downloads.save("5006", "original")
        assertEquals(s, Downloads.status("5006"))
        assertEquals(1, asked("5006").size)
    }

    /** An audiobook's file (a ratingKey with "-" in it): saved, resumed after a drop, found by name. */
    @Test fun anAudiobooksFile() {
        Downloads.saveAll(JSONArray(listOf(book)).toString(), "original")
        val s = result(book)
        assertTrue(s, s.startsWith("done:"))
        assertEquals(JSONObject(get("/_sha/$book")).getString("sha"), sha(book))
        assertEquals(listOf(200, 206), asked(book).map { it.optInt("status") })
        assertTrue(Downloads.file(book)!!.length() == 2_000_000L)
        assertNull(Downloads.file("../$book"))
    }

    private fun posts(): List<JSONObject> {
        val a = JSONArray(get("/_posts"))
        return (0 until a.length()).map { a.getJSONObject(it) }
    }

    /** Where they're up to in a book, while the server's out of reach: kept, then sent with when. */
    @Test fun bookPlacesKeptAndSent() {
        val e503 = runCatching { get("/_timeline/503"); Server.post("/api/timeline", JSONObject()) }.exceptionOrNull()!!
        assertTrue(BookPlaces.keepable(e503))
        get("/_timeline/drop")
        val drop = runCatching { Server.post("/api/timeline", JSONObject()) }.exceptionOrNull()!!
        assertTrue(drop.toString(), BookPlaces.keepable(drop))
        get("/_timeline/400")
        val e400 = runCatching { Server.post("/api/timeline", JSONObject()) }.exceptionOrNull()!!
        assertTrue(!BookPlaces.keepable(e400))
        get("/_timeline/401")                             // (signed out: kept, for when they're back)
        val e401 = runCatching { Server.post("/api/timeline", JSONObject()) }.exceptionOrNull()!!
        assertTrue(e401.toString(), e401 is SignInNeeded && BookPlaces.keepable(e401))
        get("/_reset")

        val before = System.currentTimeMillis()
        BookPlaces.keep(book, 60_000, 3_600_000)
        BookPlaces.keep(book, 90_000, 3_600_000)          // (the latest, only)
        BookPlaces.keep("5001", 1000, 2000)               // (not a book's: not kept)
        val j = JSONObject(BookPlaces.json())
        assertEquals(listOf(book), j.keys().asSequence().toList())
        assertEquals(90_000L, j.getJSONObject(book).getLong("time"))
        val was = j.getJSONObject(book).getLong("when")
        assertTrue(was >= before)

        get("/_timeline/503")                             // (still away: kept)
        BookPlaces.flush()
        assertEquals(1, posts().size)
        assertEquals(1, JSONObject(BookPlaces.json()).length())

        get("/_timeline/ok")
        BookPlaces.flush()
        val p = posts().last()
        assertEquals(book, p.getString("ratingKey"))
        assertEquals(90_000L, p.getLong("time"))
        assertEquals(was, p.getLong("when"))
        assertEquals("stopped", p.getString("state"))
        assertEquals(0, JSONObject(BookPlaces.json()).length())

        BookPlaces.keep(book, 5_000, 3_600_000)
        get("/_timeline/400")                             // (turned away: not kept)
        BookPlaces.flush()
        assertEquals(0, JSONObject(BookPlaces.json()).length())

        BookPlaces.keep(book, 5_000, 3_600_000)
        BookPlaces.forget(book)                           // (a live report got through since)
        assertEquals(0, JSONObject(BookPlaces.json()).length())
    }

    /** The notification's Stop: everything still to come stops, and the service goes. */
    @Test fun stopFromTheNotification() {
        if (android.os.Build.VERSION.SDK_INT >= 33)   // (so the notification shows)
            InstrumentationRegistry.getInstrumentation().uiAutomation
                .grantRuntimePermission(ctx.packageName, android.Manifest.permission.POST_NOTIFICATIONS)
        Downloads.saveAll(JSONArray(listOf("5005", "5006")).toString(), "original")
        waitFor("5005 under way", 30) { asked("5005").any { it.optLong("sent") > 1_000_000 } }
        val nm = ctx.getSystemService(android.app.NotificationManager::class.java)
        val note = nm.activeNotifications.firstOrNull { it.id == 4721 }?.notification
        assertEquals("Stop", note?.actions?.firstOrNull()?.title?.toString())
        note!!.actions[0].actionIntent.send()
        val s5 = result("5005", 30)
        assertTrue(s5, s5.startsWith("error:AbortError"))
        val s6 = result("5006", 30)
        assertTrue(s6, s6.startsWith("error:AbortError"))
        assertNull(Downloads.file("5005"))
        assertNull(Downloads.file("5006"))
        waitFor("the service to stop", 15) { !serviceRunning() }
    }
}
