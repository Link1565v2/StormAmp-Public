package io.github.stormamp

import android.app.NotificationChannel
import android.app.NotificationManager
import android.app.PendingIntent
import android.content.BroadcastReceiver
import android.content.Context
import android.content.Intent
import android.content.pm.PackageInstaller
import android.os.Build
import android.os.Handler
import android.os.Looper
import android.os.SystemClock
import android.util.Log
import androidx.core.app.NotificationCompat
import androidx.core.content.pm.PackageInfoCompat
import java.io.File
import java.security.MessageDigest

/**
 * The app updating itself from the StormAmp server (app.py /api/app/android: the APK that
 * `gradlew publishApk` put there).
 *
 * - When the screens open (at most every few hours), it asks the server for the newest
 *   version; a newer one ("available": the page asks "Download now?", unless Settings'
 *   "Update on mobile data" is off and it's on mobile data: then it waits for Wi-Fi) is
 *   downloaded when the person says so (download), checked against the server's size and
 *   SHA-256, and kept.
 * - It's installed when the app goes into the background with nothing playing (nor
 *   controlling another player, nor casting): installing closes the app, so never mid-song.
 * - On a phone (2026-12-01) it's handed to Android's own installer screen, and the person says
 *   yes ([viaInstaller]: Android Auto dropped StormAmp after updates it installed itself). From
 *   the background, a notification opens that screen.
 * - On a TV, Android installs it with no question when StormAmp installed the version there now
 *   itself (Android 12 and later). Otherwise (the first update after installing the APK by
 *   hand, or when Android wants to ask anyway) a notification says the update's ready, and
 *   tapping it shows Android's Update screen.
 * - Once Android's question has been put to the person (audit 2026-11-30, 13), Settings says
 *   "Installing…" for a couple of minutes: they may have said yes, and it's going in. If nothing
 *   has come of it by then and Android still has it waiting for them, Settings says the update's
 *   ready again, with "confirm" set, and Install Now shows Android's Update screen for the install
 *   it already has. The question is never put again by itself for the same install (on a TV it
 *   came back every time the app came to the front, over an install already going in), Android is
 *   never handed a second copy while one is waiting, and one that couldn't be written whole is
 *   taken back from it.
 */
object Updater {
    private const val TAG = "StormAmpUpdate"
    private const val EVERY_MS = 6 * 3600_000L
    private const val CHANNEL = "updates"
    private const val NOTE_ID = 7001
    const val ACTION_STATUS = "io.github.stormamp.UPDATE_STATUS"

    @Volatile private var lastCheck = 0L
    @Volatile private var busy = false
    /** The screens are showing (MainActivity started). */
    @Volatile var foreground = false
    /** On a TV (MainActivity.tv): its page has no "Download now?" or "Install now?", so a newer
     *  version is fetched at once and installed while the screens are open (Android asks). */
    @Volatile var auto = false
    /** Settings' "Check for updates" (MainActivity: to the page's ppeUpdate). */
    @Volatile var onStatus: ((String) -> Unit)? = null
    @Volatile private var last = "idle"; @Volatile private var lastName = ""; @Volatile private var lastError = ""
    /** The update notification was tapped (UpdateCheck): the page asks now, even after a Later,
     *  until it has (the page's updateAskDone). */
    @Volatile var asked = false
    /** Android's question (its Update screen) for the install it has that's waiting for the person's yes.
     *  Kept so that install is shown again rather than another made. It goes with the app's process:
     *  after that the waiting install is let go and made afresh ([install]). */
    @Volatile private var ask: Intent? = null
    /** Which install the question was last put to the person for (its number; -1: none), and when
     *  (SystemClock.elapsedRealtime). */
    @Volatile private var shownFor = -1
    @Volatile private var shownAt = 0L
    /** An install is being handed to Android just now (a second press meanwhile does nothing). */
    private val handing = java.util.concurrent.atomic.AtomicBoolean()

    /** Where updating is at, for Settings: {installed, state (idle, checking, current,
     *  available, downloading, wifi, ready, installing, error), name (the new version), error,
     *  confirm (only ever with "ready": Android's question was put to the person a while ago, nothing
     *  came of it, and Android still has that install waiting for their yes; Install Now shows the
     *  question again)}. UpdateRule.shown says which. */
    fun info(c: Context): String {
        val app = c.applicationContext
        val asking = waiting(app) != null
        val s = UpdateRule.shown(last, ready(app) != null, asking,
            if (asking && shownFor == session(app)) SystemClock.elapsedRealtime() - shownAt else null) { stillWaiting(app) }
        val readyName = prefs(app).getString("readyName", "") ?: ""
        return org.json.JSONObject()
            .put("installed", app.packageManager.getPackageInfo(app.packageName, 0).versionName ?: "")
            .put("state", s.state)
            .put("name", if (s.state == "ready" || asking) readyName else lastName)
            .put("error", lastError)
            .put("asked", asked)
            // (the state is "ready" whenever this is set, so a page that doesn't know "confirm" still
            // offers Install Now)
            .put("confirm", s.confirm).toString()
    }
    private fun session(app: Context) = prefs(app).getInt("session", -1)
    /** Does Android still have the install made last, waiting for the person and not getting on with it?
     *  From what it says of the install (PackageInstaller.SessionInfo, there on every Android this runs on):
     *  still listed, and not "active" - Android's word for one it's working on, which one waiting for a
     *  yes isn't. */
    private fun stillWaiting(app: Context): Boolean {
        val info = runCatching { app.packageManager.packageInstaller.getSessionInfo(session(app)) }.getOrNull()
        return UpdateRule.stillWaiting(listed = info != null, active = info?.isActive == true)
    }
    private fun tell(c: Context, state: String, name: String = "", error: String = "") {
        last = state; lastName = name; lastError = error
        onStatus?.invoke(info(c))
    }

    private fun dir(c: Context) = File(c.filesDir, "update").apply { mkdirs() }
    private fun prefs(c: Context) = c.getSharedPreferences("update", Context.MODE_PRIVATE)
    fun installed(c: Context): Long =
        PackageInfoCompat.getLongVersionCode(c.packageManager.getPackageInfo(c.packageName, 0))

    /** Settings' "Update on mobile data" (on unless turned off): else updates wait for Wi-Fi. */
    fun mobile(c: Context) = prefs(c).getBoolean("mobile", true)
    fun setMobile(c: Context, on: Boolean) {
        val was = mobile(c)
        prefs(c).edit().putBoolean("mobile", on).apply()
        if (on && !was) check(c, force = true)          // (one may be waiting for Wi-Fi)
    }

    /** The update downloaded and checked, waiting to be installed (its file), or null. */
    private fun ready(c: Context): File? {
        val v = prefs(c).getLong("ready", 0)
        val f = File(dir(c), "StormAmp-$v.apk")
        return if (v > installed(c) && f.isFile) f else null
    }

    /** MainActivity.onStart: look for a newer version, now and then (`force`: now, from
     *  Settings' Check for updates). One found is only downloaded with `fetch` (download). */
    fun check(c: Context, force: Boolean = false, fetch: Boolean = false) {
        val app = c.applicationContext
        if (busy) { onStatus?.invoke(info(app)); return }
        if (Server.base.isEmpty()) return
        if (auto && foreground && !force && ready(app) != null) { tvInstall(app); return }   // (each time it's opened)
        if (!force && SystemClock.elapsedRealtime() - lastCheck < EVERY_MS && lastCheck != 0L) return
        busy = true
        tell(app, "checking")
        Hub.io.execute {
            try {
                lastCheck = SystemClock.elapsedRealtime()
                val have = installed(app)
                val r = Server.getObject("/api/app/android")
                val v = r.optLong("versionCode", 0)
                val name = r.optString("versionName")
                // (old ones, or installed. audit 4 Dec, 37: the installed version's own too - it's the server's
                // newest until the next release, so by its name alone it was kept all that time)
                dir(app).listFiles()?.forEach { if (UpdateRule.stale(it.name, v, have)) it.delete() }
                if (v <= have) { tell(app, "current"); return@execute }
                if (ready(app) != null) { tell(app, "ready"); if (auto && foreground) tvInstall(app); return@execute }
                if (Server.metered() && !mobile(app)) {
                    Log.i(TAG, "$v is out: waiting for Wi-Fi to fetch it"); lastCheck = 0; tell(app, "wifi", name); return@execute
                }
                if (!fetch && !auto) { Log.i(TAG, "$v is out: asking"); tell(app, "available", name); return@execute }
                tell(app, "downloading", name)
                val f = File(dir(app), "StormAmp-$v.apk")
                val part = File(dir(app), "StormAmp-$v.part")
                Server.download("/api/app/android.apk?v=$v", part)
                val sum = MessageDigest.getInstance("SHA-256").let { md ->
                    part.inputStream().use { s -> val b = ByteArray(65536); while (true) { val n = s.read(b); if (n < 0) break; md.update(b, 0, n) } }
                    md.digest().joinToString("") { "%02x".format(it) }
                }
                if (part.length() != r.optLong("size") || !sum.equals(r.optString("sha256"), ignoreCase = true)) {
                    part.delete(); throw java.io.IOException("the download didn't match the server's copy")
                }
                part.renameTo(f)
                prefs(app).edit().putLong("ready", v).putString("readyName", r.optString("versionName")).apply()
                Log.i(TAG, "$v (${r.optString("versionName")}) downloaded: installs when the app's in the background, not playing")
                tell(app, "ready")
                if (auto && foreground) tvInstall(app)
                else if (!foreground) Hub.withPlayer { installIfIdle(app) }
            } catch (e: Exception) {
                Log.w(TAG, "No update: ${e.message}")
                tell(app, "error", error = if (e is SignInNeeded) "Sign in first" else e.message ?: "no connection")
            } finally {
                busy = false
            }
        }
    }

    /** The page's "Download now?" (or Settings' Download): fetch the newer version. */
    fun download(c: Context) = check(c, force = true, fetch = true)

    /** Nothing that installing (which closes the app) would cut off. Main thread. */
    private fun idle(): Boolean {
        val p = Hub.player
        val playing = p != null && (p.isPlaying || (p.playWhenReady && p.playbackState != androidx.media3.common.Player.STATE_IDLE
            && p.playbackState != androidx.media3.common.Player.STATE_ENDED))
        return !playing && Controlling.id == null && !CastLink.casting()
    }

    /** MainActivity.onStop (and once downloaded with the app in the background): install
     *  the waiting update if nothing's playing. Main thread. */
    fun installIfIdle(c: Context) {
        val app = c.applicationContext
        if (ready(app) == null || foreground || !idle()) return
        val v = prefs(app).getLong("ready", 0)
        if (prefs(app).getLong("tried", 0) == v && System.currentTimeMillis() - prefs(app).getLong("triedAt", 0) < 3600_000L) return
        install(app, byPerson = false)
    }

    /** On a TV, once downloaded, and again each time the app comes to the front with one
     *  waiting: install now, while the screens are open so Android's question shows. (The
     *  first time, Android sends you to Settings to allow installing, which cancels that
     *  try: coming back from there tries again.) */
    private fun tvInstall(app: Context) {
        if (last == "installing") return
        // (its question has been put for this install already: not again by itself, each time the app
        // comes to the front - closing Android's screen with a yes brought the app to the front too, and
        // the question came back over an install that was going in)
        if (waiting(app) != null && !UpdateRule.putAgain(byPerson = false, shownForThis = shownFor == session(app))) return
        tell(app, "installing", prefs(app).getString("readyName", "") ?: "")   // (the TV page says so: tv.js ppeUpdate)
        Handler(Looper.getMainLooper()).postDelayed({ install(app, byPerson = false) }, 8000)   // (time to read it before the app closes)
    }

    /** Settings' "Install now": the app closes and comes back as the new version's (once
     *  Android, and maybe Play Protect, have had their say). */
    fun installNow(c: Context) = install(c.applicationContext, byPerson = true)

    /** The install Android has that's waiting for the person's yes, if it's still there and is the
     *  version that's ready: its question. */
    private fun waiting(app: Context): Intent? {
        val q = ask ?: return null
        val p = prefs(app)
        val id = p.getInt("session", -1)
        val there = id >= 0 && p.getLong("sessionV", 0) == p.getLong("ready", 0) &&
            runCatching { app.packageManager.packageInstaller.getSessionInfo(id) }.getOrNull() != null
        if (!there) ask = null
        return if (there) q else null
    }

    /** Android's Update screen, when the app's showing; else (Android won't show it from the
     *  background) a notification that opens it. Settings then says "Installing…" for a while
     *  (UpdateRule.GRACE_MS: a yes, and it's going in), and if nothing has come of it by then and
     *  Android still has it waiting, "ready" with "confirm" - told to the page then too. It used to
     *  stay on "Installing…", with Check greyed, until the next check hours later. */
    private fun showAsk(app: Context, q: Intent) {
        if (!(foreground && runCatching { app.startActivity(q) }.isSuccess)) notifyReady(app, q)
        shownFor = session(app); shownAt = SystemClock.elapsedRealtime()
        // (a TV's page says "installing" out loud each time it's told, and was told a moment ago: tvInstall)
        if (!(auto && last == "installing")) tell(app, "installing", prefs(app).getString("readyName", "") ?: "")
        Handler(Looper.getMainLooper()).postDelayed({ onStatus?.invoke(info(app)) }, UpdateRule.GRACE_MS + 1000)
    }

    /** `byPerson`: they pressed Install Now, as against the app trying by itself (left with nothing
     *  playing, or a TV's app coming to the front). */
    private fun install(app: Context, byPerson: Boolean) {
        val f = ready(app) ?: return
        val v = prefs(app).getLong("ready", 0)
        prefs(app).edit().putLong("tried", v).putLong("triedAt", System.currentTimeMillis()).apply()
        if (!auto) { viaInstaller(app, f, v, byPerson); return }
        // (Android has this version already and is waiting for a yes: its question again, not another
        // copy handed over - it was a new one about every hour, each left waiting. And only when it
        // hasn't been put for this install yet, or the person asks: never again by itself.)
        waiting(app)?.let { q ->
            if (UpdateRule.putAgain(byPerson, shownForThis = shownFor == session(app))) showAsk(app, q)
            return
        }
        if (!handing.compareAndSet(false, true)) return
        tell(app, "installing", prefs(app).getString("readyName", "") ?: "")
        Hub.io.execute {
            var id = -1
            var handed = false
            try {
                val pi = app.packageManager.packageInstaller
                // (one at a time: any earlier one still with Android - left waiting by an older version of
                // the app, or from before the app was closed, its question lost - is let go first. Noted
                // as "none" before that, so their "aborted" answers aren't taken for this one's: status)
                prefs(app).edit().putInt("session", -1).apply()
                ask = null; shownFor = -1
                runCatching { pi.mySessions.forEach { s -> runCatching { pi.abandonSession(s.sessionId) } } }
                val params = PackageInstaller.SessionParams(PackageInstaller.SessionParams.MODE_FULL_INSTALL).apply {
                    setAppPackageName(app.packageName)
                    setSize(f.length())
                    if (Build.VERSION.SDK_INT >= 31) setRequireUserAction(PackageInstaller.SessionParams.USER_ACTION_NOT_REQUIRED)
                    if (Build.VERSION.SDK_INT >= 34) setRequestUpdateOwnership(true)   // (and the next ones too)
                }
                id = pi.createSession(params)
                prefs(app).edit().putInt("session", id).putLong("sessionV", v).apply()
                pi.openSession(id).use { s ->
                    s.openWrite("StormAmp.apk", 0, f.length()).use { out -> f.inputStream().use { it.copyTo(out) }; s.fsync(out) }
                    val status = Intent(app, UpdateReceiver::class.java).setAction(ACTION_STATUS)
                    val flags = PendingIntent.FLAG_UPDATE_CURRENT or (if (Build.VERSION.SDK_INT >= 31) PendingIntent.FLAG_MUTABLE else 0)
                    s.commit(PendingIntent.getBroadcast(app, id, status, flags).intentSender)
                    handed = true
                }
                Log.i(TAG, "Installing $v")
            } catch (e: Exception) {
                Log.w(TAG, "Couldn't install $v: ${e.message}")
                // (not handed over whole - the phone full, say: taken back, or Android kept what was
                // written of it, a copy of the APK each time, until it cleared them out itself days later)
                if (UpdateRule.takeBack(id, handed)) {
                    runCatching { app.packageManager.packageInstaller.abandonSession(id) }
                    if (prefs(app).getInt("session", -1) == id) prefs(app).edit().putInt("session", -1).apply()
                }
                tell(app, "error", error = "Couldn't install: ${e.message}")
            } finally {
                handing.set(false)
            }
        }
    }

    /**
     * A phone's update (2026-12-01): handed to Android's own installer screen, which the person says yes to,
     * rather than installed by StormAmp itself with no question. Android Auto (18.2, Nov 2026) dropped
     * StormAmp from the car after each update it installed itself (installer and initiator both StormAmp,
     * silent, owning its updates), while one installed from outside it was kept. Whether Android Auto keeps
     * it after an install through the installer screen is still to be seen in the car. A TV still updates
     * itself the old way (no Android Auto there). With the screens showing, Android's screen comes up at
     * once; in the background (Android won't show it from there) a notification opens it, once per version
     * unless the person asks (Install Now). Settings says "Installing…" for a while, then "ready" again if
     * the update hasn't gone in (they said no, or haven't answered), so Install Now is offered again.
     */
    private fun viaInstaller(app: Context, f: File, v: Long, byPerson: Boolean) {
        val p = prefs(app)
        if (!byPerson && !foreground && p.getLong("notified", 0) == v) return
        // (an install left with Android by an older version of the app, which did them itself: let go)
        val pi = app.packageManager.packageInstaller
        runCatching { pi.mySessions.forEach { s -> runCatching { pi.abandonSession(s.sessionId) } } }
        p.edit().putInt("session", -1).apply()
        ask = null; shownFor = -1
        val q = try {
            val uri = androidx.core.content.FileProvider.getUriForFile(app, "${app.packageName}.update", f)
            Intent(Intent.ACTION_VIEW).setDataAndType(uri, "application/vnd.android.package-archive")
                .addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION or Intent.FLAG_ACTIVITY_NEW_TASK)
        } catch (e: Exception) {
            Log.w(TAG, "Couldn't hand $v to Android's installer: ${e.message}")
            tell(app, "error", error = "Couldn't install: ${e.message}"); return
        }
        val name = p.getString("readyName", "") ?: ""
        if (foreground && runCatching { app.startActivity(q) }.isSuccess) {
            Log.i(TAG, "Android's installer asked about $v")
            // (some phones first ask which app opens the update: the system's is the one that installs it)
            Handler(Looper.getMainLooper()).post { runCatching { android.widget.Toast.makeText(app, PICK, android.widget.Toast.LENGTH_LONG).show() } }
        }
        else {
            notifyReady(app, q)
            // (audit 4 Dec, 36: one notification for a version - the background check's "update available"
            // for this one is taken down, and it isn't put up after this: UpdateCheck)
            p.edit().putLong("notified", v).putLong("told", v).apply()
            UpdateCheck.cancel(app)
            Log.i(TAG, "$v ready: notification to install")
            // (audit 4 Dec, 35: nothing has been asked of the person yet - Android's screen only comes up when
            // the notification is tapped. Settings said "Installing…" for two minutes after just leaving the
            // app, with Install Now hidden. It stays "ready".)
            tell(app, "ready", name)
            return
        }
        tell(app, "installing", name)
        Handler(Looper.getMainLooper()).postDelayed({
            if (last == "installing" && ready(app) != null) tell(app, "ready", name)
        }, UpdateRule.GRACE_MS)
    }

    /** Android's answer to an install (UpdateReceiver). */
    fun status(c: Context, i: Intent) {
        val app = c.applicationContext
        // (only about the install made last: an earlier one that was let go answers "aborted" too, and
        // that isn't this one failing)
        val about = i.getIntExtra(PackageInstaller.EXTRA_SESSION_ID, -1)
        if (!UpdateRule.mine(about, prefs(app).getInt("session", -1))) {
            Log.i(TAG, "An answer about an earlier install ($about): left")
            return
        }
        when (val st = i.getIntExtra(PackageInstaller.EXTRA_STATUS, PackageInstaller.STATUS_FAILURE)) {
            PackageInstaller.STATUS_PENDING_USER_ACTION -> {
                @Suppress("DEPRECATION")
                val q = (if (Build.VERSION.SDK_INT >= 33) i.getParcelableExtra(Intent.EXTRA_INTENT, Intent::class.java)
                         else i.getParcelableExtra(Intent.EXTRA_INTENT)) ?: return
                q.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)
                ask = q
                showAsk(app, q)                    // (in the background Android won't show it: asked by a notification)
            }
            PackageInstaller.STATUS_SUCCESS -> { Log.i(TAG, "Updated"); ask = null; shownFor = -1 }
            else -> {
                ask = null; shownFor = -1          // (that install is over, whichever way: the next is a new one)
                prefs(app).edit().putInt("session", -1).apply()
                Log.w(TAG, "Update failed ($st): ${i.getStringExtra(PackageInstaller.EXTRA_STATUS_MESSAGE)}")
                val cancelled = st == PackageInstaller.STATUS_FAILURE_ABORTED
                tell(app, if (cancelled) "ready" else "error", error = if (cancelled) "" else "Android didn't install it ($st)")
            }
        }
    }

    private const val PICK = "If Android asks which app to use, choose Package Installer."

    private fun notifyReady(c: Context, ask: Intent) {
        val nm = c.getSystemService(NotificationManager::class.java) ?: return
        if (Build.VERSION.SDK_INT >= 26)
            nm.createNotificationChannel(NotificationChannel(CHANNEL, "App updates", NotificationManager.IMPORTANCE_DEFAULT))
        val name = prefs(c).getString("readyName", "") ?: ""
        val tap = PendingIntent.getActivity(c, NOTE_ID, ask, PendingIntent.FLAG_UPDATE_CURRENT or PendingIntent.FLAG_IMMUTABLE)
        val n = NotificationCompat.Builder(c, CHANNEL)
            .setSmallIcon(android.R.drawable.stat_sys_download_done)
            .setContentTitle("StormAmp update ready")
            .setContentText("Tap to install${if (name.isNotEmpty()) " $name" else ""}")
            .setStyle(NotificationCompat.BigTextStyle().bigText("Tap to install${if (name.isNotEmpty()) " $name" else ""}. $PICK"))
            .setContentIntent(tap).setAutoCancel(true).build()
        runCatching { nm.notify(NOTE_ID, n) }
    }
}

/** The updater's small rules, apart from Android so they can be tested (UpdateRuleTest). */
internal object UpdateRule {
    /** Is Android's answer `about` the install made last (`now`; -1: none)? One that doesn't say which
     *  install it's about (-1) is taken as that one's, as every answer was before. */
    fun mine(about: Int, now: Int) = about == -1 || about == now

    /** How long Settings says "Installing…" after Android's question was put to the person, before it's
     *  taken that they haven't answered (an install said yes to is done well inside this). */
    const val GRACE_MS = 2 * 60_000L

    class Shown(val state: String, val confirm: Boolean)

    /**
     * What Settings is told. `last`: where the updater itself is at; `hasReady`: a downloaded update is
     * waiting; `asking`: Android has an install of it that it put a question to the person for, with no
     * result yet; `sinceShown`: how long ago that question was put to them (null: it wasn't, for this
     * install); `stillWaiting`: Android still has it waiting for them, not getting on with it (asked only
     * when it matters).
     *
     * While asking: "installing" until the grace has passed - a yes, and it's going in - and after that too
     * unless Android is still waiting for them: only then "ready" with confirm, so Install Now is offered
     * and puts the question again. A check or a download going on is said as it is.
     */
    fun shown(last: String, hasReady: Boolean, asking: Boolean, sinceShown: Long?, stillWaiting: () -> Boolean): Shown {
        if (asking && last != "checking" && last != "downloading") {
            if (sinceShown != null && sinceShown < GRACE_MS) return Shown("installing", false)
            return if (stillWaiting()) Shown("ready", true) else Shown("installing", false)
        }
        return Shown(if (hasReady && last != "installing" && last != "downloading") "ready" else last, false)
    }

    /** Android's word on an install: is it still there, waiting for the person, and not being worked on? */
    fun stillWaiting(listed: Boolean, active: Boolean) = listed && !active

    /** Put Android's question for an install that's waiting? When the person asks (Install Now), always;
     *  by itself, only if it hasn't been put for this install before: once each, never in a loop. */
    fun putAgain(byPerson: Boolean, shownForThis: Boolean) = byPerson || !shownForThis

    /** A file in the updates folder that's no longer wanted (audit 4 Dec, 37): anything but the server's newest
     *  version's APK (`newest`), and that one too once it's the version installed (`have`) or older. */
    fun stale(name: String, newest: Long, have: Long) = name != "StormAmp-$newest.apk" || newest <= have

    /** The background check's "update available" for version `v` (audit 4 Dec, 36): not when that version
     *  was already told of (`told`), or its "update ready" notification has been shown (`notified`). */
    fun tellAvailable(v: Long, have: Long, told: Long, notified: Long) = v > have && told != v && notified != v

    /** An install that failed while being handed to Android (`id`: its number, -1 if it never got one):
     *  taken back from it, unless it was handed over whole (then it's Android's to finish or fail). */
    fun takeBack(id: Int, handed: Boolean) = id >= 0 && !handed
}

/** Android's answers to the updater's installs. */
class UpdateReceiver : BroadcastReceiver() {
    override fun onReceive(c: Context, i: Intent) {
        Server.init(c)
        Updater.status(c, i)
    }
}
