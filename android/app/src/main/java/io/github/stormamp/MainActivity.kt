package io.github.stormamp

import android.Manifest
import android.annotation.SuppressLint
import android.app.AlertDialog
import android.app.SearchManager
import android.app.PendingIntent
import android.app.PictureInPictureParams
import android.app.RemoteAction
import android.content.BroadcastReceiver
import android.content.ComponentName
import android.content.Context
import android.content.Intent
import android.content.IntentFilter
import android.content.res.Configuration
import android.graphics.drawable.Icon
import android.util.Rational
import androidx.lifecycle.Lifecycle
import android.content.pm.ActivityInfo
import android.content.pm.PackageManager
import android.net.Uri
import android.os.Build
import android.view.WindowManager
import android.os.Bundle
import android.provider.MediaStore
import android.text.InputType
import android.view.View
import android.view.ViewGroup
import android.webkit.CookieManager
import android.webkit.JavascriptInterface
import android.webkit.PermissionRequest
import android.webkit.ValueCallback
import android.webkit.WebChromeClient
import android.webkit.WebResourceError
import android.webkit.WebResourceRequest
import android.webkit.WebResourceResponse
import android.webkit.WebView
import android.webkit.WebViewClient
import android.widget.EditText
import java.net.URLEncoder
import android.widget.FrameLayout
import androidx.activity.ComponentActivity
import androidx.activity.OnBackPressedCallback
import androidx.activity.result.contract.ActivityResultContracts
import androidx.browser.customtabs.CustomTabsClient
import androidx.browser.customtabs.CustomTabsIntent
import androidx.core.content.ContextCompat
import androidx.core.view.ViewCompat
import androidx.core.view.WindowCompat
import androidx.core.view.WindowInsetsControllerCompat
import androidx.core.view.WindowInsetsCompat
import androidx.media3.common.MediaItem
import androidx.media3.session.MediaController
import androidx.media3.session.SessionToken
import com.google.common.util.concurrent.ListenableFuture

/** The picture-in-picture window's pause / play button (MainActivity.pipParams). */
private const val PIP_TOGGLE = "io.github.stormamp.PIP_TOGGLE"

/** An address's port, with none given (-1) as its scheme's own: https 443, http 80 (MainActivity.ownPage). */
internal fun portOf(scheme: String?, port: Int): Int = if (port != -1) port else when (scheme?.lowercase()) {
    "https" -> 443
    "http" -> 80
    else -> -1
}

/**
 * The app's screens are the web app itself (from the StormAmp server), in a WebView. Its
 * player hands playback to the app's own player (static/native.js -> [Bridge] -> [Hub]), so
 * music carries on in the background, on the lock screen and in Android Auto.
 */
class MainActivity : ComponentActivity() {
    private lateinit var web: WebView
    /** Android's word on whether there's any network (none: airplane mode, or Wi-Fi and mobile data off), passed
     *  to the page as navigator.onLine and its online/offline events, so it doesn't look for the server meanwhile
     *  (2026-11-13). A WebView doesn't hear of it by itself. */
    private val netWatch = object : android.net.ConnectivityManager.NetworkCallback() {
        override fun onAvailable(network: android.net.Network) = netTell()
        override fun onLost(network: android.net.Network) = netTell()
        override fun onCapabilitiesChanged(network: android.net.Network, caps: android.net.NetworkCapabilities) = netTell()
    }
    private var netWas: Boolean? = null
    private fun netTell() {
        runOnUiThread {
            if (isDestroyed) return@runOnUiThread
            val on = Server.online()
            if (on != netWas) { netWas = on; web.setNetworkAvailable(on) }
        }
    }
    /** On an Android TV box: the TV screens (static/tv.html, as on the Samsung TVs), playing in
     *  the page itself, made for the remote. The phone's player service, Chromecast and the new
     *  releases check aren't started there. */
    private val tv by lazy {
        (getSystemService(UI_MODE_SERVICE) as android.app.UiModeManager).currentModeType == android.content.res.Configuration.UI_MODE_TYPE_TELEVISION
            || packageManager.hasSystemFeature(PackageManager.FEATURE_LEANBACK)    }
    private var controller: ListenableFuture<MediaController>? = null
    /** After Plex's sign-in page (opened in the browser): which way back into the web app. */
    private var signInReturn: String? = null
    /** Opened from the update notification (UpdateCheck): onStart checks at once. */
    private var updateTapped = false
    /** A share link opened before the server's known (the first run): its page, once it is. */
    private var linkWaiting: String? = null
    /** An Android TV's first start: the Samsung TV app's own set-up screen (tizen/, copied into the APK by
     *  build.gradle.kts), so both kinds of TV are set up from a phone the same way (30 Nov 2026). Served from
     *  the APK at this address (tvSetupFile), never from the network; true until it opens a server's TV page. */
    private var settingUp = false
    private var fileChosen: ValueCallback<Array<Uri>>? = null
    /** The page's load ran into the server being out of reach (see Client.onPageFinished). */
    private var trouble: String? = null
    /** A video full screen (the music videos' player, static/mv.js): its view, and how to leave. */
    private var fullView: View? = null
    private var fullDone: WebChromeClient.CustomViewCallback? = null
    private var fullWasOrientation = ActivityInfo.SCREEN_ORIENTATION_UNSPECIFIED
    private var fullWasCutout = 0

    private val pickFile = registerForActivityResult(ActivityResultContracts.GetContent()) { uri ->
        fileChosen?.onReceiveValue(if (uri != null) arrayOf(uri) else null)
        fileChosen = null
    }

    // ---- music on the phone (LocalMusic): Android's question, and a folder chosen for playlists. Each
    // answers the page's call (its number) by ppeLocalDone; nothing of it leaves the phone.
    private var localAskId = -1
    private val askLocal = registerForActivityResult(ActivityResultContracts.RequestPermission()) { ok ->
        val forever = !ok && !shouldShowRequestPermissionRationale(LocalMusic.PERMISSION)   // ("don't ask again": only Android's settings now)
        LocalMusic.setAsked(this)
        localDone(localAskId, org.json.JSONObject().put("granted", ok).put("forever", forever).toString())
        localAskId = -1
    }
    private var localFolderId = -1

    // ---- What's This Song? (static/recognise.js): the page asks for the microphone when someone taps Listen; Android
    // is asked first if it hasn't been told yes. Only the microphone, and only for StormAmp's own page.
    private var micAsk: PermissionRequest? = null
    private val askMic = registerForActivityResult(ActivityResultContracts.RequestPermission()) { ok ->
        val r = micAsk
        micAsk = null
        if (r != null) runCatching { if (ok) r.grant(arrayOf(PermissionRequest.RESOURCE_AUDIO_CAPTURE)) else r.deny() }
    }
    private fun ownPage(origin: Uri?): Boolean {
        val b = runCatching { Uri.parse(Server.base) }.getOrNull() ?: return false
        // (a port given as the scheme's own - https://host:443, as an address can be typed - is the same page as none:
        // the web view gives the origin without it, and the microphone was refused: audit 2026-12-11, 41)
        return origin != null && origin.scheme.equals(b.scheme, true) && origin.host.equals(b.host, true) &&
            portOf(origin.scheme, origin.port) == portOf(b.scheme, b.port)
    }
    private val pickFolder = registerForActivityResult(ActivityResultContracts.OpenDocumentTree()) { uri ->
        val o = org.json.JSONObject()
        if (uri != null) runCatching {
            contentResolver.takePersistableUriPermission(uri, Intent.FLAG_GRANT_READ_URI_PERMISSION)   // (kept after a restart)
            LocalMusic.addFolder(this, uri)
            o.put("ok", true).put("name", LocalMusic.folderName(uri))
        }.onFailure { o.put("error", it.message ?: "Couldn't use that folder") }
        else o.put("ok", false)
        localDone(localFolderId, o.toString())
        localFolderId = -1
    }
    private fun localDone(id: Int, json: String) {
        if (id < 0) return
        runOnUiThread { if (!isDestroyed) web.evaluateJavascript("window.ppeLocalDone && ppeLocalDone($id, $json)", null) }
    }

    @SuppressLint("SetJavaScriptEnabled")
    override fun onCreate(savedInstanceState: Bundle?) {
        super.onCreate(savedInstanceState)
        Server.init(this)
        web = WebView(this)
        web.setBackgroundColor(0xFF1F1F1D.toInt())
        // Android 15+ draws apps under the status and navigation bars: keep the page (and the
        // keyboard's space) clear of them
        val frame = FrameLayout(this).apply { setBackgroundColor(0xFF1F1F1D.toInt()); addView(web) }
        ViewCompat.setOnApplyWindowInsetsListener(frame) { v, insets ->
            val b = insets.getInsets(WindowInsetsCompat.Type.systemBars() or WindowInsetsCompat.Type.displayCutout() or WindowInsetsCompat.Type.ime())
            v.setPadding(b.left, b.top, b.right, b.bottom)
            val bars = insets.getInsets(WindowInsetsCompat.Type.systemBars() or WindowInsetsCompat.Type.displayCutout())
            barsTop = bars.top; barsBottom = bars.bottom
            WindowInsetsCompat.CONSUMED
        }
        setContentView(frame)
        web.settings.apply {
            javaScriptEnabled = true
            domStorageEnabled = true
            mediaPlaybackRequiresUserGesture = false
            userAgentString = "$userAgentString StormAmpApp/1"
        }
        CookieManager.getInstance().setAcceptCookie(true)
        netTell()
        runCatching { getSystemService(android.net.ConnectivityManager::class.java)?.registerDefaultNetworkCallback(netWatch) }
        val bridge = Bridge()
        web.addJavascriptInterface(bridge, "StormAmpApp")
        web.addJavascriptInterface(bridge, "PlaylistsApp")   // (its name for the page of a server from before 26 Dec 2026)
        web.webViewClient = Client()
        // (the web app's own copy of itself, its service worker, asks for its files the same way: from home too)
        runCatching {
            android.webkit.ServiceWorkerController.getInstance().setServiceWorkerClient(object : android.webkit.ServiceWorkerClient() {
                override fun shouldInterceptRequest(request: WebResourceRequest): WebResourceResponse? = HomeRoute.answer(request)
            })
        }
        Server.homeListeners.add(homeBack)
        web.webChromeClient = object : WebChromeClient() {
            // Import > upload a file
            override fun onShowFileChooser(view: WebView, callback: ValueCallback<Array<Uri>>, params: FileChooserParams): Boolean {
                fileChosen?.onReceiveValue(null)
                fileChosen = callback
                pickFile.launch("*/*")
                return true
            }
            // a video's full screen button: over everything, the bars hidden, turned on its side
            override fun onShowCustomView(view: View, callback: CustomViewCallback) {
                if (fullView != null) { callback.onCustomViewHidden(); return }
                fullView = view; fullDone = callback
                view.setBackgroundColor(0xFF000000.toInt())
                view.keepScreenOn = true
                (window.decorView as ViewGroup).addView(view, ViewGroup.LayoutParams(ViewGroup.LayoutParams.MATCH_PARENT, ViewGroup.LayoutParams.MATCH_PARENT))
                WindowCompat.getInsetsController(window, window.decorView).apply {
                    systemBarsBehavior = WindowInsetsControllerCompat.BEHAVIOR_SHOW_TRANSIENT_BARS_BY_SWIPE
                    hide(WindowInsetsCompat.Type.systemBars())
                }
                // either way up, as the phone's held (a video or a visualiser), and right into the
                // camera's corner: no black band beside it
                fullWasOrientation = requestedOrientation
                requestedOrientation = ActivityInfo.SCREEN_ORIENTATION_FULL_SENSOR
                if (Build.VERSION.SDK_INT >= 28) window.attributes = window.attributes.also {
                    fullWasCutout = it.layoutInDisplayCutoutMode
                    it.layoutInDisplayCutoutMode = if (Build.VERSION.SDK_INT >= 30) WindowManager.LayoutParams.LAYOUT_IN_DISPLAY_CUTOUT_MODE_ALWAYS
                        else WindowManager.LayoutParams.LAYOUT_IN_DISPLAY_CUTOUT_MODE_SHORT_EDGES
                }
            }
            override fun onHideCustomView() { leaveFull() }
            // the microphone for What's This Song?: nothing else a page might ask for (camera, protected media) is given
            override fun onPermissionRequest(request: PermissionRequest) {
                runOnUiThread {
                    if (tv || !ownPage(request.origin) || request.resources.toList() != listOf(PermissionRequest.RESOURCE_AUDIO_CAPTURE)) {
                        request.deny(); return@runOnUiThread
                    }
                    if (ContextCompat.checkSelfPermission(this@MainActivity, Manifest.permission.RECORD_AUDIO) == PackageManager.PERMISSION_GRANTED) {
                        request.grant(arrayOf(PermissionRequest.RESOURCE_AUDIO_CAPTURE))
                    } else {
                        micAsk?.let { runCatching { it.deny() } }
                        micAsk = request
                        askMic.launch(Manifest.permission.RECORD_AUDIO)
                    }
                }
            }
            override fun onPermissionRequestCanceled(request: PermissionRequest) { if (micAsk === request) micAsk = null }
        }
        if (!tv) ContextCompat.registerReceiver(this, pipToggle, IntentFilter(PIP_TOGGLE), ContextCompat.RECEIVER_NOT_EXPORTED)
        onBackPressedDispatcher.addCallback(this, object : OnBackPressedCallback(true) {
            override fun handleOnBackPressed() {
                if (fullView != null) { fullDone?.onCustomViewHidden(); leaveFull(); return }   // out of a video's full screen
                web.evaluateJavascript("window.ppeBack ? window.ppeBack() : false") { handled ->
                    if (handled != "true") moveTaskToBack(true)  // keep the music playing
                }
            }
        })
        // the player's notification; and, once, Nearby devices for the Android Auto check (AutoCheck: hearing the car's
        // Bluetooth connect) when Android Auto is on this phone. Asked together: Android shows one request at a time.
        if (!tv) {
            val ask = ArrayList<String>()
            if (Build.VERSION.SDK_INT >= 33 && checkSelfPermission(Manifest.permission.POST_NOTIFICATIONS) != PackageManager.PERMISSION_GRANTED)
                ask.add(Manifest.permission.POST_NOTIFICATIONS)
            val once = getSharedPreferences("autocheck", MODE_PRIVATE)
            if (Build.VERSION.SDK_INT >= 31 && !AutoCheck.allowed(this) && AutoCheck.on(this) && AutoCheck.present(this) && !once.getBoolean("asked", false)) {
                ask.add(Manifest.permission.BLUETOOTH_CONNECT); once.edit().putBoolean("asked", true).apply()
            }
            if (ask.isNotEmpty()) requestPermissions(ask.toTypedArray(), 1)
        }

        // connecting starts the player service (and keeps it while the app is open)
        if (!tv) controller = MediaController.Builder(this, SessionToken(this, ComponentName(this, PlaybackService::class.java))).buildAsync()

        val link = shareLink(intent)
        if (Server.base.isEmpty()) { linkWaiting = link?.let { "?${it.first}=${it.second}" }; if (tv) setUpTv() else findServer(first = true, auto = true) }
        else open(link?.let { "?${it.first}=${it.second}" }
            ?: if (intent?.getBooleanExtra(FollowCheck.EXTRA, false) == true) "?releases=1"
            else if (intent?.getBooleanExtra(AutoCheck.EXTRA, false) == true) "?carhelp=1" else "")
        handleReturn(intent)
        if (!tv) FollowCheck.schedule(this)   // (new releases from followed artists, in the background)
        if (!tv) UpdateCheck.schedule(this)   // (and a new version of the app)
        if (!tv) { Notify.start(this); Thread { Notify.refresh(applicationContext) }.start() }   // (the server's jobs, pushed: Notify.kt)
        if (intent?.getBooleanExtra(UpdateCheck.EXTRA, false) == true) { Updater.asked = true; updateTapped = true }
    }

    private fun leaveFull() {
        val v = fullView ?: return
        fullView = null; fullDone = null
        (window.decorView as ViewGroup).removeView(v)
        WindowCompat.getInsetsController(window, window.decorView).show(WindowInsetsCompat.Type.systemBars())
        requestedOrientation = fullWasOrientation
        if (Build.VERSION.SDK_INT >= 28) window.attributes = window.attributes.also { it.layoutInDisplayCutoutMode = fullWasCutout }
    }

    private fun open(query: String = "") {
        val q = query.ifEmpty { linkWaiting ?: "" }.also { linkWaiting = null }
        val url = Server.base + if (tv) "/tv.html" else "/$q"
        // (whether home answers, known first: at home the screens come from there, even with the web address down)
        Server.whenChecked(1200) { runOnUiThread { if (!isDestroyed) web.loadUrl(url) } }
    }

    /** A StormAmp share link (the website's Open in App: stormamp://link/album/123): which one. It's opened on the server the app
     *  uses, whatever its address (home or away). */
    private fun shareLink(intent: Intent?): Pair<String, String>? {
        val u = intent?.data ?: return null
        if (intent.action != Intent.ACTION_VIEW) return null
        val s = when {
            u.scheme == "stormamp" && u.host == "link" -> u.pathSegments
            else -> return null
        }
        // a party (stormamp://link/party/ABC123): joined as yourself
        if (s.size == 2 && s[0] == "party" && s[1].matches(Regex("[A-Za-z0-9]{6}"))) return "party" to s[1].uppercase()
        // a TV's QR code (stormamp://link/tvsetup/ABCDEFGHJ, tizen/launcher.js): the page's Set Up a TV, its code filled in
        if (u.scheme == "stormamp" && s.size == 2 && s[0] == "tvsetup" && s[1].uppercase().matches(Regex("[2-9A-HJ-NP-Z]{9}")))
            return "tvsetup" to s[1].uppercase()
        if (s.size != 2 || s[0] !in listOf("song", "album", "artist") || !s[1].matches(Regex("\\d{1,15}"))) return null
        return s[0] to s[1]
    }

    override fun onStart() {
        super.onStart()
        Updater.foreground = true
        Updater.auto = tv
        Updater.onStatus = { json -> runOnUiThread { web.evaluateJavascript("window.ppeUpdate && ppeUpdate($json)", null) } }
        Updater.check(this, force = updateTapped)   // (the update notification tapped: ask now)
        updateTapped = false
        Hub.page = { json -> runOnUiThread { web.evaluateJavascript("window.ppeNative && ppeNative($json)", null) } }
        Hub.pageBack()   // (where the player is now: nothing reached the screens while they were away)
        CastLink.page = { json -> runOnUiThread { web.evaluateJavascript("window.ppeCast && ppeCast($json)", null) } }
    }

    override fun onStop() {
        Hub.page = null
        CastLink.page = null
        Updater.foreground = false
        Updater.onStatus = null
        Spectrum.wanted = false
        Updater.installIfIdle(this)   // (a waiting update, while nothing's playing: it closes the app)
        super.onStop()
    }

    // ------------------------------------------------------------------ picture-in-picture (2026-11-23)
    // Home (or switching apps) while a music video plays: the app goes on in a little window, the video
    // playing on in it (static/mv.js says when one plays, videoState, and shows only the video while it's in
    // the window, ppePip). Its button pauses and plays the video; closing the window stops it. The screen
    // locked, the page is hidden and the song carries on from the video's place in the player, as before.
    private var videoPlaying = false
    private var videoAspect = Rational(16, 9)
    private val pipOk by lazy { !tv && packageManager.hasSystemFeature(PackageManager.FEATURE_PICTURE_IN_PICTURE) }
    private val pipToggle = object : BroadcastReceiver() {
        override fun onReceive(c: Context, i: Intent) { web.evaluateJavascript("window.ppePip && ppePip('toggle')", null) }
    }
    private fun pipParams(): PictureInPictureParams {
        val label = if (videoPlaying) "Pause" else "Play"
        val icon = Icon.createWithResource(this, if (videoPlaying) android.R.drawable.ic_media_pause else android.R.drawable.ic_media_play)
        val tap = PendingIntent.getBroadcast(this, 7, Intent(PIP_TOGGLE).setPackage(packageName),
            PendingIntent.FLAG_IMMUTABLE or PendingIntent.FLAG_UPDATE_CURRENT)
        return PictureInPictureParams.Builder().setAspectRatio(videoAspect)
            .setActions(listOf(RemoteAction(icon, label, label, tap)))
            .apply { if (Build.VERSION.SDK_INT >= 31) setAutoEnterEnabled(videoPlaying) }   // (a swipe home goes straight in)
            .build()
    }
    /** static/mv.js: whether a music video is playing on screen, and its size (the little window's shape). */
    fun videoState(playing: Boolean, w: Int, h: Int) = runOnUiThread {
        videoPlaying = playing
        // (Android takes 1:2.39 to 2.39:1)
        if (w > 0 && h > 0) videoAspect = Rational(w, h).let { r ->
            when { r.toFloat() > 2.39f -> Rational(239, 100); r.toFloat() < 1 / 2.39f -> Rational(100, 239); else -> r }
        }
        if (pipOk) runCatching { setPictureInPictureParams(pipParams()) }
    }
    override fun onUserLeaveHint() {
        super.onUserLeaveHint()
        // (Android 12 and on go in by themselves: setAutoEnterEnabled)
        if (pipOk && videoPlaying && Build.VERSION.SDK_INT < 31) runCatching { enterPictureInPictureMode(pipParams()) }
    }
    override fun onPictureInPictureModeChanged(inPip: Boolean, newConfig: Configuration) {
        super.onPictureInPictureModeChanged(inPip, newConfig)
        // out of it: back to full size, or the little window closed (the app's left stopped behind it)
        val state = when { inPip -> "on"; lifecycle.currentState == Lifecycle.State.CREATED -> "gone"; else -> "off" }
        web.evaluateJavascript("window.ppePip && ppePip('$state')", null)
    }

    override fun onPause() {
        if (!tv) CastLink.pause()   // (looking for Chromecasts only while the screens are showing)
        super.onPause()
    }

    override fun onResume() {
        super.onResume()
        if (!tv) CastLink.resume()
        // back from Plex's sign-in (by the Back button or switching apps): finish signing in
        signInReturn?.let { signInReturn = null; open("?$it") }
    }

    override fun onNewIntent(intent: Intent) {
        super.onNewIntent(intent)
        // (a new releases notification: Library › Following)
        if (intent.getBooleanExtra(FollowCheck.EXTRA, false)) web.evaluateJavascript("window.ppeReleases && ppeReleases()", null)
        // (the Android Auto check's Open Instructions: Settings' StormAmp in the Car steps)
        if (intent.getBooleanExtra(AutoCheck.EXTRA, false)) web.evaluateJavascript("window.ppeCarHelp && ppeCarHelp()", null)
        // (the update notification: the page asks about it; checked now if the app's in front, else as it comes back)
        if (intent.getBooleanExtra(UpdateCheck.EXTRA, false)) {
            Updater.asked = true
            if (Updater.foreground) Updater.check(this, force = true) else updateTapped = true
        }
        // a share link while the app's open: the page shows it (or, an older page, it's reopened at it)
        shareLink(intent)?.takeIf { !tv && Server.base.isNotEmpty() }?.let { (kind, key) ->
            web.evaluateJavascript("window.ppeOpenLink ? (ppeOpenLink('$kind', '$key'), true) : false") { done ->
                if (done != "true") open("?$kind=$key")
            }
        }
        handleReturn(intent)
    }

    /** stormamp://return?to=plexlogin (or playlists-app://return, its old name), from Plex's page once signed in; or "play ... on
     *  StormAmp" from the Assistant on the phone */
    private fun handleReturn(intent: Intent?) {
        if (intent?.action == MediaStore.INTENT_ACTION_MEDIA_PLAY_FROM_SEARCH) return playFromSearch(intent)
        val u = intent?.data ?: return
        // which sign-in (login or server setup) was noted when it started
        if (u.host == "return" && (u.scheme == "stormamp" || u.scheme == "playlists-app")) signInReturn = u.getQueryParameter("to")?.takeIf { it == "plexlogin" || it == "plexsetup" }
            ?: signInReturn ?: "plexlogin"
    }

    /** The search goes to the player like Android Auto's does (PlaybackService.onSetMediaItems);
     *  with no words, it just carries on with the queue. */
    private fun playFromSearch(intent: Intent) {
        val q = intent.getStringExtra(SearchManager.QUERY).orEmpty().trim()
        val f = controller ?: return
        f.addListener({
            val c = try { f.get() } catch (e: Exception) { return@addListener }
            if (q.isNotEmpty()) c.setMediaItem(MediaItem.Builder()
                .setRequestMetadata(MediaItem.RequestMetadata.Builder().setSearchQuery(q).build()).build())
            c.prepare()
            c.play()
        }, ContextCompat.getMainExecutor(this))
    }

    /** The home address answers now (home again, the web address down, say). StormAmp's page, offline with just the
     *  downloads: told it has a connection, and it carries on from there as it is, no reload (app.js "online"). Anything
     *  else (an error page, "Can't reach StormAmp"): StormAmp opened again, from home. */
    private val homeBack: (Boolean) -> Unit = { at ->
        if (at) runOnUiThread {
            if (!isDestroyed && web.url != null)
                web.evaluateJavascript("(function () { if (typeof Offline === 'undefined' || typeof start !== 'function') return 'no';" +
                    " if (document.body.classList.contains('offline')) dispatchEvent(new Event('online')); return 'app'; })()") { r ->
                    if (r != "\"app\"" && !isDestroyed) open()
                }
        }
    }

    override fun onDestroy() {
        Server.homeListeners.remove(homeBack)
        if (!tv) runCatching { unregisterReceiver(pipToggle) }
        runCatching { getSystemService(android.net.ConnectivityManager::class.java)?.unregisterNetworkCallback(netWatch) }
        controller?.let { MediaController.releaseFuture(it) }
        web.destroy()
        super.onDestroy()
    }

    /** The two addresses, as Home Assistant's app asks: the web one (the screens open there),
     *  and optionally the one at home, used straight for the music while it answers (Server). */
    private fun askServer(first: Boolean = false, webNow: String = Server.base, homeNow: String = Server.home, note: String = "") {
        val d = resources.displayMetrics.density
        fun label(s: String) = android.widget.TextView(this).apply { text = s; setPadding(0, (12 * d).toInt(), 0, 0) }
        // each address: http:// or https:// picked from a drop-down, then the rest typed (an
        // http:// or https:// typed or pasted into the box goes into the drop-down: 23 Dec 2026), then the
        // port in its own box, which can be left empty; a ":port" after the name moves there once it's whole
        val schemes = listOf("https://", "http://")
        val scheme = Regex("^\\s*https?://", RegexOption.IGNORE_CASE)
        class Row(v: String, def: String, hint: String) {
            private val start = AddressPort.split(v.replace(scheme, ""))
            val pick = android.widget.Spinner(this@MainActivity).apply {
                // (the closed drop-down as narrow as it goes: the address beside it needs the width)
                adapter = android.widget.ArrayAdapter(this@MainActivity, android.R.layout.simple_spinner_item, schemes)
                    .apply { setDropDownViewResource(android.R.layout.simple_spinner_dropdown_item) }
                setSelection(schemes.indexOf(if (v.startsWith("http://")) "http://" else if (v.startsWith("https://")) "https://" else def))
            }
            val text = EditText(this@MainActivity).apply {
                inputType = InputType.TYPE_CLASS_TEXT or InputType.TYPE_TEXT_VARIATION_URI
                setText(start.first); this.hint = hint
                setSelectAllOnFocus(true)
                setOnFocusChangeListener { _, on -> if (!on) tidy() }
                addTextChangedListener(object : android.text.TextWatcher {
                    override fun beforeTextChanged(s: CharSequence?, a: Int, b: Int, c: Int) {}
                    override fun onTextChanged(s: CharSequence?, a: Int, b: Int, c: Int) {}
                    override fun afterTextChanged(s: android.text.Editable) {
                        scheme.find(s)?.let {
                            pick.setSelection(if (it.value.trim().startsWith("https", true)) 0 else 1)
                            s.delete(0, it.range.last + 1)
                        }
                    }
                })
            }
            val port: EditText = EditText(this@MainActivity).apply {
                inputType = InputType.TYPE_CLASS_NUMBER
                filters = arrayOf(android.text.InputFilter.LengthFilter(5))
                setText(start.second); this.hint = "Port"
                setSelectAllOnFocus(true)
                contentDescription = "Port (usually ${Find.PORT}; leave it empty for none)"
            }
            val view = android.widget.LinearLayout(this@MainActivity).apply {
                orientation = android.widget.LinearLayout.HORIZONTAL
                gravity = android.view.Gravity.CENTER_VERTICAL
                addView(pick)
                addView(text, android.widget.LinearLayout.LayoutParams(0, ViewGroup.LayoutParams.WRAP_CONTENT, 1f))
                addView(android.widget.TextView(this@MainActivity).apply { this.text = ":" })
                addView(port, android.widget.LinearLayout.LayoutParams((60 * d).toInt(), ViewGroup.LayoutParams.WRAP_CONTENT))
            }
            private fun tidy() {
                val (n, p) = AddressPort.split(text.text.toString().trim())
                if (p.isNotEmpty()) { text.setText(n); port.setText(p) }
            }
            fun set(v: String) {
                if (v.isNotEmpty()) pick.setSelection(if (v.startsWith("http://")) 1 else 0)
                val (n, p) = AddressPort.split(v.replace(scheme, ""))
                text.setText(n); port.setText(p)
            }
            /** The address: the drop-down's scheme, what's typed and the port, if there is one (empty if no name is). */
            fun value(): String {
                val (n, p) = AddressPort.split(text.text.toString().replace(scheme, "").trim().trimEnd('/'))
                return if (n.isEmpty()) "" else schemes[pick.selectedItemPosition] + AddressPort.join(n, port.text.toString().ifEmpty { p })
            }
        }
        // (to ask again with just what was in the boxes: a port with no name yet, or the drop-down moved, is kept too)
        fun Row.raw() = schemes[pick.selectedItemPosition] + AddressPort.split(text.text.toString().replace(scheme, "").trim())
            .let { (n, p) -> AddressPort.join(n, port.text.toString().ifEmpty { p }) }
        val web = Row(webNow, "https://", "e.g. ${Server.EXAMPLE.substringAfter("://")}")
        val home = Row(homeNow, "http://", "e.g. 192.168.1.10")
        // a TV: a QR code to a set-up page of its own (SetupPage), to type on a phone instead
        var page: SetupPage? = null
        var dialog: AlertDialog? = null
        val ip = if (tv) Find.ownIp(this) else null
        if (ip != null) page = try {
            SetupPage(webNow, homeNow) { a, h -> runOnUiThread { dialog?.dismiss(); checkServer(first, a, h) } }
        } catch (e: Exception) { null }
        val box = android.widget.LinearLayout(this).apply {
            orientation = android.widget.LinearLayout.VERTICAL
            setPadding((22 * d).toInt(), (4 * d).toInt(), (22 * d).toInt(), 0)
            if (note.isNotEmpty()) addView(label(note))
            // the servers used before (not the one in use): picking one fills in its addresses, Open then goes there
            fun others() = Server.saved.filterNot { it.web.equals(Server.base, true) }
            if (others().isNotEmpty()) {
                val list = android.widget.LinearLayout(this@MainActivity).apply { orientation = android.widget.LinearLayout.VERTICAL }
                val spin = android.widget.Spinner(this@MainActivity)
                val forget = android.widget.Button(this@MainActivity).apply { text = "Forget"; isAllCaps = false; isEnabled = false }
                fun fill() {
                    spin.adapter = android.widget.ArrayAdapter(this@MainActivity, android.R.layout.simple_spinner_dropdown_item,
                        listOf("Choose…") + others().map { it.web.substringAfter("://") })
                }
                fill()
                spin.onItemSelectedListener = object : android.widget.AdapterView.OnItemSelectedListener {
                    override fun onItemSelected(p: android.widget.AdapterView<*>?, v: android.view.View?, at: Int, id: Long) {
                        val s = others().getOrNull(at - 1)
                        forget.isEnabled = s != null
                        if (s != null) { web.set(s.web); home.set(s.home) }
                    }
                    override fun onNothingSelected(p: android.widget.AdapterView<*>?) {}
                }
                forget.setOnClickListener {
                    others().getOrNull(spin.selectedItemPosition - 1)?.let { Server.forget(it.web) }
                    web.set(webNow); home.set(homeNow)
                    if (others().isEmpty()) list.visibility = android.view.View.GONE else fill()
                }
                list.addView(label("Saved Servers"))
                list.addView(android.widget.LinearLayout(this@MainActivity).apply {
                    orientation = android.widget.LinearLayout.HORIZONTAL
                    gravity = android.view.Gravity.CENTER_VERTICAL
                    addView(spin, android.widget.LinearLayout.LayoutParams(0, ViewGroup.LayoutParams.WRAP_CONTENT, 1f))
                    addView(forget)
                })
                addView(list)
            }
            page?.let { p ->
                val url = "http://$ip:${p.port}/${p.key}"
                val qr = android.widget.ImageView(this@MainActivity).apply { setImageBitmap(qrCode(url, (180 * d).toInt())) }
                addView(android.widget.LinearLayout(this@MainActivity).apply {
                    orientation = android.widget.LinearLayout.HORIZONTAL
                    gravity = android.view.Gravity.CENTER_VERTICAL
                    setPadding(0, (8 * d).toInt(), 0, 0)
                    addView(qr)
                    addView(android.widget.TextView(this@MainActivity).apply {
                        text = "Set up on your phone: scan this with its camera (on the same Wi-Fi), or open\n$url"
                        setPadding((16 * d).toInt(), 0, 0, 0)
                    })
                })
                addView(label("Or type them here:"))
            }
            addView(label("StormAmp's usual port is ${Find.PORT}. Leave the port empty for an address that has none (like https://music.example.com)."))
            addView(label("Web Address: anywhere, the screens open here")); addView(web.view)
            addView(label("Home Address: used instead while it answers (on your Wi-Fi), for faster music. Leave it empty for none.")); addView(home.view)
        }
        dialog = AlertDialog.Builder(this)
            .setTitle("StormAmp Server")
            .setView(android.widget.ScrollView(this).apply { addView(box) })
            .setCancelable(!first)
            .setPositiveButton("Open") { _, _ ->
                val a = web.value()
                if (a.isEmpty()) { askServer(first, web.raw(), home.raw(), "Type the web address: it's needed (the home one is extra)."); return@setPositiveButton }
                checkServer(first, a, home.value())
            }
            .setNeutralButton("Find on Network") { _, _ -> findServer(first, typedWeb = web.raw(), typedHome = home.raw()) }   // (what's typed comes back if nothing's found)
            .apply { if (!first) setNegativeButton("Cancel", null) }
            .setOnDismissListener { page?.close() }
            .show()
    }

    /** As [useServer], but an http:// address outside the home network is asked about first (audit 2026-11-20):
     *  over the internet without https, anyone on the way could read the sign-in and the music. http:// at
     *  home is fine (and allowed: res/xml/network_security_config.xml), so it can be kept. */
    private fun checkServer(first: Boolean, webAddr: String, homeAddr: String) {
        val open = listOf(webAddr, homeAddr).filter { it.isNotEmpty() && Server.notPrivate(it) }
        if (open.isEmpty()) return useServer(webAddr, homeAddr)
        AlertDialog.Builder(this)
            .setTitle("Not a Secure Address")
            .setMessage("${open.joinToString(" and ")} starts with http://, and isn't on your home network. Over the internet, " +
                "anyone along the way could see your sign-in and what you play. Use https:// if your server has it.")
            .setCancelable(!first)
            .setPositiveButton("Use Anyway") { _, _ -> useServer(webAddr, homeAddr) }
            .setNegativeButton("Change It") { _, _ -> askServer(first, webAddr, homeAddr) }
            .show()
    }

    /** These addresses from now on, and the screens opened there. */
    private fun useServer(webAddr: String, homeAddr: String) {
        if (webAddr != Server.base) Hub.command("stop", "")  // another server's queue means nothing here
        Server.use(webAddr, homeAddr)
        open()
    }

    /** Looks for StormAmp on the home network (Find): on a TV's first start, found, it's used
     *  straight away; otherwise (a phone's, to check first) the server dialog, filled in with
     *  what was found, or as it was. Not on Wi-Fi or Ethernet, there's nowhere to look. */
    private fun findServer(first: Boolean, auto: Boolean = false, typedWeb: String = Server.base, typedHome: String = Server.home) {
        if (Find.ownIp(this) == null) {   // (asked for, it says why; on its own at the first start, it just asks)
            askServer(first, typedWeb, typedHome, note = if (auto) "" else "Connect to your home Wi-Fi to look for StormAmp there.")
            return
        }
        val wait = AlertDialog.Builder(this).setTitle("StormAmp Server")
            .setMessage("Looking for StormAmp on your network…").setCancelable(false).show()
        Find.look(this) { f ->
            runOnUiThread {
                wait.dismiss()
                when {
                    f == null -> askServer(first, typedWeb, typedHome, "StormAmp wasn't found on this network (it looks for port ${Find.PORT}). Type its addresses" + (if (tv) ", or set up on your phone." else "."))
                    first && tv -> { useServer(f.web.ifEmpty { f.home }, if (f.web.isEmpty()) "" else f.home); toast("Found StormAmp at ${f.home}") }
                    else -> askServer(first, f.web.ifEmpty { f.home }, if (f.web.isEmpty()) "" else f.home, "Found StormAmp at ${f.home}. Check the addresses, then Open.")
                }
            }
        }
    }

    /** A TV with no server yet: the set-up screen (a code and QR code for a phone, or the address typed), as on
     *  the Samsung TVs. It ends by opening a server's /tv.html, and that server is kept (shouldOverrideUrlLoading). */
    private fun setUpTv(change: Boolean = false) {
        settingUp = true
        web.keepScreenOn = true     // (the code stays up while it's typed: the screensaver would hide it)
        // (Change Server, from the TV screens: the same page as a list of the servers used before, launcher.js)
        web.loadUrl(TV_SETUP + "index.html" + if (change) "?change=${Uri.encode(Server.base)}#change" else "")
    }

    /** The set-up screen's files, from the APK. Its "Samsung only" script (webapis.js) is a few lines of our own:
     *  the box's address on its network, to look for StormAmp there, and its name, for the phone to show. */
    private fun tvSetupFile(r: WebResourceRequest): WebResourceResponse? {
        val u = r.url
        if (u.scheme != "http" || u.authority != TV_SETUP_HOST || u.path?.startsWith("/tvsetup/") != true) return null
        val name = u.path!!.removePrefix("/tvsetup/")
        fun answer(type: String, body: java.io.InputStream) = WebResourceResponse(type, "utf-8", 200, "OK",
            mapOf("Cache-Control" to "no-store"), body)
        if (name.endsWith("webapis/webapis.js"))
            return answer("text/javascript", java.io.ByteArrayInputStream(TV_WEBAPIS.toByteArray()))
        val type = mapOf("html" to "text/html", "js" to "text/javascript", "css" to "text/css", "png" to "image/png")[name.substringAfterLast('.')]
        val file = if (type != null && name.matches(Regex("[a-z]+\\.[a-z]+"))) runCatching { assets.open("tvsetup/$name") }.getOrNull() else null
        return file?.let { answer(type!!, it) }
            ?: WebResourceResponse("text/plain", "utf-8", 404, "Not Found", emptyMap(), java.io.ByteArrayInputStream(ByteArray(0)))
    }

    private fun toast(s: String) = android.widget.Toast.makeText(this, s, android.widget.Toast.LENGTH_LONG).show()

    /** A QR code of [text], [size] pixels square, dark on white. */
    private fun qrCode(text: String, size: Int): android.graphics.Bitmap {
        val m = com.google.zxing.qrcode.QRCodeWriter().encode(text, com.google.zxing.BarcodeFormat.QR_CODE, size, size,
            mapOf(com.google.zxing.EncodeHintType.MARGIN to 2))
        val px = IntArray(m.width * m.height) { i -> if (m.get(i % m.width, i / m.width)) 0xFF000000.toInt() else 0xFFFFFFFF.toInt() }
        return android.graphics.Bitmap.createBitmap(px, m.width, m.height, android.graphics.Bitmap.Config.ARGB_8888)
    }

    private inner class Client : WebViewClient() {
        // the screens' requests: from the home address while it answers (HomeRoute). A frame inside the page from any
        // other site is refused: Android gives the bridge (StormAmpApp) to every frame, whatever site it's from, and
        // none of its calls can tell who's asking (audit 2026-11-17; the pages put no such frame in the app either)
        override fun shouldInterceptRequest(view: WebView, request: WebResourceRequest): WebResourceResponse? =
            tvSetupFile(request) ?: if (foreignFrame(request)) WebResourceResponse("text/plain", "utf-8", 403, "Forbidden", emptyMap(),
                                                           java.io.ByteArrayInputStream(ByteArray(0)))
            else HomeRoute.answer(request)

        /** A page for a frame inside StormAmp's (not the page itself), from a site that isn't the server's. */
        private fun foreignFrame(r: WebResourceRequest): Boolean {
            if (r.isForMainFrame || r.method != "GET") return false
            val u = r.url
            if (u.scheme != "http" && u.scheme != "https") return false
            val home = Uri.parse(Server.base)
            if (u.scheme == home.scheme && u.authority == home.authority) return false
            val near = Server.home.takeIf { it.isNotEmpty() }?.let { Uri.parse(it) }
            if (near != null && u.scheme == near.scheme && u.authority == near.authority) return false
            val accept = r.requestHeaders.entries.firstOrNull { it.key.equals("Accept", true) }?.value ?: return false
            return accept.contains("text/html")
        }

        override fun shouldOverrideUrlLoading(view: WebView, request: WebResourceRequest): Boolean {
            val u = request.url
            // the TV's set-up screen done (set up from a phone, or an address typed): it opens that server's TV page,
            // and that's this TV's server from now on, as the Samsung TV app keeps it (at that address only: a sign-in
            // from a phone is given there, tizen/launcher.js)
            if (settingUp && request.isForMainFrame && view.url?.startsWith(TV_SETUP) == true && u.path == "/tv.html"
                && (u.scheme == "http" || u.scheme == "https") && !u.authority.isNullOrEmpty()) {
                settingUp = false
                web.keepScreenOn = false    // (the TV page keeps it on while it plays: tvAwake)
                Server.use("${u.scheme}://${u.authority}", "")
                return false
            }
            val home = Uri.parse(Server.base)
            if (u.scheme == home.scheme && u.authority == home.authority) return false
            if (u.host == "app.plex.tv" && u.path?.startsWith("/auth") == true) {
                plexSignIn(u.toString())
                return true
            }
            // anything else: the phone's browser (none on some TV boxes: said, not a crash, audit 2026-11-17)
            runCatching { startActivity(Intent(Intent.ACTION_VIEW, u)) }.onFailure { toast("Nothing on this device can open that link") }
            return true
        }

        // The server out of reach (no connection, or the proxy answering for a server that's off,
        // e.g. Cloudflare's 523): the web app's own copy (its service worker, static/sw.js) opens
        // then, with the downloads; only if it didn't (the first time, before it was kept), this
        // app's page. (A trouble noted here, and looked at once the page has finished.)
        override fun onReceivedError(view: WebView, request: WebResourceRequest, error: WebResourceError) {
            if (request.isForMainFrame) trouble = error.description?.toString() ?: "no connection"
        }

        override fun onReceivedHttpError(view: WebView, request: WebResourceRequest, response: WebResourceResponse) {
            if (request.isForMainFrame && response.statusCode >= 500) trouble = "HTTP ${response.statusCode}"
        }

        override fun onPageStarted(view: WebView, url: String?, favicon: android.graphics.Bitmap?) {
            if (url != null && url.startsWith(Server.base)) trouble = null
        }

        override fun onPageFinished(view: WebView, url: String?) {
            val why = trouble ?: return
            trouble = null
            if (url == null || !url.startsWith(Server.base)) return
            Server.checkHome()                       // (home answering now, or later: opened again from there, homeBack)
            // (the web app's own scripts there: it's showing, offline)
            view.evaluateJavascript("typeof Offline !== 'undefined' && typeof start === 'function'") { ok ->
                if (ok != "true") showOffline(why)
            }
        }
    }

    /** Plex's sign-in page in the phone's browser (Google and Apple sign-in don't work inside
     *  an app's WebView). Once signed in, Plex goes to the server's app-return.html, which
     *  hands back to the app (.../return, handleReturn); or the user switches back. Either way
     *  the web app then finishes signing in (onResume). */
    private fun plexSignIn(url: String) {
        val to = if (url.contains("plexsetup")) "plexsetup" else "plexlogin"
        // Plex's page keeps its settings after "#?". Only where it goes afterwards changes
        // (Plex only goes back to web pages, and falls back to watch.plex.tv otherwise); the
        // rest stays exactly as the server wrote it.
        val back = URLEncoder.encode("${Server.base}/app-return.html", "UTF-8")
        val (page, frag) = url.split("#?", limit = 2).let { it[0] to it.getOrElse(1) { "" } }
        val params = frag.split("&").map { if (it.startsWith("forwardUrl=")) "forwardUrl=$back" else it }
        signInReturn = to
        val tab = CustomTabsIntent.Builder().build()
        // a browser by name: otherwise the Plex app, if installed, takes app.plex.tv links and
        // opens without the sign-in
        browserPackage()?.let { tab.intent.setPackage(it) }
        tab.launchUrl(this, Uri.parse("$page#?${params.joinToString("&")}"))
    }

    /** The browser to use: the one Custom Tabs would pick, else whatever opens web pages. */
    private fun browserPackage(): String? =
        CustomTabsClient.getPackageName(this, null)
            ?: packageManager.queryIntentActivities(Intent(Intent.ACTION_VIEW, Uri.parse("https://example.com")), PackageManager.MATCH_ALL)
                .map { it.activityInfo.packageName }
                .firstOrNull { it != "com.plexapp.android" }

    private fun showOffline(why: String) {
        val esc = { s: String -> s.replace("&", "&amp;").replace("<", "&lt;") }
        web.loadDataWithBaseURL(null, """
            <html><body style="background:#1f1f1d;color:#ddd;font:16px sans-serif;padding:24px">
            <h3>Can't reach StormAmp</h3><p>${esc(Server.base)}<br><small>${esc(why)}</small></p>
            <p><button onclick="StormAmpApp.retry()" style="font-size:16px;padding:8px 16px">Try again</button>
            <button onclick="StormAmpApp.changeServer()" style="font-size:16px;padding:8px 16px">Change server</button></p>
            <p><small>Music already playing carries on.</small></p></body></html>""".trimIndent(), "text/html", "utf-8", null)
    }

    /** What the web app can ask of the app (window.StormAmpApp). Runs on a background
     *  thread; the player work is handed to the main thread by [Hub]. */
    /** The status bar's and navigation bar's heights (px), kept clear of the page. */
    @Volatile private var barsTop = 0
    @Volatile private var barsBottom = 0

    private inner class Bridge {
        // the screens' requests from the home address (HomeRoute): whether they go there now, and a request's body,
        // handed over first (static/boot.js), as the app isn't shown it
        @JavascriptInterface fun homeRoute(): Boolean = Server.routesHome(Server.base + "/api/")
        @JavascriptInterface fun stashBody(b64: String): String = HomeRoute.stash(b64)
        // the TV screens (static/tv.js), on an Android TV: Back at Home puts the app away; the
        // screen's kept on while it plays (the screensaver would hide the app, which pauses it);
        // the box's name for Play on… (e.g. "Acme TV Box")
        @JavascriptInterface fun tvLeave() { runOnUiThread { moveTaskToBack(true) } }
        @JavascriptInterface fun tvChangeServer() { runOnUiThread { if (tv) setUpTv(change = true) } }
        @JavascriptInterface fun tvAwake(on: Boolean) { runOnUiThread { web.keepScreenOn = on } }
        /** The box's own address on its network (the TV set-up screen looks for StormAmp there), or "". */
        @JavascriptInterface fun tvIp(): String = if (tv) Find.ownIp(this@MainActivity) ?: "" else ""
        @JavascriptInterface fun tvModel(): String =
            "${Build.BRAND.replaceFirstChar { it.uppercase() }} ${Build.MODEL}".trim()
        /** {top, bottom}: the bars' heights in the page's px, so the loading screen (boot.js) can
         *  centre its logo on the whole screen, where Android's own launch screen had the icon. */
        @JavascriptInterface fun bars(): String {
            var top = barsTop; var bottom = barsBottom
            // (before the first layout those aren't known yet: the window's own, which are)
            if (top == 0 && bottom == 0 && Build.VERSION.SDK_INT >= 30) runCatching {
                val i = windowManager.currentWindowMetrics.windowInsets
                    .getInsets(android.view.WindowInsets.Type.systemBars() or android.view.WindowInsets.Type.displayCutout())
                top = i.top; bottom = i.bottom
            }
            val d = resources.displayMetrics.density
            return "{\"top\":${top / d},\"bottom\":${bottom / d}}"
        }
        @JavascriptInterface fun setQueue(json: String) { Hub.setQueue(json) }
        @JavascriptInterface fun userChanged() { Hub.userChanged(); Notify.start(this@MainActivity) }
        // Settings > Notifications: each kind's switch (Notify.kt)
        @JavascriptInterface fun notifyPrefs(): String = Notify.prefsJson(this@MainActivity)
        @JavascriptInterface fun setNotify(kind: String, on: Boolean) { Notify.set(this@MainActivity, kind, on) }
        // Settings > Playback Logging: off unless turned on, for this phone (PlayLog.kt)
        @JavascriptInterface fun playLogging(): Boolean { PlayLog.init(this@MainActivity); return PlayLog.on }
        @JavascriptInterface fun setPlayLogging(on: Boolean) { PlayLog.setOn(this@MainActivity, on) }
        @JavascriptInterface fun favourite(id: String) { PlaybackService.keepFavourite(id) }
        @JavascriptInterface fun updateQueue(json: String) { Hub.updateQueue(json) }
        @JavascriptInterface fun command(name: String, arg: String) { Hub.command(name, arg) }
        @JavascriptInterface fun settings(json: String) { Hub.settings(json) }
        /** (There to say the app takes MP3 bitrates for streaming and downloads, not only "mp3".) */
        @JavascriptInterface fun kbps(): Boolean = true
        /** (There to say this app's player fills its queue itself, QueueFill, and shuffles it: the "shuffle" command.) */
        @JavascriptInterface fun queueFill(): Boolean = true
        @JavascriptInterface fun state(): String = Hub.snapshot
        @JavascriptInterface fun changeServer() { runOnUiThread { askServer() } }
        /** {web, home, atHome}: Settings › Server Address says which is in use */
        @JavascriptInterface fun serverInfo(): String =
            org.json.JSONObject().put("web", Server.base).put("home", Server.home).put("atHome", Server.atHome).toString()
        @JavascriptInterface fun retry() { runOnUiThread { open() } }
        // Settings' app version and Check for updates (Updater.kt; answers by ppeUpdate)
        // Now Playing's visualiser (static/viz.js): the spectrum heard now, while it shows
        // (this version shows videos full screen: static/mv.js offers the button)
        @JavascriptInterface fun fullScreenVideo() = true
        // (this version can lend the page the microphone, for What's This Song?: static/recognise.js shows its button)
        @JavascriptInterface fun mic(): Boolean = !tv
        /** A music video playing on screen or not (static/mv.js): Home then puts the app in picture-in-picture. */
        @JavascriptInterface fun videoState(playing: Boolean, w: Int, h: Int) { this@MainActivity.videoState(playing, w, h) }
        @JavascriptInterface fun spectrum(): String = Spectrum.levels()
        @JavascriptInterface fun spectrumOn(on: Boolean) { Spectrum.wanted = on }
        @JavascriptInterface fun appUpdate(): String = Updater.info(this@MainActivity)
        @JavascriptInterface fun checkUpdate() { runOnUiThread { Updater.check(this@MainActivity, force = true) } }
        @JavascriptInterface fun updateAskDone() { Updater.asked = false }   // (the page asked, after the notification)
        @JavascriptInterface fun downloadUpdate() { runOnUiThread { Updater.download(this@MainActivity) } }
        // Install on Watch (WatchInstall.kt, 2026-11-13): the page's watchInstallDialog (app.js) drives it
        @JavascriptInterface fun watchFind() { runOnUiThread { WatchInstall.find(this@MainActivity) } }
        @JavascriptInterface fun watchState(): String = WatchInstall.info()
        @JavascriptInterface fun watchPair(id: String, host: String, port: Int, code: String) =
            WatchInstall.pair(this@MainActivity, id, host, port, code)
        @JavascriptInterface fun watchInstall(host: String, port: Int) = WatchInstall.install(this@MainActivity, host, port)
        @JavascriptInterface fun watchStop() { runOnUiThread { WatchInstall.stop() } }
        @JavascriptInterface fun installUpdate() { runOnUiThread { Updater.installNow(this@MainActivity) } }
        // downloads (static/offline.js): the audio files are kept by the app, for its player
        @JavascriptInterface fun saveTrack(rk: String, quality: String) { Downloads.save(rk, quality) }
        /** A playlist's tracks at once (a JSON array): the app fetches them all, in the background too. */
        @JavascriptInterface fun saveTracks(json: String, quality: String) { Downloads.saveAll(json, quality) }
        @JavascriptInterface fun saveStatus(rk: String): String = Downloads.status(rk)
        @JavascriptInterface fun cancelSave(rk: String) { Downloads.cancel(rk) }
        @JavascriptInterface fun saveStatuses(json: String): String = Downloads.statuses(json)
        @JavascriptInterface fun cancelSaves(json: String) { Downloads.cancelMany(json) }
        /** Whether its downloads are waiting for a connection or the server to come back. */
        @JavascriptInterface fun downloadsAway(): Boolean = Downloads.waitingForNetwork || Downloads.waitingForServer
        @JavascriptInterface fun deleteTrack(rk: String) { Downloads.delete(rk) }
        // the year in review as a picture (static/foryou.js fyShareCard; SharePicture.kt)
        @JavascriptInterface fun sharePicture(b64: String, name: String, title: String) { runOnUiThread { SharePicture.share(this@MainActivity, b64, name, title) } }
        @JavascriptInterface fun savePicture(b64: String, name: String): Boolean = SharePicture.save(this@MainActivity, b64, name)
        @JavascriptInterface fun shareVideo(path: String, name: String, title: String) { ShareVideo.share(this@MainActivity, path, name, title) }
        @JavascriptInterface fun saveVideo(path: String, name: String) { ShareVideo.save(this@MainActivity, path, name) }
        @JavascriptInterface fun savedTracks(): String = Downloads.saved()
        @JavascriptInterface fun savedSizes(): String = Downloads.savedSizes()
        /** Where they're up to in audiobooks, kept while the server was out of reach (BookPlaces). */
        @JavascriptInterface fun bookPlaces(): String = BookPlaces.json()
        @JavascriptInterface fun freeSpace(): Double = Downloads.freeSpace().toDouble()
        @JavascriptInterface fun setDownloadLists(json: String) { Downloads.setLists(json) }
        /** Downloads set aside as another Plex server's: the player leaves them alone (Downloads.setAside). */
        @JavascriptInterface fun setAside(json: String) { Downloads.setAside(json) }
        // this version plays Tidal songs (Track.tidal), so the web screens offer them
        @JavascriptInterface fun playsTidal(): Boolean = true
        /** This version has the equaliser (Equaliser.kt; static/eq.js). */
        @JavascriptInterface fun equaliser(): Boolean = true
        // remote control (static/remote.js): this phone's player, as the person's other apps see it (Remote.kt)
        @JavascriptInterface fun deviceId(): String = Remote.id
        // controlling another of the person's players: the lock screen does too (Controlling.kt)
        @JavascriptInterface fun control(id: String, name: String) { runOnUiThread { Controlling.set(id, name) } }
        @JavascriptInterface fun controlling(): String = Controlling.id ?: ""
        // Play Phone Songs On Other Devices (5 Dec 2026, Lend.kt; Settings and static/remote.js). Never on a TV,
        // which has no songs of its own: there the setting reads "off" and nothing is lent.
        /** "off", "direct" or "both". */
        @JavascriptInterface fun lendMode(): String = if (tv) LendRule.OFF else Lend.mode()
        @JavascriptInterface fun setLendMode(v: String) { if (!tv) Lend.setMode(v) }
        /** Songs about to be sent to another player (`targetJson`: that player as the server lists it, {id, net,
         *  caps}): a JSON array as long as `tracksJson`, each the song to send - a phone song as its lent form, any
         *  other as it is - or null (left out). */
        @JavascriptInterface fun lend(targetJson: String, tracksJson: String): String =
            if (tv) runCatching { org.json.JSONArray().apply { repeat(org.json.JSONArray(tracksJson).length()) { put(org.json.JSONObject.NULL) } }.toString() }.getOrDefault("[]")
            else Lend.lendJson(targetJson, tracksJson)
        /** Playing elsewhere ended: everything lent is taken back. */
        @JavascriptInterface fun lendEnd() { Lend.end("the screens said playing elsewhere ended") }
        /** "Leave It On…" (review 5 Dec 2026, M5): the player with this device id - the one being controlled -
         *  is left playing by itself, so what's lent to it is kept. Called BEFORE control("", ""), which
         *  otherwise takes everything back at once. It ends with lendEnd() when that player stops or goes
         *  (Lend.leave has the rest: another device, sign-out, the setting Off, six hours at most). */
        @JavascriptInterface fun lendLeave(id: String) { if (!tv) Lend.leave(id) }
        // Chromecasts in "Play on…" (static/cast.js, CastLink.kt)
        @JavascriptInterface fun castStart() { runOnUiThread { CastLink.start(this@MainActivity) } }
        @JavascriptInterface fun castConnect(id: String) { runOnUiThread { CastLink.connect(id) } }
        @JavascriptInterface fun castEnd() { runOnUiThread { CastLink.end() } }
        @JavascriptInterface fun castCmd(name: String, arg: String): String = CastLink.command(name, arg)
        // music on the phone itself (static/local.js, LocalMusic.kt): looked at and played here, never sent anywhere
        @JavascriptInterface fun localMusic(): Boolean = !tv
        /** A question for LocalMusic (artists, album, search, playlist…), answered by ppeLocalDone(id, json). */
        @JavascriptInterface fun localCall(id: Int, fn: String, arg: String) { LocalMusic.call(applicationContext, fn, arg) { localDone(id, it) } }
        /** Android's question for reading the phone's music (answered {granted, forever}). Only when the person asks for it. */
        @JavascriptInterface fun localAsk(id: Int) {
            runOnUiThread {
                if (LocalMusic.granted(this@MainActivity)) return@runOnUiThread localDone(id, "{\"granted\":true,\"forever\":false}")
                if (localAskId >= 0) localDone(localAskId, "{\"granted\":false,\"forever\":false}")
                localAskId = id
                askLocal.launch(LocalMusic.PERMISSION)
            }
        }
        /** A folder for playlists (Android's folder picker), answered {ok, name}. */
        @JavascriptInterface fun localPickFolder(id: Int) {
            runOnUiThread {
                if (localFolderId >= 0) localDone(localFolderId, "{\"ok\":false}")
                localFolderId = id
                runCatching { pickFolder.launch(null) }.onFailure { localDone(id, "{\"ok\":false,\"error\":\"No folder picker on this phone\"}"); localFolderId = -1 }
            }
        }
        /** Android's settings for StormAmp (after "don't ask again", only there can it be allowed). */
        @JavascriptInterface fun localAppSettings() {
            runOnUiThread { runCatching { startActivity(Intent(android.provider.Settings.ACTION_APPLICATION_DETAILS_SETTINGS, Uri.parse("package:$packageName"))) } }
        }
        /** Is Android Auto on this phone? Settings' "StormAmp in the Car" shows only then (never on a TV). Asked
         *  by the provider the manifest already lets the app see (CarLink's), so no new package is looked up. */
        @JavascriptInterface fun androidAuto(): Boolean = !tv && runCatching {
            packageManager.resolveContentProvider("androidx.car.app.connection", 0) != null }.getOrDefault(false)
        /** Android Auto's own settings, where Unknown sources and Customise launcher are; failing that, Android's
         *  page for the Android Auto app. */
        /** Settings' Check Each Drive (AutoCheck): its switch, and whether Android lets it hear the car (Nearby devices). */
        @JavascriptInterface fun carCheck(): Boolean = AutoCheck.on(this@MainActivity)
        @JavascriptInterface fun setCarCheck(on: Boolean) = AutoCheck.setOn(this@MainActivity, on)
        @JavascriptInterface fun carCheckAllowed(): Boolean = AutoCheck.allowed(this@MainActivity)
        /** Android's Nearby devices question; once "don't ask again" was chosen, Android's page for StormAmp instead. */
        @JavascriptInterface fun allowCarCheck() {
            runOnUiThread {
                if (Build.VERSION.SDK_INT < 31 || AutoCheck.allowed(this@MainActivity)) return@runOnUiThread
                if (getSharedPreferences("autocheck", MODE_PRIVATE).getBoolean("asked", false) &&
                    !shouldShowRequestPermissionRationale(Manifest.permission.BLUETOOTH_CONNECT))
                    runCatching { startActivity(Intent(android.provider.Settings.ACTION_APPLICATION_DETAILS_SETTINGS, Uri.parse("package:$packageName"))) }
                else {
                    getSharedPreferences("autocheck", MODE_PRIVATE).edit().putBoolean("asked", true).apply()
                    requestPermissions(arrayOf(Manifest.permission.BLUETOOTH_CONNECT), 2)
                }
            }
        }
        @JavascriptInterface fun openAndroidAuto() {
            val auto = "com.google.android.projection.gearhead"
            runOnUiThread {
                runCatching { startActivity(Intent(Intent.ACTION_APPLICATION_PREFERENCES).setPackage(auto)) }
                    .recoverCatching { startActivity(Intent(android.provider.Settings.ACTION_APPLICATION_DETAILS_SETTINGS, Uri.parse("package:$auto"))) }
                    .onFailure { toast("Couldn't open Android Auto's settings") }
            }
        }
        @JavascriptInterface fun localSearch(): Boolean = LocalMusic.searchOn(this@MainActivity)
        @JavascriptInterface fun setLocalSearch(on: Boolean) { LocalMusic.setSearch(this@MainActivity, on) }
        @JavascriptInterface fun localGranted(): Boolean = LocalMusic.granted(this@MainActivity)
        /** A phone song's cover (its MediaStore id) as a data: address, or "" (for the player bar and Now Playing). */
        @JavascriptInterface fun localArt(id: String, size: Int): String {
            val f = id.toLongOrNull()?.let { LocalMusic.art(this@MainActivity, it, size.coerceIn(48, 480)) } ?: return ""
            return "data:image/jpeg;base64," + android.util.Base64.encodeToString(f.readBytes(), android.util.Base64.NO_WRAP)
        }
    }
}

/** Where an Android TV's set-up screen is served from the APK (MainActivity.tvSetupFile): the name Android sets aside
 *  for an app's own files, never asked of the network. Plain http, as the StormAmp it finds is plain http at home. */
private const val TV_SETUP_HOST = "appassets.androidplatform.net"
private const val TV_SETUP = "http://$TV_SETUP_HOST/tvsetup/"
/** The set-up screen's stand-in for Samsung's webapis.js: what tizen/launcher.js asks of it. */
private const val TV_WEBAPIS = "window.webapis = { network: { getIp: function () { return StormAmpApp.tvIp(); } }, " +
    "tvName: function () { return StormAmpApp.tvModel(); } };"
