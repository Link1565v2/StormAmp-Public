package io.github.stormamp

import android.content.Context
import androidx.test.ext.junit.runners.AndroidJUnit4
import androidx.test.platform.app.InstrumentationRegistry
import org.junit.After
import org.junit.Assert.assertEquals
import org.junit.Assert.assertTrue
import org.junit.Before
import org.junit.Test
import org.junit.runner.RunWith

/** The app's settings moved from the file's old name to its new one (Server.moveSettings), on files of its own. */
@RunWith(AndroidJUnit4::class)
class SettingsMoveTest {
    private val ctx = InstrumentationRegistry.getInstrumentation().targetContext
    private fun prefs(n: String) = ctx.getSharedPreferences(n, Context.MODE_PRIVATE)

    @Before @After fun clear() { ctx.deleteSharedPreferences("move-old"); ctx.deleteSharedPreferences("move-new") }

    @Test fun everythingComesAcrossOnce() {
        prefs("move-old").edit().putString("server", "https://music.example.com").putString("device", "abc").putBoolean("b", true)
            .putInt("i", 3).putLong("l", 4L).putFloat("f", 1.5f).putStringSet("s", setOf("x", "y")).commit()
        val was = prefs("move-old").all.toMap()
        Server.moveSettings(ctx, "move-old", "move-new")
        assertEquals("all of it, as it was", was, prefs("move-new").all)
        assertTrue("the old file is gone", prefs("move-old").all.isEmpty())
        prefs("move-new").edit().putString("server", "https://other.example.com").commit()
        Server.moveSettings(ctx, "move-old", "move-new")
        assertEquals("again: nothing changes", "https://other.example.com", prefs("move-new").getString("server", null))
    }

    @Test fun newerSettingsAreKept() {
        prefs("move-old").edit().putString("server", "https://old.example.com").putString("home", "http://192.168.1.10:8765").commit()
        prefs("move-new").edit().putString("server", "https://new.example.com").commit()
        Server.moveSettings(ctx, "move-old", "move-new")
        assertEquals("https://new.example.com", prefs("move-new").getString("server", null))
        assertEquals("http://192.168.1.10:8765", prefs("move-new").getString("home", null))
    }
}
