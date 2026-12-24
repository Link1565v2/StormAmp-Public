// StormAmp.exe: runs the StormAmp server (app.py, with no console window) and sits in
// the system tray. Build it with tools\build_tray.bat (uses the C# compiler that comes
// with Windows, so nothing to install). Lives in the app folder, next to app.py.
//
// - Tray menu: Open StormAmp, Show Tidal Window and Resume Pay Back on Tidal, Restart server, Show log, Start with Windows, Quit.
// - Starting it again (its Start menu or desktop shortcut) opens the app in the browser.
// - StormAmp.exe --quit asks the one that's running to stop (as Quit StormAmp does) and waits
//   for it to go: the installer uses it to close StormAmp before it replaces its files, wherever
//   that copy is installed. It ends with 0 once nothing is running, 1 if it couldn't.
// - If the server stops unexpectedly it's started again after 5 s. If it stops straight
//   away three times running (port in use, ...) it gives up and says why.
// - The app used to be called Playlists (Playlists.exe): the first run takes over its
//   start-with-Windows entry, and it won't start while the old one is still running.
// - The server runs inside a Windows job object, so ending StormAmp.exe (Quit, or End
//   task in Task Manager) always stops the server too.
// - Updates (2026-11-13, updates.py): when the server writes updates\apply.json in its data
//   folder, this starts a copy of itself from %TEMP% as the updater (StormAmp.exe --apply),
//   and quits so the installer can replace it. The updater keeps the program folder in
//   updates\previous, runs the installer silently, starts the new version and checks it
//   answers; if it doesn't, it puts the kept copy back. It writes updates\result.json.
// - PPE_PORT (as app.py) changes the port it opens and checks. A test build (/define:TESTTRAY)
//   has its own mutex and registry names, so it never meets the real one.
using System;
using System.Collections.Generic;
using System.Diagnostics;
using System.Drawing;
using System.IO;
using System.Linq;
using System.Net;
using System.Reflection;
using System.Runtime.InteropServices;
using System.Security.Cryptography;
using System.Threading;
using System.Web.Script.Serialization;
using System.Windows.Forms;
using Microsoft.Win32;

static class Names
{
#if TESTTRAY
    public const string Mutex = "Local\\StormAmpTestTray", RunValue = "StormAmpTest", AppKey = @"Software\StormAmpTest";
    public const string QuitEvent = "Local\\StormAmpTestTrayQuit";
#else
    public const string Mutex = "Local\\StormAmpTray", RunValue = "StormAmp", AppKey = @"Software\StormAmp";
    public const string QuitEvent = "Local\\StormAmpTrayQuit";
#endif
    /// <summary>The server's address: app.py's port (PPE_PORT, else 8765).</summary>
    public static string Url
    {
        get
        {
            string p = Environment.GetEnvironmentVariable("PPE_PORT") ?? "";
            int n;
            return "http://127.0.0.1:" + (int.TryParse(p, out n) && n > 0 && n < 65536 ? n : 8765);
        }
    }
}

static class Program
{
    [STAThread]
    static void Main(string[] args)
    {
        if (args.Length == 3 && args[0] == "--apply")
        {
            Updater.Run(args[1], args[2]);
            return;
        }
        if (args.Length == 1 && args[0] == "--quit")
        {
            Environment.ExitCode = Quitter.Run() ? 0 : 1;
            return;
        }
        if (args.Length == 3 && args[0] == "--reopen")
        {
            Updater.ReopenAfter(args[1], args[2]);
            return;
        }
        bool first;
        Mutex old;
        if (Mutex.TryOpenExisting("Local\\PlaylistsTray", out old))
        {
            old.Dispose();
            MessageBox.Show("The old Playlists app is still running. Quit it first (right-click its icon in the system tray > Quit Playlists), then start StormAmp again.", "StormAmp");
            return;
        }
        using (var mutex = new Mutex(true, Names.Mutex, out first))
        {
            if (!first)
            {
                // The Start menu and desktop shortcuts are this same exe, so starting StormAmp when it's
                // already running opens it, as the tray's Open StormAmp does.
                try { Opener.Open(); }
                catch (Exception e)
                {
                    MessageBox.Show("StormAmp is already running (its icon is in the system tray), but " + Names.Url +
                        " wouldn't open: " + e.Message, "StormAmp");
                }
                return;
            }
            Application.EnableVisualStyles();
            Application.Run(new TrayApp());
        }
    }
}

/// <summary>Open StormAmp: in the Windows app (StormAmp Player) if it's installed, which shows its window if it's
/// already running; otherwise, if it can't start, or if the person ticked it off, in the browser.</summary>
static class Opener
{
    const string PlayerKey = @"Software\Microsoft\Windows\CurrentVersion\Uninstall\{6E1F3C52-8A0B-4D7E-9C41-57A3B0F2D8E6}_is1";

    public static string Player()
    {
#if TESTTRAY
        // (a test build never opens the real app)
        string fake = Environment.GetEnvironmentVariable("STORMAMP_TEST_PLAYER");
        return !string.IsNullOrEmpty(fake) && File.Exists(fake) ? fake : null;
#else
        try
        {
            using (var k = Registry.CurrentUser.OpenSubKey(PlayerKey))
            {
                string at = k == null ? null : k.GetValue("InstallLocation") as string;
                if (!string.IsNullOrEmpty(at))
                {
                    string exe = Path.Combine(at, "StormAmpPlayer.exe");
                    if (File.Exists(exe)) return exe;
                }
            }
        }
        catch (Exception) { }
        return null;
#endif
    }

    public static bool UseApp
    {
        get
        {
            using (var k = Registry.CurrentUser.OpenSubKey(Names.AppKey))
                return k == null || !(k.GetValue("OpenInBrowser") is int) || (int)k.GetValue("OpenInBrowser") == 0;
        }
        set
        {
            using (var k = Registry.CurrentUser.CreateSubKey(Names.AppKey)) k.SetValue("OpenInBrowser", value ? 0 : 1);
        }
    }

    public static void Open()
    {
        string player = UseApp ? Player() : null;
        if (player != null)
        {
            try
            {
                Process.Start(new ProcessStartInfo(player) { UseShellExecute = true, WorkingDirectory = Path.GetDirectoryName(player) });
                return;
            }
            catch (Exception) { }       // (the browser, then)
        }
#if TESTTRAY
        string log = Environment.GetEnvironmentVariable("STORMAMP_TEST_BROWSER");
        if (!string.IsNullOrEmpty(log)) { File.AppendAllText(log, Names.Url + Environment.NewLine); return; }
#endif
        Process.Start(new ProcessStartInfo(Names.Url) { UseShellExecute = true });
    }
}

/// <summary>--quit: asks the StormAmp that's running to stop, and waits until it has. The quit event and the
/// mutex are this Windows user's, under names of their own in a test build, so it only ever reaches its own kind.
/// Nothing running, or a copy too old to have the event: it leaves it alone.</summary>
static class Quitter
{
    public static bool Run()
    {
        if (!Running()) return true;
        EventWaitHandle ev;
        if (!EventWaitHandle.TryOpenExisting(Names.QuitEvent, out ev)) return false;
        using (ev)
        {
            ev.Set();
            for (int i = 0; i < 60; i++)                // (30 s: it stops its server first)
            {
                if (!Running())
                {
                    Thread.Sleep(1500);                 // (its server, in its job object, ends with it)
                    return true;
                }
                Thread.Sleep(500);
            }
        }
        return false;
    }

    static bool Running()
    {
        Mutex m;
        if (!Mutex.TryOpenExisting(Names.Mutex, out m)) return false;
        m.Dispose();
        return true;
    }
}

class TrayApp : ApplicationContext
{
    readonly string Url = Names.Url;
    const string RunKey = @"Software\Microsoft\Windows\CurrentVersion\Run";
    const string AppKey = Names.AppKey;
    const string OldAppKey = @"Software\Playlists", OldRunValue = "Playlists";

    readonly string dir = AppDomain.CurrentDomain.BaseDirectory;
    /// <summary>The server's data folder (its logs): as app.py's _data_dir, from data-folder.txt beside it, else this folder.</summary>
    string DataDir
    {
        get
        {
            try
            {
                string f = Path.Combine(dir, "data-folder.txt");
                if (File.Exists(f))
                {
                    string d = (File.ReadAllLines(f).FirstOrDefault() ?? "").Trim().Trim('"');   // (C# 5: Windows' own csc)
                    if (!string.IsNullOrEmpty(d)) return Environment.ExpandEnvironmentVariables(d);
                }
            }
            catch (IOException) { }
            catch (UnauthorizedAccessException) { }
            return dir;
        }
    }
    readonly NotifyIcon icon;
    readonly ToolStripMenuItem startup;
    readonly ToolStripMenuItem checkUpdates;
    readonly Control ui = new Control();   // brings the server's "exited" event back to this thread
    readonly System.Windows.Forms.Timer retry = new System.Windows.Forms.Timer();
    readonly System.Windows.Forms.Timer updateWatch = new System.Windows.Forms.Timer();
    readonly System.Windows.Forms.Timer quitWatch = new System.Windows.Forms.Timer();
    readonly EventWaitHandle quitAsked = new EventWaitHandle(false, EventResetMode.ManualReset, Names.QuitEvent);
    readonly IntPtr job = Job.Create();
    Process server;
    DateTime started;
    int quickExits;
    bool stopping;
    // Under the Windows service (StormAmpService.exe) the service has the server, and this is its icon: it shows how
    // it's doing and can restart it, but never starts a server of its own, and closing it leaves the server running.
    readonly bool service = ServiceInfo.Active(AppDomain.CurrentDomain.BaseDirectory);
    readonly System.Windows.Forms.Timer serviceWatch = new System.Windows.Forms.Timer();
    int serviceTicks;

    public TrayApp()
    {
        ui.CreateControl();
        var menu = new ContextMenuStrip();
        var open = new ToolStripMenuItem("Open StormAmp", null, delegate { OpenApp(); });
        open.Font = new Font(open.Font, FontStyle.Bold);
        menu.Items.Add(open);
        // (only when the Windows app is installed: the choice between it and the browser)
        var inApp = new ToolStripMenuItem("Open in Windows App", null, delegate { Opener.UseApp = !Opener.UseApp; });
        menu.Items.Add(inApp);
        menu.Opening += delegate { inApp.Visible = Opener.Player() != null; inApp.Checked = Opener.UseApp; };
        checkUpdates = new ToolStripMenuItem("Check for Updates", null, delegate { CheckUpdates(); });
        menu.Items.Add(checkUpdates);
        // (not there in Developer Mode, 2026-11-20: the server changes with its developer's own work then, and
        // StormAmp's releases aren't looked for. Looked at each time the menu opens: it's turned on and off in
        // the app, Settings > Server Updates, while this runs)
        menu.Opening += delegate { checkUpdates.Visible = !DeveloperMode(); };
        // (Pay Back on Tidal: only when its helper is installed beside this)
        var tidalShow = new ToolStripMenuItem("Show Tidal Window", null, delegate { AskTidal("show"); });
        var tidalResume = new ToolStripMenuItem("Resume Pay Back on Tidal", null, delegate { AskTidal("resume"); });
        tidalResume.ToolTipText = "After Tidal played on another device: play along on Tidal again now (it takes Tidal from that device)";
        menu.Items.Add(tidalShow);
        menu.Items.Add(tidalResume);
        menu.Opening += delegate { tidalShow.Visible = tidalResume.Visible = File.Exists(Path.Combine(dir, @"tidal\StormAmpTidal.exe")); };
        menu.Items.Add("Restart server", null, delegate { Restart(); });
        menu.Items.Add("Show log", null, delegate { ShowLog(); });
        startup = new ToolStripMenuItem(service ? "Show Icon When I Sign In" : "Start with Windows", null, delegate { SetStartup(!startup.Checked); });
        menu.Items.Add(startup);
        if (service)
        {
            var keepPlex = new ToolStripMenuItem("Keep Plex Running", null, delegate { KeepPlex.On = !KeepPlex.On; });
            keepPlex.ToolTipText = "Starts Plex Media Server whenever it isn't running: here while you're signed in, by StormAmp's service while nobody is";
            menu.Items.Add(keepPlex);
            menu.Opening += delegate { keepPlex.Checked = KeepPlex.On; };
        }
        if (File.Exists(Path.Combine(dir, "StormAmpService.exe")))
            menu.Items.Add(service ? "Stop Running as a Service..." : "Run as a Windows Service...", null,
                           delegate { ServiceSetup(service ? "off" : "on"); });
        menu.Items.Add(new ToolStripSeparator());
        menu.Items.Add(service ? "Close Icon (Server Keeps Running)" : "Quit StormAmp", null, delegate { Quit(); });

        icon = new NotifyIcon();
        icon.Icon = LoadIcon();
        icon.ContextMenuStrip = menu;
        icon.DoubleClick += delegate { OpenApp(); };
        icon.Visible = true;

        // was Playlists.exe: keep its choice (start with Windows or not), under the new name
        using (var old = Registry.CurrentUser.OpenSubKey(OldAppKey))
        {
            if (old != null && old.GetValue("Configured") != null)
            {
                bool wasStartup;
                using (var run = Registry.CurrentUser.OpenSubKey(RunKey))
                    wasStartup = run != null && run.GetValue(OldRunValue) != null;
                using (var run = Registry.CurrentUser.CreateSubKey(RunKey))
                    run.DeleteValue(OldRunValue, false);
                using (var k = Registry.CurrentUser.CreateSubKey(AppKey))
                    k.SetValue("Configured", 1);
                SetStartup(wasStartup);
                icon.ShowBalloonTip(8000, "StormAmp", "Playlists is now StormAmp. It's here in the tray as before.", ToolTipIcon.Info);
            }
        }
        Registry.CurrentUser.DeleteSubKeyTree(OldAppKey, false);
        // the first time it runs, it sets itself to start with Windows (untick to stop)
        using (var k = Registry.CurrentUser.CreateSubKey(AppKey))
        {
            if (k.GetValue("Configured") == null)
            {
                SetStartup(true);
                k.SetValue("Configured", 1);
                icon.ShowBalloonTip(8000, "StormAmp", "StormAmp now starts with Windows and lives here in the tray. Right-click for options.", ToolTipIcon.Info);
            }
        }
        startup.Checked = IsStartup();

        // StormAmp.exe --quit (the installer, closing StormAmp before it replaces its files)
        quitAsked.Reset();
        quitWatch.Interval = 400;
        quitWatch.Tick += delegate { if (quitAsked.WaitOne(0)) { quitWatch.Stop(); Quit(); } };
        quitWatch.Start();

        retry.Tick += delegate { retry.Stop(); StartServer(); };
        StartServer();
        // Pay Back on Tidal's helper (tidal\StormAmpTidal.exe; tidalmirror.py): a hidden, muted Tidal web player that
        // plays along with the owner. Started whenever it's there: it only asks the server now and then, and opens
        // nothing, until it's turned on in Settings. Started again within a minute if it stops, and at once when it
        // stops because the server restarted (a fresh one for each server start).
        tidalWatch.Interval = 60000;
        tidalWatch.Tick += delegate { StartTidalHelper(); };
        tidalWatch.Start();
        StartTidalHelper();
        // (an installed copy only: the installer's uninstaller is beside it)
        if (File.Exists(Path.Combine(dir, "unins000.exe")))
        {
            // the updater's copies from earlier updates (one can't delete itself while it runs)
            try
            {
                foreach (var f in Directory.GetFiles(Path.GetTempPath(), "StormAmpUpdater-*.exe"))
                    try { if (File.GetLastWriteTimeUtc(f) < DateTime.UtcNow.AddMinutes(-30)) File.Delete(f); } catch (Exception) { }
            }
            catch (Exception) { }
            updateWatch.Interval = 5000;
            // (under the service, the service starts the updater: see WatchService)
            updateWatch.Tick += delegate { if (!service && File.Exists(Path.Combine(DataDir, @"updates\apply.json"))) BeginUpdate(); };
            updateWatch.Start();
        }
    }

    /// <summary>Is the server in Developer Mode (updates.py DEV_MODE)? It keeps that as "developer" in
    /// updates\prefs.json in its data folder. Can't tell (no file yet, or it's being written): no.</summary>
    bool DeveloperMode()
    {
        try
        {
            string p = Path.Combine(DataDir, @"updates\prefs.json");
            if (!File.Exists(p)) return false;
            var d = new JavaScriptSerializer().DeserializeObject(File.ReadAllText(p)) as Dictionary<string, object>;
            return d != null && d.ContainsKey("developer") && d["developer"] is bool && (bool)d["developer"];
        }
        catch (Exception) { return false; }
    }

    // Check for Updates (2026-11-18): updates are managed in the app, as Plex does it, but the look can be
    // asked for from here. The server watches the data folder for check-now.json (updates.py asked_from_tray)
    // and answers in check-result.json, the same shared folder apply.json and result.json already use - so
    // this needs no sign-in and no port of its own, and works for whoever hosts the server.
    void CheckUpdates()
    {
        if (service ? ServiceInfo.State() != "Running" : server == null || server.HasExited)
        {
            icon.ShowBalloonTip(10000, "StormAmp", "The server isn't running, so it can't look. Right-click > Restart server.", ToolTipIcon.Warning);
            return;
        }
        string upd = Path.Combine(DataDir, "updates"), result = Path.Combine(upd, "check-result.json");
        try
        {
            Directory.CreateDirectory(upd);
            if (File.Exists(result)) File.Delete(result);
            File.WriteAllText(Path.Combine(upd, "check-now.json"), "{\"asked\": \"tray\"}");
        }
        catch (Exception e)
        {
            icon.ShowBalloonTip(15000, "StormAmp", "Couldn't ask the server to look: " + e.Message, ToolTipIcon.Error);
            return;
        }
        icon.ShowBalloonTip(4000, "StormAmp", "Looking for updates…", ToolTipIcon.Info);
        // (the server's update loop waits about 90 seconds after it starts, so just after a restart it's worth
        // waiting that much longer rather than saying it didn't answer)
        double up = (DateTime.Now - started).TotalSeconds;
        int tries = 60 + (up < 95 ? (int)(95 - up) : 0);
        var wait = new Thread(delegate ()
        {
            // (it answers within a couple of seconds; a check that has to reach GitHub can take longer)
            for (int i = 0; i < tries; i++)
            {
                Thread.Sleep(1000);
                string s = null;
                try { if (File.Exists(result)) s = File.ReadAllText(result); }
                catch (IOException) { }
                catch (UnauthorizedAccessException) { }
                if (string.IsNullOrEmpty(s)) continue;
                string message = "StormAmp looked for updates.";
                bool ok = true;
                try
                {
                    var d = (Dictionary<string, object>)new JavaScriptSerializer().DeserializeObject(s);
                    if (d.ContainsKey("message")) message = Convert.ToString(d["message"]);
                    if (d.ContainsKey("ok")) ok = Convert.ToBoolean(d["ok"]);
                }
                catch (Exception) { }
                ShowResult(message, ok);
                return;
            }
            ShowResult("The server didn't answer about updates. Its log may say why (right-click > Show log).", false);
        });
        wait.IsBackground = true;
        wait.Start();
    }

    // (from the waiting thread: the balloon belongs to the thread the icon was made on)
    void ShowResult(string message, bool ok)
    {
        try
        {
            ui.BeginInvoke((MethodInvoker)delegate
            {
                icon.ShowBalloonTip(12000, "StormAmp", message, ok ? ToolTipIcon.Info : ToolTipIcon.Warning);
            });
        }
        catch (InvalidOperationException) { }   // (quitting while it waited; ObjectDisposedException is one of these)
    }

    // The server asked for an update (or a roll back): the updater, a copy of this in %TEMP% (this file gets
    // replaced), takes over, and this quits so the installer can replace the program folder.
    void BeginUpdate()
    {
        updateWatch.Stop();
        try
        {
            string copy = Path.Combine(Path.GetTempPath(), "StormAmpUpdater-" + DateTime.Now.Ticks + ".exe");
            File.Copy(Application.ExecutablePath, copy, true);
            var psi = new ProcessStartInfo(copy, "--apply \"" + dir.TrimEnd('\\') + "\" \"" + DataDir.TrimEnd('\\') + "\"");
            psi.UseShellExecute = false;
            Process.Start(psi);
        }
        catch (Exception e)
        {
            icon.ShowBalloonTip(15000, "StormAmp", "Couldn't start the update: " + e.Message, ToolTipIcon.Error);
            try { File.Delete(Path.Combine(DataDir, @"updates\apply.json")); }
            catch (IOException) { }
            catch (UnauthorizedAccessException) { }
            return;
        }
        Quit();
    }

    Icon LoadIcon()
    {
        using (var s = Assembly.GetExecutingAssembly().GetManifestResourceStream("playlists.ico"))
            return s != null ? new Icon(s, SystemInformation.SmallIconSize) : SystemIcons.Application;
    }

    void SetState(string text)
    {
        string t = "StormAmp: " + text;
        icon.Text = t.Length > 63 ? t.Substring(0, 63) : t;   // the tray's limit
    }

    string FindPythonw()
    {
        // the installer's own Python (python\ beside this), else one installed on the PC
        string own = Path.Combine(dir, @"python\pythonw.exe");
        if (File.Exists(own)) return own;
        var dirs = (Environment.GetEnvironmentVariable("PATH") ?? "").Split(';')
            .Where(d => d.Length > 0 && d.IndexOf("WindowsApps", StringComparison.OrdinalIgnoreCase) < 0);
        foreach (var d in dirs)
        {
            try { string p = Path.Combine(d.Trim('"'), "pythonw.exe"); if (File.Exists(p)) return p; }
            catch (ArgumentException) { }
        }
        foreach (var hive in new[] { Registry.CurrentUser, Registry.LocalMachine })
        {
            using (var core = hive.OpenSubKey(@"Software\Python\PythonCore"))
            {
                if (core == null) continue;
                foreach (var v in core.GetSubKeyNames().OrderByDescending(x => x))
                {
                    using (var ip = core.OpenSubKey(v + @"\InstallPath"))
                    {
                        string p = ip == null ? null : ip.GetValue("WindowedExecutablePath") as string;
                        if (p == null && ip != null && ip.GetValue("") is string) p = Path.Combine((string)ip.GetValue(""), "pythonw.exe");
                        if (p != null && File.Exists(p)) return p;
                    }
                }
            }
        }
        return null;
    }

    // The service's icon: its state, and out of the way while an update replaces this program's file. (The updater
    // runs where it can't see this icon's mutex, so it leaves a flag in the data folder; a small copy of this in
    // %TEMP% brings the icon back when it's done.)
    void WatchService()
    {
        KeepPlexHere();
        ShowServiceState();
        serviceWatch.Interval = 1000;
        serviceWatch.Tick += delegate
        {
            if (Updater.Busy(DataDir))
            {
                serviceWatch.Stop();
                ReopenAfterUpdate();
                return;
            }
            if (++serviceTicks % 3 == 0) ShowServiceState();
        };
        serviceWatch.Start();
    }

    // Keep Plex Running, while signed in: this icon keeps Plex in its own session, the normal Plex with Plex's icon,
    // and the service stands back while it sees KeeperName (2026-12-24: a session 0 copy from the service, and the
    // owner opening Plex, made two). A session 0 copy is handed over: the service closes it, then Plex starts here,
    // unless Plex's own start at sign-in has already put one here, which is given SignInWaitMs first.
    Mutex plexKeeper;

    void KeepPlexHere()
    {
        if (plexKeeper != null) return;
        plexKeeper = new Mutex(false, @"Local\" + KeepPlex.KeeperName);
        int me = Process.GetCurrentProcess().SessionId;
        if (me == 0) return;
        DateTime since = DateTime.Now, last = DateTime.MinValue;
        new Thread(delegate ()
        {
            int missing = 0;
            while (!quitAsked.WaitOne(KeepPlex.CheckMs))
            {
                try
                {
                    if (!KeepPlex.On || KeepPlex.Updating) { missing = 0; continue; }
                    bool here = KeepPlex.RunningIn(me), hidden = KeepPlex.RunningIn(0);
                    bool waited = (DateTime.Now - since).TotalMilliseconds >= KeepPlex.SignInWaitMs;
                    if (hidden && (here || waited))
                    {
                        if (!HandOverPlex()) { missing = 0; continue; }
                        hidden = false;
                        missing = 2;        // (straight away: Plex was running a moment ago)
                    }
                    if (here || hidden) { missing = 0; continue; }
                    if (++missing < 2 || !waited || (DateTime.Now - last).TotalMilliseconds < KeepPlex.GapMs) continue;
                    if (!File.Exists(KeepPlex.Exe)) continue;   // (the service says so in its log)
                    // (read again: a hand-over waits up to 80 s, and StormKeeper turns this off while a backup or
                    // restore needs Plex stopped)
                    if (!KeepPlex.On || KeepPlex.Updating || KeepPlex.RunningIn(me)) { missing = 0; continue; }
                    last = DateTime.Now;
                    using (var p = Process.Start(new ProcessStartInfo(KeepPlex.Exe) { UseShellExecute = true, WorkingDirectory = Path.GetDirectoryName(KeepPlex.Exe) }))
                        PlexLog("Plex wasn't running, started it in this sign-in (process " + p.Id + ")");
                    missing = 0;
                }
                catch (Exception e) { PlexLog("couldn't start Plex: " + e.Message); }
            }
        }) { IsBackground = true, Name = "keep-plex" }.Start();
    }

    // Asks the service to close the Plex it started in session 0, and waits for it to go. false: it's still there
    // (a service too old to be asked, or it couldn't close it), so nothing is started here: never two.
    bool HandOverPlex()
    {
        EventWaitHandle ev;
        if (!EventWaitHandle.TryOpenExisting(KeepPlex.HandOverEvent, out ev)) return false;
        using (ev) ev.Set();
        for (int waited = 0; waited < KeepPlex.CloseWaitMs + 20000; waited += 500)
        {
            if (!KeepPlex.RunningIn(0)) { PlexLog("the service's hidden Plex was handed over to this sign-in"); return true; }
            Thread.Sleep(500);
        }
        return false;
    }

    void PlexLog(string line)
    {
        try
        {
            string d = Path.Combine(DataDir, "logs");
            Directory.CreateDirectory(d);
            File.AppendAllText(Path.Combine(d, "service.log"), DateTime.Now.ToString("yyyy-MM-dd HH:mm:ss  ") + "Keep Plex Running (tray): " + line + Environment.NewLine);
        }
        catch (Exception) { }
    }

    void ShowServiceState()
    {
        string s = ServiceInfo.State();
        SetState(s == "Running" ? "service running at " + Url : "service " + s.ToLowerInvariant());
    }

    void ReopenAfterUpdate()
    {
        try
        {
            string copy = Path.Combine(Path.GetTempPath(), "StormAmpUpdater-" + DateTime.Now.Ticks + ".exe");
            File.Copy(Application.ExecutablePath, copy, true);
            Process.Start(new ProcessStartInfo(copy, "--reopen \"" + dir.TrimEnd('\\') + "\" \"" + DataDir.TrimEnd('\\') + "\"") { UseShellExecute = false });
        }
        catch (Exception) { }           // (no icon until the next sign-in: the server is what matters)
        Quit();
    }

    void StartServer()
    {
        if (service) { WatchService(); return; }
        string pyw = FindPythonw();
        if (pyw == null)
        {
            SetState("Python not found");
            icon.ShowBalloonTip(10000, "StormAmp", "Can't find Python (pythonw.exe). Install Python 3, then Restart server.", ToolTipIcon.Error);
            return;
        }
        var psi = new ProcessStartInfo(pyw, "\"" + Path.Combine(dir, "app.py") + "\" --log");
        psi.WorkingDirectory = dir;
        psi.UseShellExecute = false;
        psi.CreateNoWindow = true;
        server = new Process { StartInfo = psi, EnableRaisingEvents = true, SynchronizingObject = ui };
        server.Exited += OnExited;
        try
        {
            server.Start();
            Job.Add(job, server.Handle);
        }
        catch (Exception e)
        {
            SetState("couldn't start");
            icon.ShowBalloonTip(10000, "StormAmp", "Couldn't start the server: " + e.Message, ToolTipIcon.Error);
            return;
        }
        started = DateTime.Now;
        SetState("running at " + Url);
    }

    void OnExited(object sender, EventArgs e)
    {
        if (stopping || sender != server) return;
        quickExits = (DateTime.Now - started).TotalSeconds < 15 ? quickExits + 1 : 0;
        if (quickExits >= 3)
        {
            SetState("stopped");
            icon.ShowBalloonTip(15000, "StormAmp stopped", LastLogLine() + "\nRight-click > Restart server to try again.", ToolTipIcon.Error);
            return;
        }
        SetState("restarting");
        retry.Interval = 5000;
        retry.Start();
    }

    string LastLogLine()
    {
        try
        {
            string p = Path.Combine(DataDir, @"logs\server.log");
            using (var f = new FileStream(p, FileMode.Open, FileAccess.Read, FileShare.ReadWrite))
            using (var r = new StreamReader(f))
            {
                string last = "", line;
                while ((line = r.ReadLine()) != null) if (line.Trim().Length > 0) last = line;
                return last.Length > 20 && char.IsDigit(last[0]) ? last.Substring(21) : last;   // drop the timestamp
            }
        }
        catch (IOException) { return "The server keeps stopping."; }
    }

    void StopServer()
    {
        stopping = true;
        retry.Stop();
        try { if (server != null && !server.HasExited) { server.Kill(); server.WaitForExit(5000); } }
        catch (InvalidOperationException) { }
        catch (System.ComponentModel.Win32Exception) { }
        stopping = false;
    }

    void Restart()
    {
        if (service)
        {
            SetState("restarting");
            var t = new Thread(delegate ()
            {
                bool ok = ServiceInfo.Stop(60) && ServiceInfo.Start(60);
                ShowResult(ok ? "The server is restarting." : "The service didn't restart. Try Windows' Services window.", ok);
            });
            t.IsBackground = true;
            t.Start();
            return;
        }
        StopServer();
        quickExits = 0;
        SetState("starting");
        StartServer();
    }

    void ServiceSetup(string want)
    {
        try { Process.Start(new ProcessStartInfo(Path.Combine(dir, "StormAmpService.exe"), "--setup " + want) { UseShellExecute = true, WorkingDirectory = dir }); }
        catch (Exception e) { icon.ShowBalloonTip(10000, "StormAmp", "Couldn't start Service Mode: " + e.Message, ToolTipIcon.Error); }
    }

    void OpenApp()
    {
        try { Opener.Open(); }
        catch (Exception e) { icon.ShowBalloonTip(10000, "StormAmp", "Couldn't open StormAmp: " + e.Message, ToolTipIcon.Error); }
    }

    void ShowLog()
    {
        string p = Path.Combine(DataDir, @"logs\server.log");
        if (File.Exists(p)) Process.Start("notepad.exe", "\"" + p + "\"");
        else MessageBox.Show("No log yet.", "StormAmp");
    }

    bool IsStartup()
    {
        using (var k = Registry.CurrentUser.OpenSubKey(RunKey))
            return k != null && k.GetValue(Names.RunValue) != null;
    }

    void SetStartup(bool on)
    {
        using (var k = Registry.CurrentUser.CreateSubKey(RunKey))
        {
            if (on) k.SetValue(Names.RunValue, "\"" + Application.ExecutablePath + "\"");
            else k.DeleteValue(Names.RunValue, false);
        }
        startup.Checked = on;
    }

    void Quit()
    {
        StopServer();
        stopping = true;
        tidalWatch.Stop();
        try { if (tidal != null && !tidal.HasExited) tidal.Kill(); } catch (Exception) { }
        try { File.Delete(TidalBeat); } catch (Exception) { }
        icon.Visible = false;
        ExitThread();
    }

    Process tidal;
    const int TidalRestart = 3;           // (StormAmpTidal.exe's exit code when the server has restarted)
    readonly System.Windows.Forms.Timer tidalWatch = new System.Windows.Forms.Timer();

    void StartTidalHelper()
    {
        string exe = Path.Combine(dir, @"tidal\StormAmpTidal.exe");
        if (stopping || !File.Exists(exe))
            return;
        try
        {
            if (tidal != null && !tidal.HasExited)
            {
                // (running, but its loop has stopped or it's stuck: its beat file goes stale. Ended and started afresh,
                // rather than left until the server restarts. Audit 11 Dec 2026)
                if (!TidalStuck())
                    return;
                try { tidal.Kill(); tidal.WaitForExit(5000); } catch (Exception) { }
                if (!tidal.HasExited)
                    return;
            }
            try { File.Delete(TidalBeat); } catch (Exception) { }
            var psi = new ProcessStartInfo(exe, "--data \"" + DataDir.TrimEnd('\\') + "\" --url " + Url +
                                           " --parent " + Process.GetCurrentProcess().Id + " --beat \"" + TidalBeat + "\"");
            psi.UseShellExecute = false;
            psi.WorkingDirectory = Path.GetDirectoryName(exe);
            tidal = new Process { StartInfo = psi, EnableRaisingEvents = true, SynchronizingObject = ui };
            // (it quits when the server has restarted, so each server start has a fresh Tidal player: started again
            // at once. Any other stop waits for the minute's check, so one that can't run isn't started in a loop)
            tidal.Exited += delegate(object s, EventArgs e)
            {
                var p = (Process)s;
                int code = -1;
                try { code = p.ExitCode; } catch (Exception) { }
                if (code == TidalRestart && p == tidal && !stopping)
                    StartTidalHelper();
            };
            tidal.Start();
            Job.Add(job, tidal.Handle);       // (in the job: it goes when this does, even if this is ended in Task Manager)
        }
        catch (Exception) { tidal = null; }   // (no .NET 8 runtime, say: tried again in a minute, and Settings says it isn't running)
    }

    // The helper writes this each time round its loop (at least every minute or so, whatever it's doing)
    string TidalBeat { get { return Path.Combine(Path.GetTempPath(), "StormAmpTidal-" + Process.GetCurrentProcess().Id + ".beat"); } }
    const int TidalStuckSecs = 180;

    // (when the tray last looked, and since when it's been looking without a gap: after sleep or hibernate the helper
    // hasn't had a chance to beat yet, so only time the tray itself saw awake counts)
    DateTime tidalLooked = DateTime.MinValue, tidalAwakeSince = DateTime.UtcNow;

    bool TidalStuck()
    {
        try
        {
            DateTime now = DateTime.UtcNow;
            if (tidalLooked == DateTime.MinValue || (now - tidalLooked).TotalSeconds > 120)
                tidalAwakeSince = now;
            tidalLooked = now;
            // (no beat file: a helper that doesn't beat - an older one - is never taken for stuck)
            if (!File.Exists(TidalBeat))
                return false;
            DateTime since = File.GetLastWriteTimeUtc(TidalBeat);
            DateTime started = tidal.StartTime.ToUniversalTime();
            if (started > since) since = started;
            if (tidalAwakeSince > since) since = tidalAwakeSince;
            return (now - since).TotalSeconds > TidalStuckSecs;
        }
        catch (Exception) { return false; }
    }

    /// <summary>Show Tidal Window and Resume Pay Back on Tidal (the tray menu): asks the server, as Settings' buttons
    /// do - with the helper's key from the data folder, from this PC (app.py MIRROR_API). Off, or the server not
    /// answering: a balloon says so. Resume says what it did either way.</summary>
    void AskTidal(string what)
    {
        StartTidalHelper();
        string url = Url + "/api/tidalmirror/" + what, keyFile = Path.Combine(DataDir, "tidalmirror.key");
        new Thread(delegate ()
        {
            string problem = null, said = null;
            try
            {
                string key = File.ReadAllText(keyFile).Trim();
                var rq = (HttpWebRequest)WebRequest.Create(url);
                rq.Method = "POST";
                rq.Timeout = 10000;
                rq.ContentType = "application/json";
                rq.Headers.Add("X-StormAmp-Mirror", key);
                rq.Headers.Add("X-PPE", "1");
                byte[] body = System.Text.Encoding.UTF8.GetBytes("{}");
                rq.ContentLength = body.Length;
                using (var s = rq.GetRequestStream()) s.Write(body, 0, body.Length);
                using (var r = rq.GetResponse())
                using (var rd = new StreamReader(r.GetResponseStream()))
                {
                    var d = new JavaScriptSerializer().DeserializeObject(rd.ReadToEnd()) as Dictionary<string, object>;
                    if (what == "resume")
                        said = d != null && d.ContainsKey("resumed") && d["resumed"] is bool && (bool)d["resumed"]
                            ? "Playing along on Tidal again, from the song playing now."
                            : "Pay Back on Tidal wasn't waiting: it's playing along already.";
                }
            }
            catch (WebException e)
            {
                var r = e.Response as HttpWebResponse;
                problem = "The server isn't answering. Right-click > Restart server.";
                if (r != null)
                    using (r)
                    {
                        problem = (what == "resume" ? "Couldn't resume Pay Back on Tidal (" : "Couldn't show the Tidal window (")
                                  + (int)r.StatusCode + ").";
                        try
                        {
                            using (var rd = new StreamReader(r.GetResponseStream()))
                            {
                                var d = new JavaScriptSerializer().DeserializeObject(rd.ReadToEnd()) as Dictionary<string, object>;
                                if (d != null && d.ContainsKey("error") && d["error"] is string) problem = (string)d["error"];
                            }
                        }
                        catch (Exception) { }
                    }
            }
            catch (Exception e) { problem = "Pay Back on Tidal: " + e.Message; }
            if (problem != null)
                ui.BeginInvoke((MethodInvoker)delegate { icon.ShowBalloonTip(10000, "StormAmp", problem, ToolTipIcon.Warning); });
            else if (said != null)
                ui.BeginInvoke((MethodInvoker)delegate { icon.ShowBalloonTip(6000, "StormAmp", said, ToolTipIcon.Info); });
        }) { IsBackground = true }.Start();
    }
}

// The updater (StormAmp.exe --apply <program folder> <data folder>, run from a copy in %TEMP%): carries out
// updates\apply.json, then leaves updates\result.json for the server (Settings > Server Updates) to show.
//   {"version", "installer", "sha256", "from"}   install: keep the program folder in updates\previous, run the
//                                                 installer silently, start it, check it answers as that version;
//                                                 if not, put updates\previous back and start that
//   {"rollback": true, "version"}                 put updates\previous back (the version it was before)
static class Updater
{
    static string app, upd, prev, logPath;
    static NotifyIcon icon;
    static bool service;

    static string BusyFlag(string dataDir) { return Path.Combine(dataDir, @"updates\updating.flag"); }

    /// <summary>Is an update being carried out under the service? (A flag left by one that died doesn't count for long.)</summary>
    public static bool Busy(string dataDir)
    {
        try
        {
            string f = BusyFlag(dataDir);
            return File.Exists(f) && (DateTime.UtcNow - File.GetLastWriteTimeUtc(f)).TotalMinutes < 30;
        }
        catch (Exception) { return false; }
    }

    /// <summary>--reopen: the service's tray icon, closed for an update, comes back when it's done.</summary>
    public static void ReopenAfter(string appDir, string dataDir)
    {
        while (Busy(dataDir)) Thread.Sleep(2000);
        Thread.Sleep(1000);
        try { Process.Start(new ProcessStartInfo(Path.Combine(appDir, "StormAmp.exe")) { UseShellExecute = true, WorkingDirectory = appDir }); }
        catch (Exception) { }
    }

    // (give the icon a few seconds to close itself; the installer can't replace StormAmp.exe while it runs)
    static void CloseIcons()
    {
        for (int i = 0; i < 16; i++)
        {
            var open = IconsRunning();
            if (open.Count == 0) return;
            if (i == 15) foreach (var p in open) try { p.Kill(); p.WaitForExit(3000); } catch (Exception) { }
            else Thread.Sleep(500);
        }
    }

    static List<Process> IconsRunning()
    {
        var found = new List<Process>();
        foreach (var p in Process.GetProcessesByName("StormAmp"))
        {
            try { if (p.MainModule.FileName.StartsWith(app + "\\", StringComparison.OrdinalIgnoreCase)) found.Add(p); }
            catch (Exception) { }
        }
        return found;
    }

    public static void Run(string appDir, string dataDir)
    {
        app = appDir.TrimEnd('\\');
        upd = Path.Combine(dataDir, "updates");
        prev = Path.Combine(upd, "previous");
        logPath = Path.Combine(upd, "update.log");
        service = ServiceInfo.Active(app);
        // (under the service there's no desktop to show an icon on: the log and result.json say how it went)
        if (Process.GetCurrentProcess().SessionId != 0)
        {
            icon = new NotifyIcon();
            icon.Icon = SystemIcons.Information;
            try
            {
                using (var s = Assembly.GetExecutingAssembly().GetManifestResourceStream("playlists.ico"))
                    if (s != null) icon.Icon = new Icon(s, SystemInformation.SmallIconSize);
            }
            catch (ArgumentException) { }
            icon.Text = "StormAmp: updating";
            icon.Visible = true;
        }
        var done = new ApplicationContext();
        var work = new Thread(delegate ()
        {
            Dictionary<string, object> result;
            try
            {
                if (service) { File.WriteAllText(BusyFlag(dataDir), "updating"); CloseIcons(); }
                result = Apply();
            }
            catch (Exception e)
            {
                result = Result(false, "", "The updater stopped: " + e.Message); Log(e.ToString());
                // (it may have stopped the server before it failed: said first, then the server started again -
                // already running, that's nothing: one tray at a time, and a started service stays started)
                Leave(result);
                // (the tray that started this may still be quitting, and holds the "one tray" mark: a new one would see
                // it, open the page and leave, and then nothing is running. So it's waited for first.)
                if (!service) { try { WaitForTray(); } catch (Exception) { } }
                StartTray();
            }
            Leave(result);
            try { File.Delete(BusyFlag(dataDir)); } catch (Exception) { }
            Log("Result: " + result["message"]);
            if (icon != null)
            {
                icon.ShowBalloonTip(10000, "StormAmp", (string)result["message"], (bool)result["ok"] ? ToolTipIcon.Info : ToolTipIcon.Warning);
                Thread.Sleep(10000);
                icon.Visible = false;
            }
            done.ExitThread();
        });
        work.IsBackground = true;
        work.Start();
        Application.Run(done);
        try { File.Delete(Application.ExecutablePath); } catch (Exception) { }   // (usually can't: it's running; %TEMP% tidies)
    }

    static Dictionary<string, object> Result(bool ok, string version, string message)
    {
        var r = new Dictionary<string, object>();
        r["ok"] = ok; r["version"] = version; r["message"] = message;
        r["at"] = (DateTime.UtcNow - new DateTime(1970, 1, 1)).TotalSeconds;
        return r;
    }

    // result.json, for the server to read (Settings > Server Updates, and updates.py's "didn't install: not again").
    static void Leave(Dictionary<string, object> result)
    {
        try { File.WriteAllText(Path.Combine(upd, "result.json"), new JavaScriptSerializer().Serialize(result)); }
        catch (IOException) { }
        catch (UnauthorizedAccessException) { }
    }

    // It didn't go ahead, or didn't take: said in result.json BEFORE the server is started again (review 2026-11-27).
    // The server reads how its last install went as it starts; started first, it found nothing, and Automatic put
    // the same version on again 15 quiet minutes later, for ever.
    static Dictionary<string, object> Back(Dictionary<string, object> result)
    {
        Leave(result);
        StartTray();            // (it was stopped for this: never left down when nothing was done)
        return result;
    }

    static void Log(string line)
    {
        try { File.AppendAllText(logPath, DateTime.Now.ToString("yyyy-MM-dd HH:mm:ss ") + line + Environment.NewLine); }
        catch (IOException) { }
    }

    static string Str(Dictionary<string, object> d, string k)
    {
        object v;
        return d.TryGetValue(k, out v) && v != null ? v.ToString() : "";
    }

    static Dictionary<string, object> Apply()
    {
        string applyPath = Path.Combine(upd, "apply.json");
        var job = new JavaScriptSerializer().Deserialize<Dictionary<string, object>>(File.ReadAllText(applyPath));
        File.Delete(applyPath);                     // (once only, whatever happens)
        bool rollback = Str(job, "rollback").ToLowerInvariant() == "true";
        string to = Str(job, "version"), from = Str(job, "from");
        Log((rollback ? "Rolling back to " : "Updating to ") + to + " from " + from + " in " + app);
        WaitForTray();

        if (rollback)
        {
            if (!File.Exists(Path.Combine(prev, "app.py")))
                return Back(Result(false, from, "There's no earlier version kept: nothing was changed"));
            // the copy kept is in the data folder: only put back if it's still what was kept (Release.cs Kept)
            string differs;
            try { differs = Kept.Differs(prev, Path.Combine(app, Kept.ListName)); }
            catch (Exception e) { differs = "it couldn't be checked: " + e.Message; }
            if (differs != null)
            {
                Log("Not rolled back: " + differs);
                return Back(Result(false, from, "The earlier version kept isn't as it was kept (" + differs + "): nothing was changed"));
            }
            string err = Restore();
            if (err != null) return Result(false, from, "Couldn't go back to " + to + ": " + err);
            StartTray();
            if (!Healthy(to)) return Result(false, to, "Went back to " + to + ", but it doesn't answer: see the server log");
            Forget();
            return Result(true, to, "StormAmp is back on " + to);
        }

        // the installer: inside updates\, and the one the signed release named
        // (opened once and held, shared for reading only, until it has run: what's checked is what runs - HeldFile)
        string inst = Path.GetFullPath(Str(job, "installer"));
        HeldFile held = null;
        if (inst.StartsWith(upd + "\\", StringComparison.OrdinalIgnoreCase))
        {
            try { held = new HeldFile(inst); }
            catch (IOException) { }
            catch (UnauthorizedAccessException) { }
        }
        int code;
        Dictionary<string, object> stopped;
        using (held) stopped = RunInstaller(job, held, inst, to, from, out code);
        if (stopped != null) return stopped;
        Log("Installer finished: " + code);
        if (code == 0)
        {
            StartTray();
            if (Healthy(to)) return Result(true, to, "StormAmp is updated to " + to);
            Log("The new version didn't answer: putting " + from + " back");
        }
        string why = code == 0 ? to + " didn't start properly" : "its installer stopped (" + code + ")";
        KillApp();
        string rerr = Restore();
        if (rerr != null) return Result(false, "", "Updating to " + to + " failed (" + why + "), and putting " + from + " back failed too: " + rerr + ". Reinstall StormAmp.");
        var failed = Result(false, from, "Updating to " + to + " failed (" + why + "): StormAmp is back on " + from);
        // (which version it was: the new one may have started far enough to forget it was being tried, before it
        // failed to answer - the old one, back, then had nothing to tell it not to try again. Second review, 27 Nov)
        failed["tried"] = to;
        Back(failed);
        Forget();
        if (!Healthy(from)) failed["message"] = failed["message"] + ", but it doesn't answer either: see the server log";
        return failed;
    }

    // (the copy kept has been put back: there's nothing to roll back to any more, and no list to allow one by)
    static void Forget()
    {
        try { File.Delete(Path.Combine(upd, "previous.json")); } catch (Exception) { }   // (never the reason a right result is replaced)
        try { File.Delete(Path.Combine(app, Kept.ListName)); } catch (Exception) { }
    }

    // The checks, the copy kept, and the installer run - all while the installer is held open (Apply). null: it ran,
    // and `code` is how it ended. Else it didn't go ahead: the result, with the server started again.
    static Dictionary<string, object> RunInstaller(Dictionary<string, object> job, HeldFile held, string inst, string to, string from, out int code)
    {
        code = -1;
        if (held == null || held.Sha256 != Str(job, "sha256").ToLowerInvariant())
            return Back(Result(false, from, "The update's installer isn't the one that was checked: nothing was changed"));
        // ...and signed: the release's own list, checked here with StormAmp's key, not taken on apply.json's word
        // (Release.cs, audit 2026-11-27)
        string installed = "";
        try { installed = File.ReadAllText(Path.Combine(app, "VERSION")).Trim(); } catch (IOException) { }
        string refused = Release.Refused(job, held.Sha256, installed, Release.PublicKey);
        if (refused != null)
        {
            Log("Refused: " + refused);
            return Back(Result(false, from, refused + ": nothing was changed"));
        }
        if (icon != null) icon.Text = "StormAmp: updating to " + (to.Length > 30 ? to.Substring(0, 30) : to);
        int rc = Robocopy(app, prev);
        if (rc >= 8)
            return Back(Result(false, from, "Couldn't keep a copy of this version first (robocopy " + rc + "): nothing was changed"));
        // what went into the copy, listed in the program folder: Roll Back checks the copy against it (Kept).
        // With no list (it couldn't be written) an update still goes ahead; it's Roll Back that then won't.
        string list = Path.Combine(app, Kept.ListName);
        try { Kept.Write(app, list); }
        catch (Exception e)
        {
            Log("Couldn't list what was kept (Roll Back to " + from + " won't be allowed): " + e.Message);
            try { File.Delete(list); } catch (Exception) { }
        }
        File.WriteAllText(Path.Combine(upd, "previous.json"), "{\"version\": \"" + from.Replace("\"", "") + "\"}");
        var psi = new ProcessStartInfo(inst, "/VERYSILENT /SUPPRESSMSGBOXES /NORESTART /NOCANCEL /DIR=\"" + app + "\" /LOG=\"" + Path.Combine(upd, "install.log") + "\"");
        psi.UseShellExecute = false;
        using (var p = Process.Start(psi))
        {
            if (!p.WaitForExit(20 * 60 * 1000)) { try { p.Kill(); } catch (Exception) { } code = -1; }
            else code = p.ExitCode;
        }
        return null;
    }

    static void WaitForTray()
    {
        if (service)
        {
            // (the service saves and stops its server first; if it won't stop, KillApp below ends what's left)
            if (!ServiceInfo.Stop(60)) Log("The service didn't stop in 60 s");
            Thread.Sleep(1500);
            return;
        }
        for (int i = 0; i < 120; i++)
        {
            Mutex m;
            if (!Mutex.TryOpenExisting(Names.Mutex, out m)) break;
            m.Dispose();
            Thread.Sleep(500);
        }
        Thread.Sleep(1500);                         // (its server, in its job object, ends with it)
    }


    static string Restore()
    {
        KillApp();
        int rc = Robocopy(prev, app);
        return rc >= 8 ? "robocopy " + rc : null;
    }

    // (anything still running from the program folder: the tray app, its Python, FFmpeg)
    static void KillApp()
    {
        foreach (var p in Process.GetProcesses())
        {
            try
            {
                if (p.Id == Process.GetCurrentProcess().Id) continue;
                string f = p.MainModule.FileName;
                if (f.StartsWith(app + "\\", StringComparison.OrdinalIgnoreCase)) { p.Kill(); p.WaitForExit(5000); }
            }
            catch (Exception) { }
        }
        Thread.Sleep(1000);
    }

    static int Robocopy(string from, string to)
    {
        var psi = new ProcessStartInfo("robocopy.exe", "\"" + from + "\" \"" + to + "\" /MIR /XD __pycache__ /XF " + Kept.ListName + " /R:2 /W:2 /NFL /NDL /NJH /NJS /NP");
        psi.UseShellExecute = false;
        psi.CreateNoWindow = true;
        using (var p = Process.Start(psi))
        {
            p.WaitForExit();
            Log("robocopy " + from + " -> " + to + ": " + p.ExitCode);
            return p.ExitCode;
        }
    }

    static void StartTray()
    {
        if (service)
        {
            if (!ServiceInfo.Start(60)) Log("The service didn't start");
            return;
        }
        var psi = new ProcessStartInfo(Path.Combine(app, "StormAmp.exe"));
        psi.WorkingDirectory = app;
        psi.UseShellExecute = true;
        try { Process.Start(psi); } catch (Exception e) { Log("Couldn't start the tray app: " + e.Message); }
    }

    // the new version answers, as itself: its VERSION file says so, and the server answers (up to 2 minutes)
    static bool Healthy(string version)
    {
        string v = "";
        try { v = File.ReadAllText(Path.Combine(app, "VERSION")).Trim(); } catch (IOException) { }
        if (v != version) { Log("VERSION says " + v + ", not " + version); return false; }
        for (int i = 0; i < 60; i++)
        {
            Thread.Sleep(2000);
            try
            {
                var rq = (HttpWebRequest)WebRequest.Create(Names.Url + "/api/find");
                rq.Timeout = 5000;
                rq.Proxy = null;
                using (var rs = (HttpWebResponse)rq.GetResponse())
                    if ((int)rs.StatusCode == 200) { Log("It answers (" + version + ")"); return true; }
            }
            catch (WebException) { }
        }
        Log("No answer from " + Names.Url);
        return false;
    }

}

// A job object that ends its processes when its last handle closes, i.e. when this
// program exits for any reason.
static class Job
{
    [DllImport("kernel32.dll", CharSet = CharSet.Unicode)] static extern IntPtr CreateJobObject(IntPtr attrs, string name);
    [DllImport("kernel32.dll")] static extern bool SetInformationJobObject(IntPtr job, int infoClass, IntPtr info, uint length);
    [DllImport("kernel32.dll")] static extern bool AssignProcessToJobObject(IntPtr job, IntPtr process);

    [StructLayout(LayoutKind.Sequential)]
    struct BasicLimits
    {
        public long PerProcessUserTimeLimit, PerJobUserTimeLimit;
        public uint LimitFlags;
        public UIntPtr MinimumWorkingSetSize, MaximumWorkingSetSize;
        public uint ActiveProcessLimit;
        public UIntPtr Affinity;
        public uint PriorityClass, SchedulingClass;
    }
    [StructLayout(LayoutKind.Sequential)]
    struct IoCounters { public ulong a, b, c, d, e, f; }
    [StructLayout(LayoutKind.Sequential)]
    struct ExtendedLimits
    {
        public BasicLimits Basic;
        public IoCounters Io;
        public UIntPtr ProcessMemoryLimit, JobMemoryLimit, PeakProcessMemoryUsed, PeakJobMemoryUsed;
    }

    public static IntPtr Create()
    {
        IntPtr job = CreateJobObject(IntPtr.Zero, null);
        var info = new ExtendedLimits();
        info.Basic.LimitFlags = 0x2000;  // JOB_OBJECT_LIMIT_KILL_ON_JOB_CLOSE
        int len = Marshal.SizeOf(typeof(ExtendedLimits));
        IntPtr p = Marshal.AllocHGlobal(len);
        try
        {
            Marshal.StructureToPtr(info, p, false);
            SetInformationJobObject(job, 9, p, (uint)len);  // 9 = JobObjectExtendedLimitInformation
        }
        finally { Marshal.FreeHGlobal(p); }
        return job;
    }

    public static void Add(IntPtr job, IntPtr process) { AssignProcessToJobObject(job, process); }
}
