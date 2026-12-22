namespace StormAmpPlayer;

static class Program
{
    /// <summary>One StormAmp Player at a time: opening it again shows the one that's running (from the tray).
    /// --hidden: started with Windows, to the tray. --after-update: the new version, started by the old one's
    /// updater (Updater.Install): it waits for that one to close, then tidies away its file.</summary>
    [STAThread]
    static void Main(string[] args)
    {
        var who = Environment.UserName.Replace('\\', '_') + "-" + PcMusic.IdOf(Settings.DataDir).ToString("x");
        using var one = new Mutex(true, $"StormAmpPlayer-{who}", out bool first);
        using var show = new EventWaitHandle(false, EventResetMode.AutoReset, $"StormAmpPlayer-show-{who}");
        bool after = args.Contains("--after-update");
        if (!first && after)
        {
            try { first = one.WaitOne(TimeSpan.FromSeconds(30)); }
            catch (AbandonedMutexException) { first = true; }
        }
        if (!first) { show.Set(); return; }
        Updater.TidyAfterUpdate(wait: after);
        // (for the installer, setup.iss AppMutex: "StormAmp is running, close it first")
        using var running = new Mutex(false, "StormAmpPlayerRunning");
        Updater.NoteVersion();

        ApplicationConfiguration.Initialize();
        // (anything not caught: written to crash.log and said plainly, audit L16. On the window's thread it carries
        // on, as WinForms' own box would let it; anywhere else the app has to close, and says so)
        Application.SetUnhandledExceptionMode(UnhandledExceptionMode.CatchException);
        Application.ThreadException += (_, e) => Crashed(e.Exception, "window", closing: false);
        AppDomain.CurrentDomain.UnhandledException += (_, e) =>
            Crashed(e.ExceptionObject as Exception ?? new Exception(e.ExceptionObject?.ToString()), "background", closing: e.IsTerminating);
        TaskScheduler.UnobservedTaskException += (_, e) => { Crash.Log(e.Exception, "task"); e.SetObserved(); };
        var form = new MainForm(Settings.Load(), startHidden: args.Contains("--hidden"));
        // (another start of it: this one shown instead)
        var waiter = new Thread(() =>
        {
            while (true)
            {
                show.WaitOne();
                if (form.IsDisposed) return;
                try { form.BeginInvoke(form.ShowFromTray); } catch { return; }
            }
        }) { IsBackground = true, Name = "show" };
        waiter.Start();
        Application.Run(form);
    }

    static int _told;
    /// <summary>Written down, and the person told: once a run for one it carries on from (a fault that comes
    /// back every few seconds isn't a box every few seconds), always for one it has to close for.</summary>
    static void Crashed(Exception e, string where, bool closing)
    {
        var log = Crash.Log(e, where);
        if (!closing && Interlocked.Exchange(ref _told, 1) == 1) return;
        try
        {
            MessageBox.Show(closing
                    ? $"StormAmp ran into a problem it didn't expect, and has to close. Open it again to carry on.\n\nWhat went wrong is written in {log}"
                    : $"StormAmp ran into a problem it didn't expect. It's carrying on, but if something isn't working, quit it (right-click its tray icon, Quit) and open it again.\n\nWhat went wrong is written in {log}",
                "StormAmp", MessageBoxButtons.OK, closing ? MessageBoxIcon.Error : MessageBoxIcon.Warning);
        }
        catch { /* (no window can be shown: it's in the log) */ }
    }
}
