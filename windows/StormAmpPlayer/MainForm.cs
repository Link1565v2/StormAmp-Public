using System.Diagnostics;
using System.Net;
using System.Reflection;
using System.Text.Json;
using System.Text.Json.Nodes;
using Microsoft.Web.WebView2.Core;
using Microsoft.Web.WebView2.WinForms;

namespace StormAmpPlayer;

/// <summary>
/// The window: StormAmp's web app (the server's own pages, as a browser has them) in WebView2, with the tray
/// icon (✕ hides it there, the music carrying on), Windows' media keys and controls (the page's Media Session),
/// and the app's part: downloads kept in a folder of the person's choosing, Music on this PC, served to the page
/// at /__pc/ (never sent anywhere: those requests are answered here, from the files).
/// </summary>
public sealed class MainForm : Form
{
    public Settings Set { get; }
    public Downloads Downloads { get; }
    public PcMusic Music { get; }
    public Home Home { get; }
    public Notifier Notify { get; }
    public Updater Updates { get; }
    /// <summary>YouTube Music uploads done on this computer, so the server never holds the sign-in.</summary>
    public YtmUploads Ytm { get; }
    /// <summary>The Samsung TV app signed and installed from here, with the person's own certificates (tvsign/).</summary>
    public StormAmp.TvSign.SamsungTv TvApps { get; }
    /// <summary>"Listening to…" on the Discord app running on this PC, while they have it on.</summary>
    public Discord Discord { get; }
    /// <summary>Rip CD: a disc in this PC's drive, ripped into the library or a folder here (CdRip.cs).</summary>
    public CdRip Rip { get; }
    public static string RipReports => Path.Combine(Settings.DataDir, "rip-reports");
    public static string RipDiscs => Path.Combine(Settings.DataDir, "rip-discs");
    /// <summary>Thunderstorm's From My PC pictures: the linked folder (StormPics.cs).</summary>
    public StormPics Storm { get; }
    /// <summary>The window over the whole monitor: F11, the page's Full Screen button, a full-screen visualiser or video.</summary>
    public FullScreen Full { get; }
    public KeepScreenOn Awake { get; }
    readonly WebView2 _web = new() { Dock = DockStyle.Fill, DefaultBackgroundColor = Color.FromArgb(18, 18, 20) };
    readonly NotifyIcon _tray = new();
    readonly bool _startHidden;
    bool _quitting, _ready;
    string _origin = "";
    volatile string? _cookie;
    readonly System.Windows.Forms.Timer _cookieTimer = new() { Interval = 60_000 };

    public MainForm(Settings set, bool startHidden)
    {
        Set = set; _startHidden = startHidden;
        Full = new FullScreen(this);
        Awake = new KeepScreenOn(this);
        Full.Entering += () => { KeepPlace(); try { Set.Save(); } catch { } };   // (its place from before is the one kept)
        Full.AppChanged += () => { if (_ready) _ = _web.ExecuteScriptAsync($"window.ppeFull && ppeFull({(Full.App ? "true" : "false")})"); };
        Full.LeavePage += () => { if (_ready) _ = _web.ExecuteScriptAsync("document.fullscreenElement && document.exitFullscreen().catch(() => {})"); };
        _web.KeyDown += OnWebKey; _web.KeyUp += (_, e) => { if (e.KeyCode == Keys.F11) _f11At = 0; };
        Text = "StormAmp";
        Icon = AppIcon();
        MinimumSize = new Size(420, 480);
        BackColor = Color.FromArgb(18, 18, 20);
        StartPosition = FormStartPosition.Manual;
        PlaceWindow();
        Controls.Add(_web);
        Home = new Home(Set, () => Cookie(false));
        // home answers now (home again, the web address down, say): the "can't be reached" page: StormAmp again, from
        // there; StormAmp's page, offline with just the downloads: told it has a connection, and it carries on as it
        // is, no reload (app.js "online")
        Home.Changed += () => Later(() =>
        {
            if (!Home.AtHome || !_ready) return;
            if (_offlineShown) { _offlineShown = false; _web.CoreWebView2.Navigate(_origin + "/"); return; }
            _ = _web.ExecuteScriptAsync("typeof start === 'function' && document.body.classList.contains('offline') && dispatchEvent(new Event('online'))");
        });
        Downloads = new Downloads(() => Home.Base, Cookie, () => Set.Downloads);
        Downloads.Changed += () => Later(TrayText);
        Music = new PcMusic(Set);
        var api = new ServerApi(() => Home.Base, Cookie);   // (notifications, follows, updates: at home from there too)
        Notify = new Notifier(this, api);
        Notify.GoingChanged += () => Later(TrayText);
        Updates = new Updater(this, api);
        Updates.Status += json => Later(() => { if (_ready) _ = _web.ExecuteScriptAsync($"window.ppeUpdate && ppeUpdate({json})"); });
        // the files come from the server at home where it's there, as downloads do
        // (a sign-in handed to the server: only to the web address, and only once this app has asked - AskHandOver)
        Ytm = new YtmUploads(() => Home.Base, () => Cookie(false), () => Set.Server, AskHandOver);
        Ytm.Changed += json => Later(() => { if (_ready) _ = _web.ExecuteScriptAsync($"window.ppeYtm && ppeYtm({json})"); });
        // the Samsung TV app: signed here with the person's own certificates (their passwords kept for this Windows
        // account only), the launcher's files from the server, and an update asked for with an API key passed on to here
        TvApps = new StormAmp.TvSign.SamsungTv(Settings.DataDir, StormAmp.YtmClient.Secrets.SecretStore.ForThisComputer(Settings.DataDir),
            () => Home.Base, () => Cookie(false));
        TvApps.Changed += json => Later(() => { if (_ready) _ = _web.ExecuteScriptAsync($"window.ppeTv && ppeTv({json})"); });
        TvApps.Log += t => Trace(t);
        TvApps.Start();
        // the Discord app on this PC: what the page says is playing goes there while they have it on
        Discord = new Discord(Set, new AlbumArt());
        // Rip CD: the drive read here, the disc's details and other formats from the server (at home from there too)
        Rip = new CdRip(d => new WinCdReader(d), new RipServer(api), Path.Combine(Settings.DataDir, "rip-work"), RipReports, RipDiscs);
        Storm = new StormPics(this);
        Rip.Changed += json => Later(() => { if (_ready) _ = _web.ExecuteScriptAsync($"window.ppeRip && ppeRip({json})"); });
        _tray.BalloonTipClicked += (_, _) => ToastClicked();
        _tray.BalloonTipClosed += (_, _) => { _toastAction = null; _toastTimer.Stop(); _toastTimer.Interval = 1500; _toastTimer.Start(); };
        _toastTimer.Tick += (_, _) => { _toastTimer.Stop(); _toastUp = false; NextToast(); };
        _updTimer.Tick += (_, _) => { _updTimer.Interval = 30 * 60_000; Updates.Check(); };

        _tray.Icon = Icon; _tray.Text = "StormAmp"; _tray.Visible = true;
        var menu = new ContextMenuStrip();
        menu.Items.Add("Show StormAmp", null, (_, _) => ShowFromTray()).Font = new Font(menu.Font, FontStyle.Bold);
        menu.Items.Add(new ToolStripSeparator());
        menu.Items.Add("Play / Pause", null, (_, _) => Command("toggle"));
        menu.Items.Add("Next", null, (_, _) => Command("next"));
        menu.Items.Add("Previous", null, (_, _) => Command("prev"));
        menu.Items.Add(new ToolStripSeparator());
        menu.Items.Add("Quit", null, (_, _) => Quit());
        _tray.ContextMenuStrip = menu;
        _tray.MouseClick += (_, e) => { if (e.Button == MouseButtons.Left) { if (Visible && WindowState != FormWindowState.Minimized) { Full.Set(false); Hide(); } else ShowFromTray(); } };

        _cookieTimer.Tick += (_, _) => RefreshCookie();
        _signInTimer.Tick += (_, _) => SignInTick();
        Load += async (_, _) => await Start();
    }

    protected override void SetVisibleCore(bool value)
    {
        // (started with Windows: --hidden, to the tray)
        if (_startHidden && !IsHandleCreated) { CreateHandle(); value = false; OnLoad(EventArgs.Empty); }
        base.SetVisibleCore(value);
        KeepPageAwake();
    }

    /// <summary>The page kept "visible" to Chromium while the window's hidden (in the tray, or started with Windows):
    /// otherwise a hidden WebView won't start a new song (the next in the queue, or Play from the tray), and pauses
    /// its timers. (The WinForms control turns its controller's IsVisible off with the window; turned back on here.)</summary>
    void KeepPageAwake()
    {
        if (_web.CoreWebView2 == null) return;
        try
        {
            foreach (var f in typeof(WebView2).GetFields(BindingFlags.NonPublic | BindingFlags.Instance))
                if (f.FieldType == typeof(CoreWebView2Controller) && f.GetValue(_web) is CoreWebView2Controller c && !c.IsVisible)
                    c.IsVisible = true;
        }
        catch (Exception x) { Trace("awake: " + x.Message); }
    }
    protected override void OnVisibleChanged(EventArgs e) { base.OnVisibleChanged(e); Awake.Refresh(); BeginInvoke(KeepPageAwake); }
    protected override void OnResize(EventArgs e) { base.OnResize(e); Awake?.Refresh(); }   // (minimised, or back; also called as the form's being made)

    // ------------------------------------------------------------------ full screen (FullScreen.cs)
    protected override void WndProc(ref Message m)
    {
        Full?.Before(ref m);      // (messages come before the constructor's done)
        base.WndProc(ref m);
        Full?.After(ref m);
    }
    long _f11At;
    /// <summary>F11, wherever the keyboard is in the page (WebView2 hands the app such keys first). Held down, it counts once.</summary>
    void OnWebKey(object? s, KeyEventArgs e)
    {
        if (e.KeyData != Keys.F11) return;
        e.Handled = true;
        long now = Environment.TickCount64, before = _f11At;
        _f11At = now;
        if (now - before > 1200) Full.Toggle();
    }
    protected override bool ProcessCmdKey(ref Message m, Keys k)
    {
        if (k != Keys.F11) return base.ProcessCmdKey(ref m, k);
        if (((long)m.LParam & 0x40000000) == 0) Full.Toggle();   // (the page not there yet; held down: once)
        return true;
    }

    public static Icon AppIcon()
    {
        using var s = Assembly.GetExecutingAssembly().GetManifestResourceStream("app.ico");
        return s != null ? new Icon(s) : SystemIcons.Application;
    }

    // ------------------------------------------------------------------ the window where it was
    void PlaceWindow()
    {
        var b = Set.Bounds;
        var r = b is { Length: 4 } ? new Rectangle(b[0], b[1], b[2], b[3]) : Rectangle.Empty;
        if (r.Width < 420 || r.Height < 480 || !Screen.AllScreens.Any(s => s.WorkingArea.IntersectsWith(r)))
        {
            var wa = Screen.PrimaryScreen!.WorkingArea;
            r = new Rectangle(wa.X + wa.Width / 8, wa.Y + wa.Height / 10, Math.Min(1400, wa.Width * 3 / 4), Math.Min(950, wa.Height * 4 / 5));
        }
        Bounds = r;
        if (Set.Maximized) WindowState = FormWindowState.Maximized;
    }
    void KeepPlace()
    {
        if (WindowState == FormWindowState.Minimized || !Visible || Full.On) return;   // (full screen's size is never kept as the window's)
        Set.Maximized = WindowState == FormWindowState.Maximized;
        var r = WindowState == FormWindowState.Normal ? Bounds : RestoreBounds;
        Set.Bounds = [r.X, r.Y, r.Width, r.Height];
    }
    protected override void OnResizeEnd(EventArgs e) { base.OnResizeEnd(e); KeepPlace(); try { Set.Save(); } catch { } }

    // ------------------------------------------------------------------ the tray
    protected override void OnFormClosing(FormClosingEventArgs e)
    {
        KeepPlace();
        if (!_quitting && e.CloseReason == CloseReason.UserClosing && Set.CloseToTray)
        {
            e.Cancel = true;
            Full.Set(false);   // (brought back from the tray, it's the window it was)
            Hide();
            if (!Set.ToldTray)
            {
                Set.ToldTray = true;
                _tray.ShowBalloonTip(5000, "StormAmp is still playing", "It's in the tray: click its icon to bring it back, or right-click for Quit. (Settings › App › Close to Tray)", ToolTipIcon.Info);
            }
            try { Set.Save(); } catch { }
            return;
        }
        try { Set.Save(); } catch { }
        // (audit 18 Dec: a rip under way is cancelled as its own Cancel does - what's half made cleared away, the
        // tracks done kept - and given a moment to do it, rather than cut off with its files left behind)
        if (Rip.Running)
        {
            Rip.Cancel();
            try { Rip.Wait(TimeSpan.FromSeconds(3)); } catch (AggregateException) { }
        }
        Ytm.Close();            // (syncing through this app stops with it)
        TvApps.Close();         // (automatic TV updates and the relay stop with it)
        Discord.Dispose();      // (the "Listening to" status comes off the profile, rather than sticking)
        _tray.Visible = false;
        base.OnFormClosing(e);
    }
    public void ShowFromTray()
    {
        Show();
        if (WindowState == FormWindowState.Minimized) WindowState = Set.Maximized ? FormWindowState.Maximized : FormWindowState.Normal;
        Activate();
        BringToFront();
    }
    public void Quit()
    {
        if (Downloads.Pending > 0 && MessageBox.Show(this, $"{Downloads.Pending} downloads still to come: they stop if StormAmp's closed, and carry on next time it's opened from the Downloads page.\n\nQuit anyway?",
                "Quit StormAmp?", MessageBoxButtons.YesNo, MessageBoxIcon.Question) != DialogResult.Yes) return;
        // (audit 18 Dec: a rip under way is asked about too, as downloads are)
        if (Rip.Running && MessageBox.Show(this, "A CD is being ripped: it stops if StormAmp's closed. The tracks already done stay.\n\nQuit anyway?",
                "Quit StormAmp?", MessageBoxButtons.YesNo, MessageBoxIcon.Question) != DialogResult.Yes) return;
        _quitting = true;
        Updates.Install(restart: false);   // (one downloaded and waiting: the new version from next time)
        Close();
    }
    /// <summary>Settings' Install Now: StormAmp restarts as the new version.</summary>
    public void InstallUpdate()
    {
        if (Downloads.Pending > 0 && MessageBox.Show(this, $"{Downloads.Pending} downloads still to come: they carry on after the update, from the Downloads page.\n\nUpdate now?",
                "Update StormAmp?", MessageBoxButtons.YesNo, MessageBoxIcon.Question) != DialogResult.Yes) return;
        // (audit 18 Dec: and a rip under way)
        if (Rip.Running && MessageBox.Show(this, "A CD is being ripped: it stops for the update. The tracks already done stay.\n\nUpdate now?",
                "Update StormAmp?", MessageBoxButtons.YesNo, MessageBoxIcon.Question) != DialogResult.Yes) return;
        if (!Updates.Install(restart: true)) return;
        _quitting = true;
        Close();
    }

    // ------------------------------------------------------------------ notifications (Windows' own, by the tray icon)
    readonly Queue<(string title, string text, ToolTipIcon icon, string? action)> _toasts = new();
    readonly System.Windows.Forms.Timer _toastTimer = new() { Interval = 8000 };
    bool _toastUp;
    string? _toastAction;
    /// <summary>A notification (any thread), after the one showing; <paramref name="action"/>: what clicking it does
    /// ("releases": Library › Following; "update": the page asks; null: the window shown).</summary>
    public void Toast(string title, string text, ToolTipIcon icon, string? action) => Later(() =>
    {
        // (a test copy, STORMAMP_PLAYER_DATA: each also written down, to be checked where Windows' notifications are off)
        if (Environment.GetEnvironmentVariable("STORMAMP_PLAYER_DATA") is { Length: > 0 })
            try { File.AppendAllText(Path.Combine(Settings.DataDir, "toasts.log"), $"{DateTime.Now:HH:mm:ss}\t{action}\t{title}\t{text}\n"); } catch { }
        _toasts.Enqueue((title, text, icon, action));
        if (_toasts.Count > 8) _toasts.Dequeue();
        NextToast();
    });
    void NextToast()
    {
        if (_toastUp || _toasts.Count == 0) return;
        var (title, text, icon, action) = _toasts.Dequeue();
        _toastUp = true; _toastAction = action ?? "";
        _tray.ShowBalloonTip(6000, title.Length > 63 ? title[..62] + "…" : title, text.Length > 255 ? text[..254] + "…" : (text.Length == 0 ? " " : text), icon);
        _toastTimer.Stop(); _toastTimer.Interval = 8000; _toastTimer.Start();
    }
    void ToastClicked()
    {
        var a = _toastAction; _toastAction = null;
        ShowFromTray();
        if (a == "releases" && _ready) _ = _web.ExecuteScriptAsync("window.ppeReleases && ppeReleases()");
        else if (a == "update") { Updates.Asked = true; Updates.Check(force: true); }
    }

    // ------------------------------------------------------------------ start with Windows (HKCU's Run: this user only)
    const string RUN = @"Software\Microsoft\Windows\CurrentVersion\Run", RUN_NAME = "StormAmp Player";
    static string RunCommand => $"\"{Environment.ProcessPath}\" --hidden";
    public static bool StartsWithWindows()
    {
        using var k = Microsoft.Win32.Registry.CurrentUser.OpenSubKey(RUN);
        return k?.GetValue(RUN_NAME) is string v && v.Length > 0;
    }
    public static void SetStartWithWindows(bool on)
    {
        using var k = Microsoft.Win32.Registry.CurrentUser.CreateSubKey(RUN);
        if (on) k.SetValue(RUN_NAME, RunCommand); else k.DeleteValue(RUN_NAME, false);
    }
    /// <summary>On, but for another copy of the app (moved, or a test one): this one's put there instead.</summary>
    static void KeepRunPath()
    {
        try
        {
            using var k = Microsoft.Win32.Registry.CurrentUser.OpenSubKey(RUN, true);
            if (k?.GetValue(RUN_NAME) is string v && v.Length > 0 && v != RunCommand && Environment.GetEnvironmentVariable("STORMAMP_PLAYER_DATA") is not { Length: > 0 })
                k.SetValue(RUN_NAME, RunCommand);
        }
        catch { }
    }
    readonly System.Windows.Forms.Timer _updTimer = new() { Interval = 2 * 60_000 };
    void TrayText()
    {
        var t = _title;
        if (Downloads.Pending > 0) t = $"{t} · downloading {Downloads.Pending}";
        if (Notify.Going.Length > 0) t = $"{t} · {Notify.Going}";
        _tray.Text = t.Length > 127 ? t[..126] + "…" : t;
    }
    string _title = "StormAmp";

    /// <summary>Play / Pause, Next, Previous: as the page's own buttons (player.js ppePcCmd).</summary>
    public void Command(string c)
    {
        if (_ready) _ = _web.ExecuteScriptAsync($"window.ppePcCmd && ppePcCmd({JsonSerializer.Serialize(c)})");
    }

    // ------------------------------------------------------------------ the page
    bool _started;
    async Task Start()
    {
        if (_started) return;
        _started = true;
        if (string.IsNullOrWhiteSpace(Set.Server) && !AskServerFirst()) { _quitting = true; Close(); return; }
        var env = await CoreWebView2Environment.CreateAsync(null, Path.Combine(Settings.DataDir, "WebView2"), new CoreWebView2EnvironmentOptions
        {
            // (the music, the downloads' progress and the visualiser carry on while it's in the tray or behind
            // another window; the media keys and Windows' media controls reach the page's Media Session)
            AdditionalBrowserArguments = "--disable-background-timer-throttling --disable-renderer-backgrounding " +
                "--disable-backgrounding-occluded-windows --autoplay-policy=no-user-gesture-required " +
                "--enable-features=HardwareMediaKeyHandling" +
                (Environment.GetEnvironmentVariable("STORMAMP_PLAYER_DEBUG_PORT") is { Length: > 0 } dp && int.TryParse(dp, out var port) ? $" --remote-debugging-port={port}" : ""),
        });
        await _web.EnsureCoreWebView2Async(env);
        if (Environment.GetEnvironmentVariable("STORMAMP_PLAYER_MUTED") is { Length: > 0 }) _web.CoreWebView2.IsMuted = true;   // (a test copy)
        var w = _web.CoreWebView2;
        w.Settings.IsStatusBarEnabled = false;
        // (F12 and Inspect: in a Debug build only, audit L16)
#if DEBUG
        w.Settings.AreDevToolsEnabled = true;
#else
        w.Settings.AreDevToolsEnabled = false;
#endif
        w.Settings.IsGeneralAutofillEnabled = false;
        w.Settings.IsPasswordAutosaveEnabled = false;
        w.Settings.UserAgent = w.Settings.UserAgent + " StormAmpPC/" + Application.ProductVersion.Split('+')[0];
        w.AddHostObjectToScript("pc", new Bridge(this));
        w.DocumentTitleChanged += (_, _) => { _title = string.IsNullOrWhiteSpace(w.DocumentTitle) ? "StormAmp" : w.DocumentTitle; Text = _title; TrayText(); };
        w.NewWindowRequested += OnNewWindow;
        // (the page's visualiser or a music video full screen: WebView2 fills this window with it, and covering the
        // monitor is the app's part. Until 20 Dec 2026 nothing here did it)
        w.ContainsFullScreenElementChanged += (_, _) => Full.Page(w.ContainsFullScreenElement);
        w.NavigationStarting += OnNavigating;
        w.NavigationCompleted += OnNavigated;
        w.WebMessageReceived += OnMessage;
        w.WebResourceRequested += OnResource;
        _ready = true;
        KeepPageAwake();
        await Open();
        Notify.Start();
        _updTimer.Start();
        KeepRunPath();
    }

    async Task Open()
    {
        var w = _web.CoreWebView2;
        if (_origin.Length > 0)
        {
            w.RemoveWebResourceRequestedFilter(_origin + "/__pc/*", CoreWebView2WebResourceContext.All, CoreWebView2WebResourceRequestSourceKinds.All);
            w.RemoveWebResourceRequestedFilter(_origin + "/*", CoreWebView2WebResourceContext.All, CoreWebView2WebResourceRequestSourceKinds.All);
        }
        _origin = OriginOf(Set.Server);
        w.AddWebResourceRequestedFilter(_origin + "/__pc/*", CoreWebView2WebResourceContext.All, CoreWebView2WebResourceRequestSourceKinds.All);
        // (everything of the page's: from the home address while it answers, Home.cs; HomeProxy - 2026-11-15, was
        // only the music)
        w.AddWebResourceRequestedFilter(_origin + "/*", CoreWebView2WebResourceContext.All, CoreWebView2WebResourceRequestSourceKinds.All);
        // (whether home answers, known before the page opens: at home it opens from there, even with the web
        // address down)
        await Task.WhenAny(Home.CheckNow(), Task.Delay(1200));
        if (_script != null) w.RemoveScriptToExecuteOnDocumentCreated(_script);
        _script = await w.AddScriptToExecuteOnDocumentCreatedAsync(Inject(_origin));
        RefreshCookie();
        _cookieTimer.Start();
        w.Navigate(_origin + "/");
    }
    string? _script;

    static string OriginOf(string server)
    {
        var u = new Uri(server.Trim());
        return u.GetLeftPart(UriPartial.Authority);
    }

    /// <summary>window.StormAmpPC: the bridge's calls, for the server's own pages only (not another site's,
    /// a page opened from a link), and a promise for each of its slow ones (ppePcDone).</summary>
    static string Inject(string origin) => """
        (() => {
          if (location.origin !== ORIGIN || window.top !== window || !window.chrome?.webview?.hostObjects) return;
          const h = chrome.webview.hostObjects.sync.pc;
          const M = ["version", "kbps", "saveTrack", "saveTracks", "saveStatus", "saveStatuses", "cancelSave", "cancelSaves",
            "downloadsAway", "deleteTrack", "savedTracks", "savedSizes", "freeSpace", "setDownloadLists",
            "localMusic", "localArt", "localGranted", "localSearch", "setLocalSearch", "localCall", "localPickFolder", "localAsk", "localAppSettings",
            "pcSettings", "setCloseToTray", "openDownloadFolder", "changeServer", "quit",
            "startWithWindows", "setStartWithWindows", "fullScreen", "setFullScreen", "screenAwake", "notifyPrefs", "setNotify",
            "appUpdate", "checkUpdate", "updateAskDone", "downloadUpdate", "installUpdate",
            "discord", "discordOn", "discordStatus", "setDiscord", "discordNowPlaying",
            "ytmUploads", "ytmStatus", "ytmSignIn", "ytmSignOut", "ytmUpload", "ytmUploadSongs", "ytmMoveToServer", "ytmSignInForServer", "ytmCancel",
            "rip", "ripStart", "ripStatus", "ripSetOffset", "ripCancel", "ripSkip", "ripAgain", "ripReports", "ripReport", "ripEject", "ripFolder", "ripOpenFolder",
            "stormFolder", "stormPickFolder", "stormUnlink", "stormSavePoints", "stormHostName",
            "tvSign", "tvState", "tvCall"];
          const o = {};
          for (const m of M) o[m] = (...a) => h[m](...a);
          let seq = 0; const wait = new Map();
          window.ppePcDone = (id, d) => { const w = wait.get(id); if (w) { wait.delete(id); w(d); } };
          const later = (m) => (...a) => new Promise((res) => { const id = ++seq; wait.set(id, res); h[m](id, ...a); });
          o.chooseDownloadFolder = () => later("chooseDownloadFolder")();
          o.ripScan = () => later("ripScan")(); o.ripPickFolder = () => later("ripPickFolder")(); o.ripClip = later("ripClip");
          o.fileUrl = (rk) => "/__pc/dl/" + encodeURIComponent(rk);
          Object.freeze(o);
          Object.defineProperty(window, "StormAmpPC", { value: o, enumerable: false });
        })();
        """.Replace("ORIGIN", JsonSerializer.Serialize(origin));

    void OnNavigating(object? s, CoreWebView2NavigationStartingEventArgs e)
    {
        if (Uri.TryCreate(e.Uri, UriKind.Absolute, out var o) && o.GetLeftPart(UriPartial.Authority) == _origin) { _pageNav = e.NavigationId; Awake.Ask(false); }   // (the new page says afresh)
        if (!Uri.TryCreate(e.Uri, UriKind.Absolute, out var u) || (u.Scheme != "http" && u.Scheme != "https") || u.GetLeftPart(UriPartial.Authority) == _origin) return;
        e.Cancel = true;
        // Plex's sign-in page: in the browser too, but the app then finishes signing in itself (PlexSignIn)
        if (u.Host == "app.plex.tv" && u.AbsolutePath.StartsWith("/auth")) PlexSignIn(e.Uri);
        // (another site, from a link: in the browser, not here in place of StormAmp)
        else OpenOutside(e.Uri);
    }

    // ------------------------------------------------------------------ signing in with Plex (2026-11-13)
    // As the Android app does it (MainActivity.plexSignIn): Plex's page in the browser (Google and Apple sign-in don't
    // work inside an app's WebView), told to go to the server's pc-return.html when done ("back to StormAmp"); the sign-in
    // is the app's, by the PIN cookie the page got here (/api/plex/start), so the app asks the server every few seconds
    // whether it's done (/api/plex/finish, as the TV's sign-in does), and is signed in, and comes to the front, once it is.
    // Setting up the server (plexsetup, the owner): finished when the person comes back to the window.
    string? _signIn;
    DateTime _signInUntil;
    readonly System.Windows.Forms.Timer _signInTimer = new() { Interval = 3000 };
    bool _signInAsking;

    void PlexSignIn(string url)
    {
        _signIn = url.Contains("plexsetup") ? "plexsetup" : "plexlogin";
        _signInUntil = DateTime.UtcNow.AddMinutes(15);
        var back = Uri.EscapeDataString(_origin + "/pc-return.html");
        var parts = url.Split("#?", 2);
        var frag = parts.Length > 1 ? string.Join("&", parts[1].Split('&').Select(p => p.StartsWith("forwardUrl=") ? "forwardUrl=" + back : p)) : "";
        OpenOutside(parts.Length > 1 ? parts[0] + "#?" + frag : url);
        if (_signIn == "plexlogin") { _signInTimer.Stop(); _signInTimer.Start(); }
    }

    async void SignInTick()
    {
        if (_signIn != "plexlogin" || !_ready || _signInAsking) return;
        if (DateTime.UtcNow > _signInUntil) { _signIn = null; _signInTimer.Stop(); return; }
        _signInAsking = true;
        try
        {
            // (asked by the page, so the session cookie lands in it; through DevTools' evaluate, which waits for the
            // answer: ExecuteScriptAsync doesn't wait for a promise)
            var js = "fetch('/api/plex/finish', {method: 'POST', headers: {'Content-Type': 'application/json', 'X-PPE': '1'}, body: '{}'})" +
                ".then(async (r) => JSON.stringify({s: r.status, e: (await r.json().catch(() => ({}))).error || ''}), () => JSON.stringify({s: 0}))";
            var r = await _web.CoreWebView2.CallDevToolsProtocolMethodAsync("Runtime.evaluate",
                new JsonObject { ["expression"] = js, ["awaitPromise"] = true, ["returnByValue"] = true }.ToJsonString());
            var o = JsonNode.Parse(JsonNode.Parse(r)?["result"]?["value"]?.GetValue<string>() ?? "{}");
            int st = o?["s"]?.GetValue<int>() ?? 0;
            if (st == 0 || st == 401 || _signIn != "plexlogin") return;           // (not signed in on Plex's page yet; or no answer)
            _signIn = null; _signInTimer.Stop();
            if (st == 200) { _web.CoreWebView2.Navigate(_origin + "/"); ShowFromTray(); }
            else
            {
                ShowFromTray();
                _ = _web.ExecuteScriptAsync($"window.showLogin && showLogin({JsonSerializer.Serialize(o?["e"]?.GetValue<string>() ?? "Couldn't sign in")}); document.querySelector('#plexBtn') && (document.querySelector('#plexBtn').disabled = false)");
            }
        }
        catch { }
        finally { _signInAsking = false; }
    }

    protected override void OnActivated(EventArgs e)
    {
        base.OnActivated(e);
        if (_signIn == "plexsetup" && _ready)
        {
            _signIn = null;
            _web.CoreWebView2.Navigate(_origin + "/?plexsetup=1");
        }
        else if (_signIn == "plexlogin") SignInTick();     // (back from the browser: asked now)
    }

    void OnNewWindow(object? s, CoreWebView2NewWindowRequestedEventArgs e)
    {
        // StormAmp's own (the dashboard): a window of its own, signed in the same; anything else: in the browser
        if (Uri.TryCreate(e.Uri, UriKind.Absolute, out var u) && u.GetLeftPart(UriPartial.Authority) == _origin) return;
        e.Handled = true;
        // (only web addresses: any other scheme went to Windows' shell as it was, search-ms:, file:// and the like,
        // audit 2026-11-17)
        if (u == null || (u.Scheme != Uri.UriSchemeHttp && u.Scheme != Uri.UriSchemeHttps)) return;
        OpenOutside(e.Uri);
    }

    public static void OpenOutside(string target)
    {
        // (a test copy: STORMAMP_PLAYER_NO_BROWSER writes down what it would have opened instead)
        if (Environment.GetEnvironmentVariable("STORMAMP_PLAYER_NO_BROWSER") is { Length: > 0 })
        {
            try { File.AppendAllText(Path.Combine(Settings.DataDir, "opened.log"), target + "\n"); } catch { }
            return;
        }
        try { Process.Start(new ProcessStartInfo(target) { UseShellExecute = true }); } catch { }
    }

    void OnNavigated(object? s, CoreWebView2NavigationCompletedEventArgs e)
    {
        if (e.IsSuccess || e.WebErrorStatus == CoreWebView2WebErrorStatus.OperationCanceled) return;
        // (only the server's page not opening: not the "can't be reached" page itself, cut short by the next one - which
        // would show it again, and again, for ever)
        if (e.NavigationId != _pageNav) return;
        // (the server out of reach and nothing kept of the page yet: say so, with Retry and Change Server)
        var html = OfflinePage().Replace("{{SERVER}}", WebUtility.HtmlEncode(Set.Server)).Replace("{{WHY}}", e.WebErrorStatus == CoreWebView2WebErrorStatus.Unknown ? "" : WebUtility.HtmlEncode(e.WebErrorStatus.ToString()));
        _web.CoreWebView2.NavigateToString(html);
        _offlineShown = true;
        Home.Check();                                     // (at home after all? Then it opens from there: Home.Changed)
    }
    volatile bool _offlineShown;
    ulong _pageNav;                                       // (the latest navigation to the server's page)
    static string OfflinePage()
    {
        using var st = Assembly.GetExecutingAssembly().GetManifestResourceStream("offline.html");
        return st == null ? "<p>StormAmp can't be reached.</p>" : new StreamReader(st).ReadToEnd();
    }
    void OnMessage(object? s, CoreWebView2WebMessageReceivedEventArgs e)
    {
        // (only the page of ours above: NavigateToString's)
        if (e.Source != "about:blank") return;
        var m = e.TryGetWebMessageAsString();
        if (m == "retry") _web.CoreWebView2.Navigate(_origin + "/");
        else if (m == "server") AskServer();
        else if (m == "unfull") Full.Set(false);
    }

    // ------------------------------------------------------------------ /__pc/: downloads and the PC's songs, from their files
    void OnResource(object? s, CoreWebView2WebResourceRequestedEventArgs e)
    {
        var env = _web.CoreWebView2.Environment;
        try
        {
            var u = new Uri(e.Request.Uri);
            if (u.GetLeftPart(UriPartial.Authority) != _origin) return;
            var p = Uri.UnescapeDataString(u.AbsolutePath);
            if (!p.StartsWith("/__pc/"))
            {
                if (!Home.AtHome) _ = Home.Base;           // (away: asked again whether home answers, every 15 s at most)
                if (Home.AtHome && ByHome(p) && !string.Equals(Home.Address, _origin, StringComparison.OrdinalIgnoreCase))
                {
                    _offlineShown = false;
                    HomeProxy(e, u.PathAndQuery);
                }
                return;                                   // (else: from the web address, as the page asked)
            }
            string? file = null;
            if (p.StartsWith("/__pc/dl/")) file = Downloads.File(p["/__pc/dl/".Length..]);
            else if (p.StartsWith("/__pc/l/") && long.TryParse(p["/__pc/l/".Length..], out var id)) file = Music.FileFor(id);
            else if (p.StartsWith("/__pc/storm/")) file = Storm.FileFor(p["/__pc/storm/".Length..]);   // (a linked-folder picture: StormPics.cs)
            if (file == null) { e.Response = env.CreateWebResourceResponse(null, 404, "Not Found", "Cache-Control: no-store"); return; }
            e.Response = FileResponse(env, file, e.Request.Headers.Contains("Range") ? e.Request.Headers.GetHeader("Range") : null);
        }
        catch (Exception x)
        {
            e.Response = env.CreateWebResourceResponse(null, 500, "Error", "Cache-Control: no-store");
            Debug.WriteLine(x);
        }
    }

    // ------------------------------------------------------------------ the music from the home address
    static readonly HttpClient HomeHttp = new(new SocketsHttpHandler { UseCookies = false, AllowAutoRedirect = false, ConnectTimeout = TimeSpan.FromSeconds(5) })
        { Timeout = Timeout.InfiniteTimeSpan };

    /// <summary>Paths that always go to the web address: sign-ins coming back from Tidal and Spotify (a redirect, which
    /// a reply made here can't be), share links (for other people), and a YouTube Music sign-in being handed over (the
    /// server only takes that over https).</summary>
    static bool ByHome(string path) =>
        !(path.StartsWith("/tidal/") || path.StartsWith("/spotify/") || path.StartsWith("/link/") || path.StartsWith("/api/ytm/session"));

    static readonly HashSet<string> NotPassed = new(StringComparer.OrdinalIgnoreCase)
        { "Host", "Cookie", "Connection", "Content-Length", "Transfer-Encoding", "Accept-Encoding", "Content-Type", "Expect" };

    /// <summary>The page's request (2026-11-15: anything of the page's; it was only the songs) asked of the home address
    /// instead: the same method, headers and body, signed in the same (the page's cookies), and any cookie the answer sets
    /// kept as the page's. If that can't connect, a request without a body is left to go to the web address after all;
    /// one with a body may have got there, so it isn't sent again: it fails as the page's own would have.</summary>
    async void HomeProxy(CoreWebView2WebResourceRequestedEventArgs e, string pathAndQuery)
    {
        var deferral = e.GetDeferral();
        var w = _web.CoreWebView2;
        var env = w.Environment;
        try
        {
            var method = e.Request.Method;
            byte[]? body = null;
            if (e.Request.Content != null)
            {
                using var ms = new MemoryStream();
                await e.Request.Content.CopyToAsync(ms);
                body = ms.ToArray();
            }
            string? cookie;
            try
            {
                var l = await w.CookieManager.GetCookiesAsync(_origin + "/");
                cookie = l.Count == 0 ? null : string.Join("; ", l.Select(c => c.Name + "=" + c.Value));
            }
            catch { cookie = _cookie; }
            HttpRequestMessage Ask()
            {
                var req = new HttpRequestMessage(new HttpMethod(method), Home.Address + pathAndQuery);
                if (cookie != null) req.Headers.TryAddWithoutValidation("Cookie", cookie);
                req.Headers.TryAddWithoutValidation("X-StormAmp-Origin", _origin);
                foreach (var h in e.Request.Headers)
                    if (!NotPassed.Contains(h.Key)) req.Headers.TryAddWithoutValidation(h.Key, h.Value);
                if (body != null)
                {
                    req.Content = new ByteArrayContent(body);
                    if (e.Request.Headers.Contains("Content-Type"))
                        req.Content.Headers.TryAddWithoutValidation("Content-Type", e.Request.Headers.GetHeader("Content-Type"));
                }
                return req;
            }
            HttpResponseMessage r;
            try { r = await HomeHttp.SendAsync(Ask(), HttpCompletionOption.ResponseHeadersRead); }
            catch (HttpRequestException x1) when (body == null)
            {
                Trace("home: failed once " + x1.Message);   // (asked once more: one hiccup isn't leaving home)
                try { r = await HomeHttp.SendAsync(Ask(), HttpCompletionOption.ResponseHeadersRead); }
                catch (HttpRequestException x) { Trace("home: failed " + x.Message); Home.Failed(); return; }   // (this one from the web address)
            }
            catch (HttpRequestException x)
            {
                Trace("home: failed " + x.Message);
                Home.Failed();
                e.Response = env.CreateWebResourceResponse(null, 502, "Bad Gateway", "Cache-Control: no-store");
                return;
            }
            Trace($"home: {(int)r.StatusCode} {method} {pathAndQuery}");
            var head = new System.Text.StringBuilder();
            foreach (var h in r.Headers.Concat(r.Content.Headers))
            {
                if (h.Key.Equals("Set-Cookie", StringComparison.OrdinalIgnoreCase))
                {
                    foreach (var v in h.Value) KeepCookie(v);
                    continue;
                }
                if (h.Key.Equals("Transfer-Encoding", StringComparison.OrdinalIgnoreCase)) continue;
                head.Append(h.Key).Append(": ").Append(string.Join(", ", h.Value)).Append("\r\n");
            }
            e.Response = env.CreateWebResourceResponse(await r.Content.ReadAsStreamAsync(), (int)r.StatusCode, r.ReasonPhrase ?? "", head.ToString());
        }
        catch (Exception x) { Trace("home: " + x); }
        finally { deferral.Complete(); }
    }

    /// <summary>A cookie the home address set (a sign-in, say), kept as the page's own address's.</summary>
    void KeepCookie(string setCookie)
    {
        try
        {
            var parts = setCookie.Split(';').Select(x => x.Trim()).ToArray();
            int eq = parts[0].IndexOf('=');
            if (eq <= 0) return;
            string name = parts[0][..eq], value = parts[0][(eq + 1)..], path = "/";
            long? maxAge = null; bool httpOnly = false; var same = CoreWebView2CookieSameSiteKind.Lax;
            foreach (var a in parts.Skip(1))
            {
                var kv = a.Split('=', 2);
                var k = kv[0].Trim().ToLowerInvariant(); var v = kv.Length > 1 ? kv[1].Trim() : "";
                if (k == "path" && v.Length > 0) path = v;
                else if (k == "max-age" && long.TryParse(v, out var m)) maxAge = m;
                else if (k == "httponly") httpOnly = true;
                else if (k == "samesite") same = v.ToLowerInvariant() switch { "strict" => CoreWebView2CookieSameSiteKind.Strict, "none" => CoreWebView2CookieSameSiteKind.None, _ => CoreWebView2CookieSameSiteKind.Lax };
            }
            var cm = _web.CoreWebView2.CookieManager;
            if (maxAge is <= 0) cm.DeleteCookies(name, _origin + "/");
            else
            {
                var c = cm.CreateCookie(name, value, new Uri(_origin).Host, path);
                c.IsHttpOnly = httpOnly; c.SameSite = same; c.IsSecure = _origin.StartsWith("https:");
                if (maxAge is long ma) c.Expires = DateTime.Now.AddSeconds(ma);
                cm.AddOrUpdateCookie(c);
            }
            Trace("home: cookie kept " + name);
            RefreshCookie();
        }
        catch (Exception x) { Trace("home: cookie " + x.Message); }
    }

    /// <summary>(a test copy, STORMAMP_PLAYER_DATA: what happened, in trace.log there)</summary>
    static void Trace(string what)
    {
        if (Environment.GetEnvironmentVariable("STORMAMP_PLAYER_DATA") is { Length: > 0 })
            try { File.AppendAllText(Path.Combine(Settings.DataDir, "trace.log"), $"{DateTime.Now:HH:mm:ss.fff} {what}{Environment.NewLine}"); } catch { }
    }

    const long CHUNK = 8L << 20;   // (a range at most this long at a time: the player asks on for the rest)
    static CoreWebView2WebResourceResponse FileResponse(CoreWebView2Environment env, string file, string? range)
    {
        var fs = new FileStream(file, FileMode.Open, FileAccess.Read, FileShare.ReadWrite | FileShare.Delete, 1 << 16);
        long len = fs.Length;
        var type = TypeOf(file, fs);
        var head = $"Content-Type: {type}\r\nAccept-Ranges: bytes\r\nCache-Control: no-store";
        if (range != null && range.StartsWith("bytes="))
        {
            var r = range[6..].Split(',')[0].Split('-');
            long a, b;
            if (r[0].Length == 0) { a = Math.Max(0, len - long.Parse(r[1])); b = len - 1; }
            else { a = long.Parse(r[0]); b = r.Length > 1 && r[1].Length > 0 ? Math.Min(long.Parse(r[1]), len - 1) : len - 1; }
            if (a >= len || a > b)
            {
                fs.Dispose();
                return env.CreateWebResourceResponse(null, 416, "Range Not Satisfiable", $"Content-Range: bytes */{len}\r\nCache-Control: no-store");
            }
            b = Math.Min(b, a + CHUNK - 1);
            fs.Position = a;
            var part = new Slice(fs, b - a + 1);
            return env.CreateWebResourceResponse(part, 206, "Partial Content", $"{head}\r\nContent-Range: bytes {a}-{b}/{len}\r\nContent-Length: {b - a + 1}");
        }
        return env.CreateWebResourceResponse(fs, 200, "OK", $"{head}\r\nContent-Length: {len}");
    }

    /// <summary>The file's sound type: by its name, else (a download, named by its ratingKey) by its first bytes.</summary>
    static string TypeOf(string file, FileStream fs)
    {
        switch (Path.GetExtension(file).ToLowerInvariant())
        {
            case ".mp3": return "audio/mpeg";
            case ".flac": return "audio/flac";
            case ".m4a": case ".aac": case ".m4b": return "audio/mp4";
            case ".ogg": case ".oga": case ".opus": return "audio/ogg";
            case ".wav": return "audio/wav";
            case ".webm": return "audio/webm";
            case ".jpg": case ".jpeg": return "image/jpeg";
            case ".png": return "image/png";
            case ".webp": return "image/webp";
            case ".gif": return "image/gif";
        }
        var b = new byte[12];
        int n = fs.Read(b, 0, 12); fs.Position = 0;
        if (n >= 4 && b[0] == 'f' && b[1] == 'L' && b[2] == 'a' && b[3] == 'C') return "audio/flac";
        if (n >= 4 && b[0] == 'O' && b[1] == 'g' && b[2] == 'g' && b[3] == 'S') return "audio/ogg";
        if (n >= 4 && b[0] == 'R' && b[1] == 'I' && b[2] == 'F' && b[3] == 'F') return "audio/wav";
        if (n >= 8 && b[4] == 'f' && b[5] == 't' && b[6] == 'y' && b[7] == 'p') return "audio/mp4";
        if (n >= 4 && b[0] == 0x1A && b[1] == 0x45 && b[2] == 0xDF && b[3] == 0xA3) return "audio/webm";
        if (n >= 3 && ((b[0] == 'I' && b[1] == 'D' && b[2] == '3') || (b[0] == 0xFF && (b[1] & 0xE0) == 0xE0))) return "audio/mpeg";
        return "application/octet-stream";
    }

    /// <summary>Part of a file, from where it's at, so far.</summary>
    sealed class Slice(Stream inner, long length) : Stream
    {
        long _left = length;
        public override bool CanRead => true; public override bool CanSeek => false; public override bool CanWrite => false;
        public override long Length => length; public override long Position { get => length - _left; set => throw new NotSupportedException(); }
        public override int Read(byte[] buffer, int offset, int count)
        {
            if (_left <= 0) return 0;
            int k = inner.Read(buffer, offset, (int)Math.Min(count, _left));
            _left -= k; return k;
        }
        public override void Flush() { }
        public override long Seek(long o, SeekOrigin s) => throw new NotSupportedException();
        public override void SetLength(long v) => throw new NotSupportedException();
        public override void Write(byte[] b, int o, int c) => throw new NotSupportedException();
        protected override void Dispose(bool d) { if (d) inner.Dispose(); base.Dispose(d); }
    }

    // ------------------------------------------------------------------ the sign-in cookie, for the downloads
    readonly ManualResetEventSlim _cookieRead = new(false);
    async void RefreshCookie()
    {
        if (!_ready || _origin.Length == 0) return;
        try
        {
            var l = await _web.CoreWebView2.CookieManager.GetCookiesAsync(_origin + "/");
            _cookie = l.Count == 0 ? null : string.Join("; ", l.Select(c => c.Name + "=" + c.Value));
        }
        catch { }
        finally { _cookieRead.Set(); }
    }
    /// <summary>For a download (any thread): the cookie as last read; <paramref name="fresh"/>: read afresh first (a 401).</summary>
    string? Cookie(bool fresh)
    {
        if (fresh && IsHandleCreated)
        {
            _cookieRead.Reset();
            try { BeginInvoke(RefreshCookie); } catch { return _cookie; }
            _cookieRead.Wait(5000);
        }
        return _cookie;
    }

    // ------------------------------------------------------------------ for the bridge
    public void Later(Action a) { if (!IsDisposed) try { BeginInvoke(a); } catch (InvalidOperationException) { } }
    /// <summary>An answer to the page: fn(id, json) (ppeLocalDone, ppePcDone).</summary>
    public void Tell(string fn, int id, string json) => Later(() =>
    {
        if (_ready) _ = _web.ExecuteScriptAsync($"window.{fn} && {fn}({id}, {json})");
    });

    public string PickMusicFolder()
    {
        using var d = new FolderBrowserDialog
        {
            Description = "Choose a folder your music is in. Only the folders you choose are read, and nothing about them is sent to StormAmp.",
            UseDescriptionForTitle = true, ShowNewFolderButton = false,
            InitialDirectory = Set.MusicFolders.LastOrDefault() ?? Environment.GetFolderPath(Environment.SpecialFolder.MyMusic),
        };
        if (d.ShowDialog(this) != DialogResult.OK || string.IsNullOrEmpty(d.SelectedPath)) return """{"cancelled":true}""";
        var path = d.SelectedPath;
        if (Path.GetPathRoot(path)?.TrimEnd('\\') == path.TrimEnd('\\'))
            return new JsonObject { ["error"] = "Choose the folder your music is in, not a whole drive" }.ToJsonString();
        Music.AddFolder(path);
        Music.Forget();
        return new JsonObject { ["ok"] = true, ["name"] = path }.ToJsonString();
    }

    /// <summary>Rip To Folder's folder chosen: {ok, folder} or {cancelled} or {error}.</summary>
    public string PickRipFolder()
    {
        using var d = new FolderBrowserDialog
        {
            Description = "Choose the folder ripped CDs go in", UseDescriptionForTitle = true, ShowNewFolderButton = true,
            InitialDirectory = Directory.Exists(Set.Rips) ? Set.Rips : Environment.GetFolderPath(Environment.SpecialFolder.MyMusic),
        };
        if (d.ShowDialog(this) != DialogResult.OK || string.IsNullOrEmpty(d.SelectedPath)) return """{"cancelled":true}""";
        var to = d.SelectedPath;
        if (Path.GetFullPath(to).TrimEnd('\\').StartsWith(Path.GetFullPath(Downloads.Where).TrimEnd('\\'), StringComparison.OrdinalIgnoreCase))
            return new JsonObject { ["error"] = "That's StormAmp's download folder: choose another for rips" }.ToJsonString();
        Set.RipFolder = string.Equals(to, Settings.DefaultRips, StringComparison.OrdinalIgnoreCase) ? "" : to;
        Set.Save();
        return new JsonObject { ["ok"] = true, ["folder"] = Set.Rips }.ToJsonString();
    }

    public string ChooseDownloadFolder()
    {
        using var d = new FolderBrowserDialog
        {
            Description = "Choose an empty folder for StormAmp's downloaded songs", UseDescriptionForTitle = true, ShowNewFolderButton = true,
            InitialDirectory = Downloads.Where,
        };
        if (d.ShowDialog(this) != DialogResult.OK || string.IsNullOrEmpty(d.SelectedPath)) return """{"cancelled":true}""";
        var to = d.SelectedPath;
        if (string.Equals(Path.GetFullPath(to).TrimEnd('\\'), Path.GetFullPath(Downloads.Where).TrimEnd('\\'), StringComparison.OrdinalIgnoreCase))
            return """{"cancelled":true}""";
        if (Music.Granted && Set.MusicFolders.Any(m => Path.GetFullPath(to).StartsWith(Path.GetFullPath(m), StringComparison.OrdinalIgnoreCase)))
            return new JsonObject { ["error"] = "That's in one of your music folders: choose a folder of its own for downloads" }.ToJsonString();
        // (the download folder is StormAmp's own: it replaces and deletes what's in it by name, so it only takes an
        // empty folder, or one that was a download folder before, 2026-11-21)
        if (!StormAmpPlayer.Downloads.FitFor(to))
            return new JsonObject { ["error"] = "Choose an empty folder: StormAmp keeps only its own downloads there, and that one has other things in it" }.ToJsonString();
        try
        {
            // (only the songs StormAmp downloaded move: anything else in either folder is left alone)
            int moved = Downloads.MoveTo(to, () =>
            {
                var previous = Set.DownloadFolder;
                Set.DownloadFolder = string.Equals(to, Settings.DefaultDownloads, StringComparison.OrdinalIgnoreCase) ? "" : to;
                try { Set.Save(); }
                catch { Set.DownloadFolder = previous; throw; }
            });
            return new JsonObject { ["ok"] = true, ["path"] = to, ["moved"] = moved }.ToJsonString();
        }
        catch (Exception e) { return new JsonObject { ["error"] = e.Message }.ToJsonString(); }
    }

    /// <summary>Asked by this app itself, not the page, before your YouTube Music sign-in goes to StormAmp's server
    /// (Kept by StormAmp): the page is the server's, so only this window can say it's really you asking. No: nothing
    /// is handed over (audit 2026-11-27).</summary>
    Task<bool> AskHandOver(string to)
    {
        var said = new TaskCompletionSource<bool>(TaskCreationOptions.RunContinuationsAsynchronously);
        void Ask()
        {
            try
            {
                if (WindowState == FormWindowState.Minimized) WindowState = FormWindowState.Normal;
                Activate();
                said.TrySetResult(MessageBox.Show(this,
                    $"Give your YouTube Music sign-in to StormAmp at {to}?\n\nStormAmp's server keeps it from now on and uses it "
                    + "for your uploads. It's as good as your Google account for YouTube, so only say Yes if you asked for "
                    + "Kept by StormAmp just now.",
                    "StormAmp", MessageBoxButtons.YesNo, MessageBoxIcon.Question, MessageBoxDefaultButton.Button2) == DialogResult.Yes);
            }
            catch (Exception) { said.TrySetResult(false); }
        }
        if (IsDisposed) return Task.FromResult(false);
        try { BeginInvoke(Ask); } catch (InvalidOperationException) { return Task.FromResult(false); }
        return said.Task;
    }

    // ------------------------------------------------------------------ the server's address
    bool AskServerFirst()
    {
        var guess = "";
        try
        {
            using var h = new HttpClient { Timeout = TimeSpan.FromSeconds(2) };
            if (h.GetAsync("http://localhost:8765/api/find").Result.IsSuccessStatusCode) guess = "http://localhost:8765";
        }
        catch { }
        var s = ServerDialog.Ask(this, guess, "", Set);
        if (s == null) return false;
        Set.Use(s.Value.web, s.Value.home); Set.Save();
        Home.Check();
        return true;
    }
    public async void AskServer()
    {
        var s = ServerDialog.Ask(this, Set.Server, Set.HomeServer, Set);
        if (s == null) return;
        bool webSame = s.Value.web == Set.Server;
        Set.Use(s.Value.web, s.Value.home); Set.Save();
        Home.Check();
        if (webSame) { _web.CoreWebView2?.Navigate(_origin + "/"); return; }
        if (_ready) await Open();
    }
}

/// <summary>StormAmp's addresses: asked the first time, and from Settings › App › Server (or the "can't be reached"
/// page). The web one, and (if there is one) the same server's address at home, used for the music while it answers.</summary>
static class ServerDialog
{
    static string? Clean(string text, out string? error)
    {
        error = null;
        var s = text.Trim().TrimEnd('/');
        if (s.Length == 0) return "";
        if (!s.Contains("://")) s = "http://" + s;
        if (!Uri.TryCreate(s, UriKind.Absolute, out var u) || (u.Scheme != "http" && u.Scheme != "https") || string.IsNullOrEmpty(u.Host))
        { error = "that isn't an address, like music.example.com, or 192.168.1.10 with port 8765 (a port is at most 65535)"; return null; }
        return u.GetLeftPart(UriPartial.Authority);
    }

    /// <summary>A plain http:// address that isn't on this PC or the home network (10.x, 172.16-31.x, 192.168.x,
    /// 127.x, link-local, 100.64-127.x (Tailscale and the like), IPv6 loopback/ULA/link-local, localhost, *.local,
    /// *.lan, *.home.arpa, *.internal, *.ts.net, a name with no dot): the sign-in and the music would cross the
    /// internet unencrypted. The same list as the phone app's (Server.kt privateHost).</summary>
    internal static bool PublicHttp(string address)
    {
        if (!Uri.TryCreate(address, UriKind.Absolute, out var u) || u.Scheme != "http") return false;
        var host = u.IdnHost.Trim('[', ']').TrimEnd('.').ToLowerInvariant();
        if (System.Net.IPAddress.TryParse(host, out var ip))
        {
            if (ip.IsIPv4MappedToIPv6) ip = ip.MapToIPv4();
            if (System.Net.IPAddress.IsLoopback(ip)) return false;
            if (ip.AddressFamily == System.Net.Sockets.AddressFamily.InterNetworkV6)
                return !(ip.IsIPv6LinkLocal || ip.IsIPv6SiteLocal || (ip.GetAddressBytes()[0] & 0xFE) == 0xFC);
            var b = ip.GetAddressBytes();
            return !(b[0] == 10 || (b[0] == 172 && b[1] >= 16 && b[1] <= 31) || (b[0] == 192 && b[1] == 168)
                || (b[0] == 169 && b[1] == 254) || b[0] == 127 || (b[0] == 100 && b[1] >= 64 && b[1] <= 127));
        }
        return !(host == "localhost" || !host.Contains('.')
            || new[] { ".localhost", ".local", ".lan", ".home.arpa", ".internal", ".ts.net" }.Any(host.EndsWith));
    }

    /// <summary>Asked when an address is a public plain http:// one: true to keep it anyway.</summary>
    static bool UseAnyway(Form owner, string address)
    {
        var use = new TaskDialogButton("Use Anyway");
        var back = new TaskDialogButton("Go Back");
        var page = new TaskDialogPage
        {
            Caption = "StormAmp Server", Icon = TaskDialogIcon.Warning,
            Heading = "This address isn't encrypted",
            Text = $"{address} is on the internet but starts http://, not https://, so your sign-in and your music would " +
                   "travel unencrypted: anyone on the way (public Wi-Fi, say) could read them.\n\n" +
                   "Use the https:// address if your server has one.",
            Buttons = { back, use }, DefaultButton = back,
        };
        return TaskDialog.ShowDialog(owner, page) == use;
    }

    public static (string web, string home)? Ask(IWin32Window? owner, string now, string homeNow, Settings set)
    {
        using var f = new Form
        {
            Text = "StormAmp Server", FormBorderStyle = FormBorderStyle.FixedDialog, MaximizeBox = false, MinimizeBox = false,
            StartPosition = owner == null ? FormStartPosition.CenterScreen : FormStartPosition.CenterParent, ClientSize = new Size(460, 262),
            Icon = MainForm.AppIcon(),
        };
        // (laid out at 100%, then scaled as a whole to the screen's: without the first size it never was, and text was cut off)
        f.SuspendLayout();
        f.AutoScaleDimensions = new SizeF(96, 96); f.AutoScaleMode = AutoScaleMode.Dpi;
        var l = new Label { Text = "The address of your StormAmp server. The usual port is 8765; leave it empty for an address that has none, like music.example.com:", Left = 14, Top = 12, Width = 430, Height = 36 };
        // each address: http:// or https:// from a drop-down, then the rest typed; one typed or pasted with its
        // http:// or https:// has that moved into the drop-down (23 Dec 2026, the user's ask), and its port into the
        // port box, which can be left empty
        var ts = new ComboBox { DropDownStyle = ComboBoxStyle.DropDownList, Left = 14, Top = 54, Width = 82, AccessibleName = "StormAmp's address: http or https" };
        var t = new TextBox { Left = 102, Top = 54, Width = 262, AccessibleName = "StormAmp's address" };
        var tp = new TextBox { Left = 372, Top = 54, Width = 72, MaxLength = 5, PlaceholderText = "Port", AccessibleName = "StormAmp's port (usually 8765; leave it empty for none)" };
        var lh = new Label { Text = "Home Address (optional): the same server on your home network, e.g. http://, 192.168.1.10 and port 8765. While it answers, the music comes straight from there. Leave it empty for none.", Left = 14, Top = 90, Width = 430, Height = 52 };
        var ths = new ComboBox { DropDownStyle = ComboBoxStyle.DropDownList, Left = 14, Top = 146, Width = 82, AccessibleName = "Home Address: http or https" };
        var th = new TextBox { Left = 102, Top = 146, Width = 262, PlaceholderText = "e.g. 192.168.1.10", AccessibleName = "Home Address" };
        var thp = new TextBox { Left = 372, Top = 146, Width = 72, MaxLength = 5, PlaceholderText = "Port", AccessibleName = "Home Address port (usually 8765; leave it empty for none)" };
        Scheme(ts, t, tp, now, "https://");
        Scheme(ths, th, thp, homeNow, "http://");
        var err = new Label { Left = 14, Top = 178, Width = 430, Height = 34, ForeColor = Color.Firebrick };
        var ok = new Button { Text = "Connect", Left = 268, Top = 222, Width = 84, DialogResult = DialogResult.None };
        var cancel = new Button { Text = "Cancel", Left = 360, Top = 222, Width = 84, DialogResult = DialogResult.Cancel };
        (string, string)? got = null;
        ok.Click += (_, _) =>
        {
            var web = Clean(Whole(ts, t, tp), out var e1);
            if (web == null) { err.Text = "StormAmp's address: " + e1; return; }
            if (web.Length == 0) { err.Text = "StormAmp's address is needed (the Home Address is extra)"; return; }
            var home = Clean(Whole(ths, th, thp), out var e2);
            if (home == null) { err.Text = "Home Address: " + e2; return; }
            foreach (var a in new[] { web, home }.Distinct())
                if (PublicHttp(a) && !UseAnyway(f, a)) { err.Text = "Not encrypted: " + a + " (an https:// address is safer)"; return; }
            got =(web, home == web ? "" : home); f.DialogResult = DialogResult.OK;
        };
        f.Controls.AddRange([l, ts, t, tp, lh, ths, th, thp, err, ok, cancel]);
        // the servers used before (not the one in use): picking one fills in its addresses, Connect then goes there
        List<SavedServer> Others() => (set.Servers ?? new()).Where(s => s != null && !string.Equals(s.Web, set.Server, StringComparison.OrdinalIgnoreCase)).ToList();
        if (Others().Count > 0)
        {
            const int Room = 58;
            foreach (Control c in f.Controls) c.Top += Room;
            f.ClientSize = new Size(f.ClientSize.Width, f.ClientSize.Height + Room);
            var ls = new Label { Text = "Saved Servers:", Left = 14, Top = 12, Width = 430, Height = 18 };
            var pick = new ComboBox { DropDownStyle = ComboBoxStyle.DropDownList, Left = 14, Top = 32, Width = 338, AccessibleName = "Saved servers" };
            var forget = new Button { Text = "Forget", Left = 360, Top = 31, Width = 84, Enabled = false };
            void Fill() { pick.Items.Clear(); pick.Items.Add("Choose…"); foreach (var s in Others()) pick.Items.Add(s.Web); pick.SelectedIndex = 0; }
            Fill();
            pick.SelectedIndexChanged += (_, _) =>
            {
                var s = Others().ElementAtOrDefault(pick.SelectedIndex - 1);
                forget.Enabled = pick.SelectedIndex > 0 && s != null;
                if (pick.SelectedIndex > 0 && s != null) { Put(ts, t, tp, s.Web); Put(ths, th, thp, s.Home); err.Text = ""; }
            };
            forget.Click += (_, _) =>
            {
                if (pick.SelectedIndex > 0) { set.Forget((string)pick.SelectedItem!); set.Save(); }
                Put(ts, t, tp, now); Put(ths, th, thp, homeNow);
                Fill();
            };
            f.Controls.AddRange([ls, pick, forget]);
        }
        f.AcceptButton = ok; f.CancelButton = cancel;
        f.ResumeLayout(true);
        return f.ShowDialog(owner) == DialogResult.OK ? got : null;
    }

    static readonly System.Text.RegularExpressions.Regex SchemeAt = new(@"^\s*(https?)://", System.Text.RegularExpressions.RegexOptions.IgnoreCase);

    static readonly System.Text.RegularExpressions.Regex PortAt = new(@"^([^/?#]*[^:/?#]):(\d{1,5})(?=$|[/?#])");

    /// <summary>A whole address put in the three: scheme, name and port (empty if it has none).</summary>
    static void Put(ComboBox pick, TextBox box, TextBox port, string? value)
    {
        box.Text = value ?? "";                              // (its http:// or https:// goes into the drop-down: TextChanged)
        port.Text = "";
        PortOut(box, port);
    }

    /// <summary>A ":port" after the name moved into the port box.</summary>
    static void PortOut(TextBox box, TextBox port)
    {
        var m = PortAt.Match(box.Text.Trim());
        if (!m.Success) return;
        port.Text = m.Groups[2].Value;
        box.Text = m.Groups[1].Value + box.Text.Trim()[m.Length..];
    }

    /// <summary>A scheme drop-down, its box and its port box: filled from a whole address; an http:// or https:// typed or
    /// pasted into the box is moved into the drop-down, and a port after the name into the port box once the box is left.</summary>
    static void Scheme(ComboBox pick, TextBox box, TextBox port, string value, string dflt)
    {
        pick.Items.AddRange(["http://", "https://"]);
        pick.SelectedItem = dflt;
        box.TextChanged += (_, _) =>
        {
            var m = SchemeAt.Match(box.Text);
            if (!m.Success) return;
            pick.SelectedItem = m.Groups[1].Value.ToLowerInvariant() + "://";
            var at = Math.Max(0, box.SelectionStart - m.Length);
            box.Text = box.Text[m.Length..];
            box.SelectionStart = Math.Min(at, box.Text.Length);
        };
        box.Leave += (_, _) => PortOut(box, port);
        port.KeyPress += (_, e) => { if (!char.IsControl(e.KeyChar) && !char.IsAsciiDigit(e.KeyChar)) e.Handled = true; };
        Put(pick, box, port, value);
    }

    /// <summary>The whole address: the drop-down's scheme, what's typed, and the port if there is one ("" with no name).
    /// Read without changing the boxes: Enter presses Connect with the address box not left yet.</summary>
    static string Whole(ComboBox pick, TextBox box, TextBox port)
    {
        var rest = SchemeAt.Replace(box.Text.Trim(), "");
        if (rest.Length == 0) return "";
        var p = port.Text.Trim();
        if (p.Length > 0)
        {
            var m = PortAt.Match(rest);
            if (m.Success) rest = m.Groups[1].Value + rest[m.Length..];
            var cut = rest.IndexOfAny(['/', '?', '#']);
            rest = cut < 0 ? rest + ":" + p : rest[..cut] + ":" + p + rest[cut..];
        }
        return (pick.SelectedItem as string ?? "http://") + rest;
    }
}
