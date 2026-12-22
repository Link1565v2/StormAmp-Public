// Full screen (StormAmpPlayer/FullScreen.cs), with a real window and a real WebView2. It all happens on a Windows
// desktop of its own (CreateDesktop), which is never switched to: nothing shows on the screen, and it can't see or
// touch the windows that are. That desktop has no taskbar, so whether the taskbar's covered is checked by the window's
// size only: it needs a look in the real app.
//   dotnet run                 0: all passed
//   dotnet run -- run <exe>    starts a program on such a desktop and waits for it: a test copy of the app itself,
//                              driven over STORMAMP_PLAYER_DEBUG_PORT, with nothing on the screen
using System.Runtime.InteropServices;
using System.Text;
using Microsoft.Web.WebView2.Core;
using Microsoft.Web.WebView2.WinForms;
using StormAmpPlayer;

static class P
{
    [STAThread]
    static int Main(string[] a)
    {
        if (a.Length == 2 && a[0] == "child") return Child(a[1]);
        var log = Path.Combine(Path.GetTempPath(), $"fullscreen-selftest-{Environment.ProcessId}.txt");
        var run = a.Length == 2 && a[0] == "run" ? a[1] : null;
        var name = "StormAmpFsTest" + Environment.ProcessId;
        var d = CreateDesktop(name, 0, 0, 0, 0x10000000, 0);
        if (d == 0) { Console.WriteLine("no desktop could be made: " + Marshal.GetLastWin32Error()); return 2; }
        try
        {
            var si = new STARTUPINFO { cb = Marshal.SizeOf<STARTUPINFO>(), lpDesktop = name };
            var cmd = new StringBuilder(run != null ? $"\"{run}\"" : $"\"{Environment.ProcessPath}\" child \"{log}\"");
            if (!CreateProcess(null, cmd, 0, 0, false, 0x08000000, 0, null, ref si, out var pi)) { Console.WriteLine("didn't start: " + Marshal.GetLastWin32Error()); return 2; }
            uint code = 3;
            if (run != null) { Console.WriteLine(pi.pid); WaitForSingleObject(pi.hProcess, 0xFFFFFFFF); return 0; }
            if (WaitForSingleObject(pi.hProcess, 90_000) != 0) { TerminateProcess(pi.hProcess, 3); Console.WriteLine("took too long: stopped"); }
            else GetExitCodeProcess(pi.hProcess, out code);
            if (File.Exists(log)) { Console.Write(File.ReadAllText(log)); File.Delete(log); }
            return (int)code;
        }
        finally { CloseDesktop(d); }
    }

    static string _log = "";
    static int _bad;
    static void Say(string s) => File.AppendAllText(_log, s + "\n");
    static void Check(bool ok, string what, object? got = null) { if (!ok) _bad++; Say((ok ? "ok    " : "FAIL  ") + what + (ok || got == null ? "" : $"   (got {got})")); }

    static int Child(string log)
    {
        _log = log;
        ApplicationConfiguration.Initialize();
        Application.ThreadException += (_, e) => { Check(false, "no exception", e.Exception); Application.Exit(); };
        var f = new Win();
        f.Shown += async (_, _) =>
        {
            try { await Run(f); } catch (Exception e) { Check(false, "no exception", e); }
            Say(_bad == 0 ? "all passed" : $"{_bad} FAILED");
            Application.Exit();
        };
        Application.Run(f);
        return _bad == 0 ? 0 : 1;
    }

    sealed class Win : Form
    {
        public readonly FullScreen Full; public readonly KeepScreenOn Awake; public bool Handled = true;
        public Win()
        {
            Full = new FullScreen(this); Awake = new KeepScreenOn(this);
            Text = "full screen test"; StartPosition = FormStartPosition.Manual; MinimumSize = new Size(420, 480);
            Bounds = Place(Screen.PrimaryScreen!);
        }
        protected override void OnResize(EventArgs e) { base.OnResize(e); Awake?.Refresh(); }
        protected override void WndProc(ref Message m) { Full?.Before(ref m); base.WndProc(ref m); Full?.After(ref m); }
    }
    static Rectangle Place(Screen s) => new(s.WorkingArea.X + 133, s.WorkingArea.Y + 87, 1001, 703);
    static Rectangle At(Form f) { GetWindowRect(f.Handle, out var r); return Rectangle.FromLTRB(r.l, r.t, r.r, r.b); }
    static bool Frame(Form f) => (GetWindowLong(f.Handle, -16) & 0x00CF0000) == 0x00CF0000;
    static Task Soon(int ms = 250) => Task.Delay(ms);

    static async Task Run(Win f)
    {
        Say("monitors: " + string.Join("; ", Screen.AllScreens.Select(s => $"{s.Bounds} at {Dpi(s) * 100 / 96}%")));
        foreach (var s in Screen.AllScreens)
        {
            var n = $"[{s.Bounds.Width}x{s.Bounds.Height} at {Dpi(s) * 100 / 96}%] ";
            for (int i = 0; i < 2; i++) f.Bounds = Place(s);
            await Soon();
            var was = At(f);

            // a window of ordinary size
            f.Full.Set(true); await Soon();
            Check(At(f) == s.Bounds, n + "covers all of the monitor it's on", At(f));
            Check(f.ClientSize == s.Bounds.Size && !Frame(f), n + "with no title bar or borders", f.ClientSize);
            f.Full.Set(false); await Soon();
            Check(At(f) == was && Frame(f), n + "goes back to exactly its place and size", $"{At(f)}, was {was}");
            Check(f.WindowState == FormWindowState.Normal, n + "an ordinary window again");

            // maximised, from that size
            f.WindowState = FormWindowState.Maximized; await Soon();
            var big = At(f); var back = f.RestoreBounds;
            f.Full.Set(true); await Soon();
            Check(At(f) == s.Bounds && f.ClientSize == s.Bounds.Size, n + "from maximised: covers all of the monitor", At(f));
            f.Full.Set(false); await Soon();
            Check(At(f) == big && f.WindowState == FormWindowState.Maximized, n + "back to maximised", $"{At(f)} {f.WindowState}, was {big}");
            Check(f.RestoreBounds == back, n + "maximised, the size kept for the window is its own", f.RestoreBounds);
            f.WindowState = FormWindowState.Normal; await Soon();
            Check(At(f) == was, n + "and Restore Down still goes to its size from before", At(f));

            // half the screen, as snapped: the place Windows keeps for it is the one from before the snap
            var half = new Rectangle(s.WorkingArea.X, s.WorkingArea.Y, s.WorkingArea.Width / 2, s.WorkingArea.Height);
            f.Bounds = half; await Soon();
            f.Full.Set(true); await Soon(); f.Full.Set(false); await Soon();
            Check(At(f) == half, n + "a window filling half the screen goes back to its half", At(f));
            f.Bounds = Place(s); await Soon();

            // minimised while full screen, and brought back
            f.Full.Set(true); await Soon();
            f.WindowState = FormWindowState.Minimized; await Soon();
            Check(IsIconic(f.Handle), n + "minimises while full screen");
            f.WindowState = FormWindowState.Normal; await Soon();
            Check(At(f) == s.Bounds, n + "and comes back full screen", At(f));
            // left while minimised: put right when it's back
            f.WindowState = FormWindowState.Minimized; await Soon();
            f.Full.Set(false); await Soon();
            Check(IsIconic(f.Handle), n + "left while minimised: stays minimised");
            f.WindowState = FormWindowState.Normal; await Soon();
            Check(At(f) == was && Frame(f), n + "and comes back as the window it was", At(f));
            // maximised, full screen, minimised, back
            f.WindowState = FormWindowState.Maximized; await Soon();
            f.Full.Set(true); await Soon();
            f.WindowState = FormWindowState.Minimized; await Soon();
            f.WindowState = FormWindowState.Maximized; await Soon();
            Check(At(f) == s.Bounds, n + "maximised, full screen, minimised and back: full screen", At(f));
            f.Full.Set(false); await Soon();
            Check(At(f) == big && f.WindowState == FormWindowState.Maximized, n + "and then maximised", At(f));
            f.WindowState = FormWindowState.Normal; await Soon();

            // to the tray and back (MainForm leaves full screen first)
            f.Full.Set(true); await Soon();
            f.Full.Set(false); f.Hide(); await Soon(); f.Show(); await Soon();
            Check(At(f) == was && Frame(f), n + "to the tray and back: the window it was", At(f));

            // moved by something else while full screen
            f.Full.Set(true); await Soon();
            SetWindowPos(f.Handle, 0, s.Bounds.X + 40, s.Bounds.Y + 40, 900, 700, 4); await Soon();
            Check(At(f) == s.Bounds, n + "resized by something else while full screen: still all of it", At(f));
            // Windows saying the monitors changed
            SendMessage(f.Handle, 0x7E, 32, 0); await Soon();
            Check(At(f) == s.Bounds, n + "still all of it after the monitors are said to have changed", At(f));
            f.Full.Set(false); await Soon();
            Check(At(f) == was, n + "and back", At(f));
        }

        // to another monitor while full screen (Win+Shift+arrow), and back to where it was
        if (Screen.AllScreens is { Length: > 1 } all)
        {
            for (int i = 0; i < 2; i++) f.Bounds = Place(all[0]);
            await Soon();
            var was = At(f); var min = f.MinimumSize;
            f.Full.Set(true); await Soon();
            SetWindowPos(f.Handle, 0, all[1].Bounds.X + 10, all[1].Bounds.Y + 10, 800, 600, 4); await Soon();
            Check(At(f) == all[1].Bounds, "sent to the other monitor: covers that one", At(f));
            f.Full.Set(false); await Soon();
            Check(f.MinimumSize == min, "its smallest size as it was", f.MinimumSize);
            Check(At(f) == was, "and back to its place on the first, with its own scaling", $"{At(f)}, was {was}");
        }
        else Say("skip  (one monitor: moving between two isn't checked)");

        // the place it was on is gone (a monitor unplugged): somewhere that can be seen
        f.Bounds = Place(Screen.PrimaryScreen!); await Soon();
        SetWindowPos(f.Handle, 0, 30000, 30000, 900, 700, 4); await Soon();
        f.Full.Set(true); await Soon();
        Check(Screen.AllScreens.Any(s => s.Bounds == At(f)), "from a place that isn't on any monitor: covers a real one", At(f));
        f.Full.Set(false); await Soon();
        Check(Screen.AllScreens.Any(s => s.WorkingArea.Contains(At(f))), "its monitor gone: back as a window on one that's there", At(f));

        // the screen kept on: only asked for, and only in sight
        f.Awake.Ask(true); Check(f.Awake.On, "asked: the screen's kept on");
        f.WindowState = FormWindowState.Minimized; await Soon(); Check(!f.Awake.On, "minimised: it may sleep");
        f.WindowState = FormWindowState.Normal; await Soon(); Check(f.Awake.On, "back: kept on again");
        f.Awake.Ask(false); Check(!f.Awake.On, "no longer asked: it may sleep");

        // ---- a page going full screen in a real WebView2
        var home = Screen.PrimaryScreen!;
        f.Bounds = Place(home); await Soon();
        var w = new WebView2 { Dock = DockStyle.Fill }; f.Controls.Add(w);
        var data = Path.Combine(Path.GetTempPath(), "fullscreen-selftest-wv-" + Environment.ProcessId);
        try
        {
            await w.EnsureCoreWebView2Async(await CoreWebView2Environment.CreateAsync(null, data));
            var done = new TaskCompletionSource();
            w.NavigationCompleted += (_, _) => done.TrySetResult();
            var site = Directory.CreateDirectory(data + "-site").FullName;
            File.WriteAllText(Path.Combine(site, "i.html"), "<!doctype html><body style='margin:0'><div id=v style='background:#125'>picture</div><script>window.keys=[];addEventListener('keydown',e=>keys.push(e.key),true)</script>");
            w.CoreWebView2.SetVirtualHostNameToFolderMapping("fs.test", site, CoreWebView2HostResourceAccessKind.Allow);
            w.CoreWebView2.Navigate("https://fs.test/i.html");
            await done.Task;
            async Task<string> Js(string js) => System.Text.Json.JsonDocument.Parse(await w.CoreWebView2.CallDevToolsProtocolMethodAsync("Runtime.evaluate",
                System.Text.Json.JsonSerializer.Serialize(new { expression = js, awaitPromise = true, returnByValue = true, userGesture = true }))).RootElement.GetProperty("result").TryGetProperty("value", out var v) ? v.ToString() : "";
            const string GO = "v.requestFullscreen().then(() => new Promise(r => setTimeout(() => r(innerWidth + 'x' + innerHeight + ' ' + v.clientWidth), 400)), e => 'refused: ' + e)";
            f.Activate(); w.Focus(); await Soon();   // (WebView2 refuses full screen in a window that isn't the active one)
            var was = At(f);
            // as it was before 20 Dec 2026: nobody listening
            var said = await Js(GO);
            Check(At(f) == was && w.CoreWebView2.ContainsFullScreenElement, $"the cause: with the app not listening, the page is \"full screen\" ({said}) and the window doesn't change", At(f));
            await Js("document.exitFullscreen()"); await Soon();

            w.CoreWebView2.ContainsFullScreenElementChanged += (_, _) => f.Full.Page(w.CoreWebView2.ContainsFullScreenElement);
            f.Full.LeavePage += () => _ = w.ExecuteScriptAsync("document.fullscreenElement && document.exitFullscreen()");
            int f11 = 0; w.KeyDown += (_, e) => { if (e.KeyCode == Keys.F11) { e.Handled = true; f11++; f.Full.Toggle(); } };
            said = await Js(GO); await Soon();
            Check(At(f) == home.Bounds, "the page full screen: the window covers the monitor", At(f));
            var css = await Js("Math.round(innerWidth * devicePixelRatio) + 'x' + Math.round(innerHeight * devicePixelRatio)");
            Check(css == $"{home.Bounds.Width}x{home.Bounds.Height}", "and the page has every pixel of it", css);
            await Js("document.exitFullscreen()"); await Soon();
            Check(At(f) == was && Frame(f), "the page leaving it: the window as it was", At(f));

            // the whole app in it, then the page, then the page out: still the whole app
            f.Full.Set(true); await Soon(); await Js(GO); await Js("document.exitFullscreen()"); await Soon();
            Check(At(f) == home.Bounds && f.Full.App, "a visualiser closed while the whole app's full screen: the app stays so", At(f));
            f.Full.Set(false); await Soon();
            Check(At(f) == was, "then out", At(f));

            // out of everything at once (F11, or to the tray), the page's too
            await Js(GO); await Soon(); f.Full.Toggle(); await Soon(500);
            Check(At(f) == was && await Js("!document.fullscreenElement") == "True", "F11 in a full-screen visualiser leaves it, page and window", At(f));
            await Js(GO); await Soon();
            Check(At(f) == home.Bounds, "and it can go full screen again after", At(f));

            // real keys, as Windows gives them to the page's own window
            f.Activate(); w.Focus(); await Soon();
            var page = Deepest(w.Handle);
            Key(page, 0x1B, 0x01); await Soon(700);
            Check(At(f) == was && await Js("!document.fullscreenElement") == "True", "Esc leaves the page's full screen, and the window with it", At(f));
            Say("note  keys the page itself saw for that Esc: " + await Js("JSON.stringify(keys)"));
            Key(page, 0x7A, 0x57); await Soon(500);
            Check(f11 == 1 && At(f) == home.Bounds, "F11 pressed in the page: the whole app full screen", $"{f11}, {At(f)}");
            Key(page, 0x7A, 0x57); await Soon(500);
            Check(f11 == 2 && At(f) == was, "F11 again: back", $"{f11}, {At(f)}");
        }
        finally { w.Dispose(); await Soon(800); foreach (var x in new[] { data, data + "-site" }) try { Directory.Delete(x, true); } catch { } }
    }

    static nint Deepest(nint h)
    {
        nint found = h;
        EnumChildWindows(h, (c, _) => { var b = new StringBuilder(80); GetClassName(c, b, 80); if (b.ToString().StartsWith("Chrome_WidgetWin")) found = c; return true; }, 0);
        return found;
    }
    static void Key(nint h, int vk, int scan)
    {
        bool ext = false;
        PostMessage(h, 0x100, vk, 1 | scan << 16 | (ext ? 1 << 24 : 0));
        PostMessage(h, 0x101, vk, unchecked((nint)(int)(0xC0000001u | (uint)scan << 16)));
    }
    static uint Dpi(Screen s) { GetDpiForMonitor(MonitorFromPoint(new PT { x = s.Bounds.X + 5, y = s.Bounds.Y + 5 }, 2), 0, out var x, out _); return x; }

    delegate bool EnumProc(nint h, nint l);
    [StructLayout(LayoutKind.Sequential)] struct RC { public int l, t, r, b; }
    [StructLayout(LayoutKind.Sequential)] struct PT { public int x, y; }
    [StructLayout(LayoutKind.Sequential)] struct PROCESS_INFORMATION { public nint hProcess, hThread; public int pid, tid; }
    [StructLayout(LayoutKind.Sequential, CharSet = CharSet.Unicode)]
    struct STARTUPINFO
    {
        public int cb; public string? lpReserved; public string? lpDesktop; public string? lpTitle;
        public int dwX, dwY, dwXSize, dwYSize, dwXCountChars, dwYCountChars, dwFillAttribute, dwFlags;
        public short wShowWindow, cbReserved2; public nint lpReserved2, hStdInput, hStdOutput, hStdError;
    }
    [DllImport("user32.dll", CharSet = CharSet.Unicode, SetLastError = true)] static extern nint CreateDesktop(string n, nint d, nint m, int f, uint access, nint sa);
    [DllImport("user32.dll")] static extern bool CloseDesktop(nint d);
    [DllImport("kernel32.dll", CharSet = CharSet.Unicode, SetLastError = true)] static extern bool CreateProcess(string? app, StringBuilder cmd, nint pa, nint ta, bool inherit, uint flags, nint env, string? dir, ref STARTUPINFO si, out PROCESS_INFORMATION pi);
    [DllImport("kernel32.dll")] static extern uint WaitForSingleObject(nint h, uint ms);
    [DllImport("kernel32.dll")] static extern bool GetExitCodeProcess(nint h, out uint code);
    [DllImport("kernel32.dll")] static extern bool TerminateProcess(nint h, uint code);
    [DllImport("user32.dll")] static extern bool GetWindowRect(nint h, out RC r);
    [DllImport("user32.dll")] static extern int GetWindowLong(nint h, int i);
    [DllImport("user32.dll")] static extern bool IsIconic(nint h);
    [DllImport("user32.dll")] static extern bool SetWindowPos(nint h, nint after, int x, int y, int cx, int cy, uint flags);
    [DllImport("user32.dll")] static extern nint SendMessage(nint h, int m, nint w, nint l);
    [DllImport("user32.dll")] static extern bool PostMessage(nint h, int m, nint w, nint l);
    [DllImport("user32.dll")] static extern bool EnumChildWindows(nint h, EnumProc p, nint l);
    [DllImport("user32.dll", CharSet = CharSet.Unicode)] static extern int GetClassName(nint h, StringBuilder b, int n);
    [DllImport("user32.dll")] static extern nint MonitorFromPoint(PT p, uint f);
    [DllImport("shcore.dll")] static extern int GetDpiForMonitor(nint m, int t, out uint x, out uint y);
}
