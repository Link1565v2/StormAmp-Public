// StormAmpService.exe: runs the StormAmp server as a Windows service, so it starts with the PC and keeps running
// when nobody is signed in. A choice: the tray app (StormAmp.exe) stays the normal way, and this can be turned on
// and off at any time with  StormAmpService.exe --setup  (Start menu: StormAmp Service Mode).
//
//   --setup [on|off]    the guided switch: adds or removes the service on this install (the installer and the tray
//                       menu say which; with neither it offers whichever isn't set). Asks Windows for admin.
//   --status            what's set up now
//   --keep-plex on|off  whether the service starts Plex Media Server when it isn't running
//   --console <event>   (tests) the same supervising, in this window, until the named event is set
//   --moved-from <folder>   (the installer) this install was in that folder before: the start-up entry, and the service
//                       if there is one, are brought here. Asks Windows for admin only if there's a service.
//   --install, --finish, --uninstall, --repoint, --lock-folders, --unlock-folders    the admin steps --setup runs
//
// Which account: the server's saved sign-ins are encrypted for one Windows account (dpapi.py), and it reads Plex's
// settings from that account's registry, so it must run as the person who set StormAmp up. Built-in accounts
// (LocalSystem and so on) are refused: they can't read those sign-ins, and would run code from a folder other
// people on the PC may be able to write in. The password is only ever typed into Windows' own Services window:
// this program never asks for it, sees it or keeps it.
using System;
using System.Collections.Generic;
using System.ComponentModel;
using System.Diagnostics;
using System.IO;
using System.Linq;
using System.Net;
using System.Runtime.InteropServices;
using System.Security.Principal;
using System.ServiceProcess;
using System.Threading;
using Microsoft.Win32;

static class Paths
{
    public static readonly string Dir = AppDomain.CurrentDomain.BaseDirectory.TrimEnd('\\');
    public static string Exe { get { return Path.Combine(Dir, "StormAmpService.exe"); } }
    public static string Tray { get { return Path.Combine(Dir, "StormAmp.exe"); } }

    /// <summary>The data folder, as app.py's _data_dir takes it from data-folder.txt. Empty if there's none.</summary>
    public static string Data
    {
        get
        {
            try
            {
                string f = Path.Combine(Dir, "data-folder.txt");
                if (!File.Exists(f)) return "";
                string d = (File.ReadAllLines(f).FirstOrDefault() ?? "").Trim().Trim('"', '﻿');
                return string.IsNullOrEmpty(d) ? "" : Environment.ExpandEnvironmentVariables(d);
            }
            catch (Exception) { return ""; }
        }
    }

    public static string Url
    {
        get
        {
            int n;
            string p = Environment.GetEnvironmentVariable("PPE_PORT") ?? "";
            return "http://127.0.0.1:" + (int.TryParse(p, out n) && n > 0 && n < 65536 ? n : 8765);
        }
    }

    public static void Log(string line)
    {
        try
        {
            string d = Data.Length > 0 && Directory.Exists(Data) ? Path.Combine(Data, "logs") : Path.GetTempPath();
            Directory.CreateDirectory(d);
            File.AppendAllText(Path.Combine(d, "service.log"), DateTime.Now.ToString("yyyy-MM-dd HH:mm:ss  ") + line + Environment.NewLine);
        }
        catch (Exception) { }
    }

    public static bool Answers()
    {
        try
        {
            var rq = (HttpWebRequest)WebRequest.Create(Url + "/api/find");
            rq.Timeout = 4000;
            rq.Proxy = null;
            using (var rs = (HttpWebResponse)rq.GetResponse()) return (int)rs.StatusCode == 200;
        }
        catch (Exception) { return false; }
    }
}

/// <summary>Keeps one server running: starts it, starts it again if it stops (a Restart from Settings is the server
/// simply stopping), hands an update over to the updater, and stops it cleanly.</summary>
class Supervisor
{
    const int StopWaitMs = 20000;
    readonly string stopName = "Local\\StormAmpServerStop-" + Guid.NewGuid().ToString("N");
    readonly EventWaitHandle stopServer;
    readonly ManualResetEvent stopAsked = new ManualResetEvent(false);
    readonly IntPtr job = Job.Create();
    Thread loop;
    Process server;
    DateTime updaterAt = DateTime.MinValue;

    public Supervisor() { stopServer = new EventWaitHandle(false, EventResetMode.ManualReset, stopName); }

    public void Start()
    {
        loop = new Thread(Loop) { IsBackground = true, Name = "supervisor" };
        loop.Start();
        new Thread(KeepPlexLoop) { IsBackground = true, Name = "keep-plex" }.Start();
    }

    // Keep Plex Running: starts Plex if it's been missing at two checks in a row. It's left running when this service
    // stops, and isn't in the server's job, so restarting StormAmp never touches Plex.
    // Only while nobody is signed in with the tray icon keeping Plex (KeepPlex.KeeperSignedIn): a copy started here is
    // in session 0, with no Plex icon, and the owner opening Plex then got a second copy (2026-12-24). At sign-in the
    // tray sets HandOverEvent and this closes its session 0 copy, so the tray can start Plex in the owner's session.
    void KeepPlexLoop()
    {
        int missing = 0;
        DateTime last = DateTime.MinValue;
        bool noExe = false;
        EventWaitHandle handOver = HandOverEvent();
        WaitHandle[] waits = handOver != null ? new WaitHandle[] { stopAsked, handOver } : new WaitHandle[] { stopAsked };
        while (true)
        {
            int got = WaitHandle.WaitAny(waits, KeepPlex.CheckMs);
            if (got == 0) break;
            try
            {
                if (got == 1)
                {
                    if (KeepPlex.KeeperSignedIn()) CloseSessionZeroPlex();
                    missing = 0;
                    continue;
                }
                if (!KeepPlex.On || KeepPlex.Running || KeepPlex.Updating || KeepPlex.KeeperSignedIn()) { missing = 0; continue; }
                if (++missing < 2 || (DateTime.Now - last).TotalMilliseconds < KeepPlex.GapMs) continue;
                string exe = KeepPlex.Exe;
                if (!File.Exists(exe))
                {
                    if (!noExe) Paths.Log("Keep Plex Running: Plex Media Server isn't at " + exe);
                    noExe = true;
                    continue;
                }
                noExe = false;
                // (read again just before: StormKeeper turns this off while a backup or restore needs Plex stopped)
                if (!KeepPlex.On || KeepPlex.Running || KeepPlex.KeeperSignedIn()) { missing = 0; continue; }
                last = DateTime.Now;
                var psi = new ProcessStartInfo(exe) { UseShellExecute = false, WorkingDirectory = Path.GetDirectoryName(exe) };
                // (Plex keeps its library under this: it must be the owner's own, never a new empty one)
                if (string.IsNullOrEmpty(psi.EnvironmentVariables["LOCALAPPDATA"]))
                    psi.EnvironmentVariables["LOCALAPPDATA"] = Environment.GetFolderPath(Environment.SpecialFolder.LocalApplicationData);
                using (var p = Process.Start(psi)) Paths.Log("Keep Plex Running: Plex wasn't running, started it (process " + p.Id + ")");
                missing = 0;
            }
            catch (Exception e) { Paths.Log("Keep Plex Running: couldn't start Plex: " + e.Message); }
        }
        if (handOver != null) handOver.Dispose();
    }

    // (this Windows user's only: the tray icon, signed in as the same account, sets it; nobody else can)
    static EventWaitHandle HandOverEvent()
    {
        try
        {
            var sec = new System.Security.AccessControl.EventWaitHandleSecurity();
            sec.AddAccessRule(new System.Security.AccessControl.EventWaitHandleAccessRule(WindowsIdentity.GetCurrent().User,
                System.Security.AccessControl.EventWaitHandleRights.FullControl, System.Security.AccessControl.AccessControlType.Allow));
            bool made;
            return new EventWaitHandle(false, EventResetMode.AutoReset, KeepPlex.HandOverEvent, out made, sec);
        }
        catch (Exception e) { Paths.Log("Keep Plex Running: can't hand Plex over at sign-in: " + e.Message); return null; }
    }

    [DllImport("user32.dll")] static extern bool EnumWindows(EnumWindowsProc cb, IntPtr lParam);
    [DllImport("user32.dll")] static extern uint GetWindowThreadProcessId(IntPtr hWnd, out uint pid);
    [DllImport("user32.dll")] static extern bool PostMessage(IntPtr hWnd, uint msg, IntPtr wParam, IntPtr lParam);
    delegate bool EnumWindowsProc(IntPtr hWnd, IntPtr lParam);
    delegate bool EnumDesktopsProc(string name, IntPtr lParam);
    [DllImport("user32.dll")] static extern IntPtr GetProcessWindowStation();
    [DllImport("user32.dll", CharSet = CharSet.Unicode)] static extern bool EnumDesktops(IntPtr winsta, EnumDesktopsProc cb, IntPtr lParam);
    [DllImport("user32.dll", CharSet = CharSet.Unicode)] static extern IntPtr OpenDesktop(string name, uint flags, bool inherit, uint access);
    [DllImport("user32.dll")] static extern bool CloseDesktop(IntPtr desk);
    [DllImport("user32.dll")] static extern bool EnumDesktopWindows(IntPtr desk, EnumWindowsProc cb, IntPtr lParam);
    [DllImport("user32.dll", CharSet = CharSet.Unicode)] static extern IntPtr FindWindowEx(IntPtr parent, IntPtr after, string cls, string title);

    // Every window of one process this service can reach: on each desktop of its own window station (2026-12-24's
    // first hand-over found none with EnumWindows alone, and ended the copy), and message-only windows.
    static int CloseWindowsOf(uint id)
    {
        int closed = 0;
        var seen = new HashSet<IntPtr>();
        EnumWindowsProc each = delegate (IntPtr w, IntPtr l)
        {
            uint pid;
            GetWindowThreadProcessId(w, out pid);
            if (pid == id && seen.Add(w) && PostMessage(w, 0x0010, IntPtr.Zero, IntPtr.Zero)) closed++;
            return true;
        };
        EnumWindows(each, IntPtr.Zero);
        try
        {
            EnumDesktops(GetProcessWindowStation(), delegate (string name, IntPtr l)
            {
                IntPtr d = OpenDesktop(name, 0, false, 0x0041);     // (DESKTOP_READOBJECTS | DESKTOP_ENUMERATE)
                if (d != IntPtr.Zero) { EnumDesktopWindows(d, each, IntPtr.Zero); CloseDesktop(d); }
                return true;
            }, IntPtr.Zero);
        }
        catch (Exception) { }
        IntPtr msgOnly = new IntPtr(-3), after = IntPtr.Zero;
        while ((after = FindWindowEx(msgOnly, after, null, null)) != IntPtr.Zero) each(after, IntPtr.Zero);
        return closed;
    }

    // The session 0 copy is closed as Plex's own Exit would be (WM_CLOSE to its windows, as taskkill without /f does),
    // and only ended if it hasn't gone in CloseWaitMs; then any helpers it left behind (scanner, transcoder) go too.
    static void CloseSessionZeroPlex()
    {
        var copies = KeepPlex.In(0);
        if (copies.Count == 0) return;
        foreach (var p in copies)
        {
            try
            {
                uint id = (uint)p.Id;
                int closed = CloseWindowsOf(id);
                if (closed > 0 && p.WaitForExit(KeepPlex.CloseWaitMs))
                    Paths.Log("Keep Plex Running: signed in, so closed the Plex started here (process " + id + ") for the tray's own");
                else
                {
                    p.Kill();
                    p.WaitForExit(10000);
                    Paths.Log("Keep Plex Running: signed in, and the Plex started here (process " + id + ") didn't close" +
                              (closed > 0 ? " in time" : " (no window to ask)") + ", so ended it for the tray's own");
                }
            }
            catch (Exception e) { Paths.Log("Keep Plex Running: couldn't close the Plex started here: " + e.Message); }
            finally { p.Dispose(); }
        }
        Thread.Sleep(3000);
        foreach (var h in Process.GetProcesses())
        {
            using (h)
            {
                try
                {
                    string n = h.ProcessName;
                    // (Plex Update Service is Plex's own Windows service, not this copy's: never touched)
                    if (h.SessionId == 0 && n.StartsWith("Plex ", StringComparison.OrdinalIgnoreCase) &&
                        !n.Equals("Plex Update Service", StringComparison.OrdinalIgnoreCase) && !n.Equals(KeepPlex.ProcessName, StringComparison.OrdinalIgnoreCase))
                    {
                        h.Kill();
                        Paths.Log("Keep Plex Running: ended " + n + " (process " + h.Id + "), left by the Plex started here");
                    }
                }
                catch (Exception) { }   // (not this account's, or already gone)
            }
        }
    }

    // (how long the server is given to stop cleanly: less at Windows shutdown, which gives a service only a few seconds)
    volatile int stopWaitMs = StopWaitMs;

    /// <summary>Asks the server to save and stop, and waits for the supervising thread to see that through. waitMs:
    /// at most this long for the server (0: the usual StopWaitMs), then it's ended.</summary>
    public void Stop(int waitMs)
    {
        stopWaitMs = waitMs > 0 ? waitMs : StopWaitMs;
        stopAsked.Set();
        stopServer.Set();
        if (loop != null) loop.Join(waitMs > 0 ? waitMs + 500 : StopWaitMs + 10000);
    }

    public void Stop() { Stop(0); }

    // (only ever on the supervising thread, so a stop that lands just as a server is launched still reaches it)
    void EndServer()
    {
        stopServer.Set();
        try
        {
            if (server != null && !server.HasExited && !server.WaitForExit(stopWaitMs))
            {
                Paths.Log("The server didn't stop in time: ending it");
                server.Kill();
                server.WaitForExit(5000);
            }
        }
        catch (InvalidOperationException) { }
        catch (Win32Exception) { }
    }

    void Loop()
    {
        int quick = 0;
        while (!stopAsked.WaitOne(0))
        {
            // (at boot the drive holding the data may not be ready yet, DrivePool's especially)
            string data = Paths.Data;
            if (data.Length > 0 && !Directory.Exists(data))
            {
                Paths.Log("Waiting for the data folder: " + data);
                if (stopAsked.WaitOne(10000)) return;
                continue;
            }
            DateTime began = DateTime.Now;
            if (!Launch())
            {
                if (stopAsked.WaitOne(30000)) return;
                continue;
            }
            while (!server.WaitForExit(2000))
            {
                if (stopAsked.WaitOne(0)) { EndServer(); return; }
                WatchUpdate();
            }
            if (stopAsked.WaitOne(0)) return;
            // (a Restart is quick to come back; one that keeps stopping at once, port in use say, waits longer each time)
            quick = (DateTime.Now - began).TotalSeconds < 30 ? quick + 1 : 0;
            int wait = quick <= 1 ? 2 : Math.Min(60, 5 << Math.Min(quick - 2, 4));
            Paths.Log("The server stopped (code " + SafeExit() + "): starting it again in " + wait + " s");
            if (stopAsked.WaitOne(wait * 1000)) return;
        }
    }

    string SafeExit() { try { return server.ExitCode.ToString(); } catch (Exception) { return "?"; } }

    bool Launch()
    {
        string py = Path.Combine(Paths.Dir, @"python\pythonw.exe");
        if (!File.Exists(py)) { Paths.Log("No bundled Python at " + py); return false; }
        var psi = new ProcessStartInfo(py, "\"" + Path.Combine(Paths.Dir, "app.py") + "\" --log");
        psi.WorkingDirectory = Paths.Dir;
        psi.UseShellExecute = false;
        psi.CreateNoWindow = true;
        psi.EnvironmentVariables["STORMAMP_SERVICE"] = "1";
        psi.EnvironmentVariables["STORMAMP_STOP_EVENT"] = stopName;
        // (a service isn't always given these, and the server finds Plex's data with it)
        if (string.IsNullOrEmpty(psi.EnvironmentVariables["LOCALAPPDATA"]))
            psi.EnvironmentVariables["LOCALAPPDATA"] = Environment.GetFolderPath(Environment.SpecialFolder.LocalApplicationData);
        try
        {
            stopServer.Reset();
            var p = Process.Start(psi);
            Job.Add(job, p.Handle);
            server = p;
            Paths.Log("Server started (process " + p.Id + ") as " + WindowsIdentity.GetCurrent().Name);
            return true;
        }
        catch (Exception e) { Paths.Log("Couldn't start the server: " + e.Message); return false; }
    }

    // The server asked for an update or roll back: a copy of the tray app in %TEMP% carries it out (it stops this
    // service, runs the installer, starts the service again and checks it answers).
    void WatchUpdate()
    {
        if (Paths.Data.Length == 0 || !File.Exists(Path.Combine(Paths.Dir, "unins000.exe"))) return;
        string apply = Path.Combine(Paths.Data, @"updates\apply.json");
        if (!File.Exists(apply) || (DateTime.Now - updaterAt).TotalMinutes < 10) return;
        updaterAt = DateTime.Now;
        try
        {
            string copy = Path.Combine(Path.GetTempPath(), "StormAmpUpdater-" + DateTime.Now.Ticks + ".exe");
            File.Copy(Paths.Tray, copy, true);
            var psi = new ProcessStartInfo(copy, "--apply \"" + Paths.Dir + "\" \"" + Paths.Data.TrimEnd('\\') + "\"");
            psi.UseShellExecute = false;
            psi.CreateNoWindow = true;
            Process.Start(psi);
            Paths.Log("Update asked for: the updater has it");
        }
        catch (Exception e)
        {
            Paths.Log("Couldn't start the update: " + e.Message);
            try { File.Delete(apply); } catch (Exception) { }
        }
    }
}

class Host : ServiceBase
{
    Supervisor sup;

    public Host()
    {
        ServiceName = ServiceInfo.Name;
        CanStop = true;
        CanShutdown = true;
        AutoLog = true;
    }

    protected override void OnStart(string[] args)
    {
        var me = WindowsIdentity.GetCurrent().User;
        if (me.IsWellKnown(WellKnownSidType.LocalSystemSid) || me.IsWellKnown(WellKnownSidType.LocalServiceSid) ||
            me.IsWellKnown(WellKnownSidType.NetworkServiceSid))
        {
            Paths.Log("Refused to start under a built-in account: set the service's Log On to your own Windows account");
            // (a clean stop, not a failure: Windows' crash recovery would otherwise try again every minute, for ever)
            ExitCode = 0;
            // (only once Windows has it as running: a stop sent while it's still starting is lost, and leaves it
            // showing Running with no server)
            ThreadPool.QueueUserWorkItem(delegate
            {
                for (int i = 0; i < 100 && ServiceInfo.State() != "Running"; i++) Thread.Sleep(100);
                Stop();
            });
            return;
        }
        sup = new Supervisor();
        sup.Start();
    }

    protected override void OnStop() { Finish("stop", false); }
    protected override void OnShutdown() { Finish("Windows shutting down", true); }

    // Windows gives a service about 5 s at shutdown (WaitToKillServiceTimeout), and no more can be asked for there:
    // RequestAdditionalTime throws outside a stop, which skipped the clean stop at every shutdown until 11 Dec 2026
    const int ShutdownWaitMs = 4000;

    void Finish(string why, bool shutdown)
    {
        Paths.Log("Stopping (" + why + ")");
        if (!shutdown)
        {
            try { RequestAdditionalTime(30000); }
            catch (InvalidOperationException) { }
        }
        if (sup != null) sup.Stop(shutdown ? ShutdownWaitMs : 0);
        Paths.Log("Stopped");
    }
}

static class Admin
{
    public static bool Elevated
    {
        get { return new WindowsPrincipal(WindowsIdentity.GetCurrent()).IsInRole(WindowsBuiltInRole.Administrator); }
    }

    /// <summary>Runs this program with admin (Windows asks). Exit code, or -1 if the person said no.</summary>
    public static int Run(string args)
    {
        try
        {
            var psi = new ProcessStartInfo(Paths.Exe, args) { UseShellExecute = true, Verb = "runas", WindowStyle = ProcessWindowStyle.Hidden };
            using (var p = Process.Start(psi)) { p.WaitForExit(); return p.ExitCode; }
        }
        catch (Win32Exception) { return -1; }
    }

    public static int Tool(string exe, string args, out string output)
    {
        var psi = new ProcessStartInfo(exe, args) { UseShellExecute = false, CreateNoWindow = true, RedirectStandardOutput = true, RedirectStandardError = true };
        using (var p = Process.Start(psi))
        {
            var err = p.StandardError.ReadToEndAsync();
            output = p.StandardOutput.ReadToEnd();
            p.WaitForExit();
            output += err.Result;
            return p.ExitCode;
        }
    }

    static int Sc(string args)
    {
        string o;
        int rc = Tool("sc.exe", args, out o);
        if (rc != 0) Paths.Log("sc " + args + ": " + rc + " " + o.Trim());
        return rc;
    }

    /// <summary>The service, made but not yet running: manual, under a placeholder account the host refuses to start
    /// with, until the person picks the real one in Windows' Services window.</summary>
    public static int Install(string sid)
    {
        if (ServiceInfo.Exists && !ServiceInfo.IsFor(Paths.Dir)) { Paths.Log("A service of this name belongs to another folder"); return 3; }
        if (!ServiceInfo.Exists)
        {
            int rc = Sc("create " + ServiceInfo.Name + " binPath= \"\\\"" + Paths.Exe + "\\\"\" start= demand obj= \"NT AUTHORITY\\LocalService\" DisplayName= \"" + ServiceInfo.Display + "\"");
            if (rc != 0) return rc;
        }
        Sc("description " + ServiceInfo.Name + " \"Runs the StormAmp music server, whether or not anyone is signed in.\"");
        Sc("failure " + ServiceInfo.Name + " reset= 86400 actions= restart/5000/restart/15000/restart/60000");
        Sc("failureflag " + ServiceInfo.Name + " 1");
        // (so the person who set it up can start and stop it without admin: updates and deploys need that)
        string sd;
        if (Tool("sc.exe", "sdshow " + ServiceInfo.Name, out sd) != 0) return 4;
        sd = sd.Trim();
        string ace = "(A;;RPWPLCRC;;;" + sid + ")";
        if (sd.IndexOf(ace, StringComparison.OrdinalIgnoreCase) < 0)
        {
            int s = sd.IndexOf("S:", StringComparison.Ordinal);
            sd = s >= 0 ? sd.Substring(0, s) + ace + sd.Substring(s) : sd + ace;
            if (Sc("sdset " + ServiceInfo.Name + " \"" + sd + "\"") != 0) return 5;
        }
        return 0;
    }

    public static int Finish()
    {
        if (!ServiceInfo.IsFor(Paths.Dir) || ServiceInfo.IsBuiltIn(ServiceInfo.Account)) return 2;
        return Sc("config " + ServiceInfo.Name + " start= auto");
    }

    public static int Uninstall()
    {
        if (!ServiceInfo.Exists) return 0;
        if (!ServiceInfo.IsFor(Paths.Dir)) { Paths.Log("That service belongs to another folder: left alone"); return 3; }
        ServiceInfo.Stop(45);
        int rc = Sc("delete " + ServiceInfo.Name);
        for (int i = 0; i < 40 && ServiceInfo.Exists; i++) Thread.Sleep(250);
        return ServiceInfo.Exists ? (rc == 0 ? 6 : rc) : 0;
    }

    /// <summary>The program moved from one folder to this one (Setup, 30 Dec 2026): the same service, with its account
    /// and password as they are, runs from here. Only ever a service that ran from the folder named.</summary>
    public static int Repoint(string from, string sid)
    {
        if (!ServiceInfo.IsFor(from) || !File.Exists(Path.Combine(Paths.Dir, "app.py"))) return 3;
        if (!ServiceInfo.Stop(60)) return 7;
        if (Locked(from)) { int l = Lock(sid); if (l != 0) return l; }
        int rc = Sc("config " + ServiceInfo.Name + " binPath= \"\\\"" + Paths.Exe + "\\\"\"");
        if (rc != 0) return rc;
        CopyFirewall(from);
        return ServiceInfo.IsFor(Paths.Dir) ? 0 : 6;
    }

    // Locked by Lock below: nothing on the folder is inherited.
    static bool Locked(string folder)
    {
        try { return new DirectoryInfo(folder).GetAccessControl().AreAccessRulesProtected; }
        catch (Exception) { return false; }
    }

    // Windows' firewall lets a program in by its path, and never asks for a service: the old folder's rules, for this one.
    static void CopyFirewall(string from)
    {
        foreach (string exe in new[] { @"python\pythonw.exe", @"python\python.exe" })
        {
            string was = Path.Combine(from.TrimEnd('\\'), exe).Replace("'", "''"), now = Path.Combine(Paths.Dir, exe).Replace("'", "''");
            string ps = "$ErrorActionPreference='Stop'; Get-NetFirewallApplicationFilter -PolicyStore PersistentStore | Where-Object { [Environment]::ExpandEnvironmentVariables($_.Program) -eq '" + was + "' } | " +
                        "Get-NetFirewallRule | ForEach-Object { $n = [guid]::NewGuid().ToString(); $_ | Copy-NetFirewallRule -NewName $n; Set-NetFirewallRule -Name $n -Program '" + now + "' }";
            string o;
            int rc = Tool(Path.Combine(Environment.SystemDirectory, @"WindowsPowerShell\v1.0\powershell.exe"),
                          "-NoProfile -NonInteractive -EncodedCommand " + Convert.ToBase64String(System.Text.Encoding.Unicode.GetBytes(ps)), out o);
            if (rc != 0) Paths.Log("Couldn't copy the firewall's rules for " + exe + ": " + o.Trim());
        }
    }

    static IEnumerable<string> Folders()
    {
        yield return Paths.Dir;
        if (Paths.Data.Length > 0 && Directory.Exists(Paths.Data)) yield return Paths.Data.TrimEnd('\\');
    }

    /// <summary>Only this program's two folders: SYSTEM, Administrators and the one person keep full access, nobody
    /// else can read or change them. Undone exactly by Unlock, since the folders' usual access is inherited.</summary>
    public static int Lock(string sid)
    {
        foreach (var f in Folders())
        {
            string o;
            int rc = Tool("icacls.exe", "\"" + f + "\" /grant:r *S-1-5-18:(OI)(CI)F *S-1-5-32-544:(OI)(CI)F *" + sid + ":(OI)(CI)F /inheritance:r /Q", out o);
            if (rc != 0) { Paths.Log("Couldn't lock " + f + ": " + o.Trim()); return rc; }
        }
        return 0;
    }

    public static int Unlock(string sid)
    {
        foreach (var f in Folders())
        {
            string o;
            int rc = Tool("icacls.exe", "\"" + f + "\" /inheritance:e /remove:g *S-1-5-18 *S-1-5-32-544 *" + sid + " /Q", out o);
            if (rc != 0) { Paths.Log("Couldn't unlock " + f + ": " + o.Trim()); return rc; }
        }
        return 0;
    }
}

static class Setup
{
    const string Saved = @"Software\StormAmp", RunKey = @"Software\Microsoft\Windows\CurrentVersion\Run";
#if TESTTRAY
    const string RunValue = "StormAmpTest", SavedKey = @"Software\StormAmpTest";
#else
    const string RunValue = "StormAmp", SavedKey = Saved;
#endif

    static string Ask(string q) { Console.Write(q + " "); return (Console.ReadLine() ?? "").Trim(); }
    static bool Yes(string q) { return Ask(q + " (y/n)").ToLowerInvariant().StartsWith("y"); }
    static string Sid { get { return WindowsIdentity.GetCurrent().User.Value; } }

    static bool SameAccount(string account)
    {
        try { return new NTAccount(account.StartsWith(".\\") ? Environment.MachineName + account.Substring(1) : account).Translate(typeof(SecurityIdentifier)).Value == Sid; }
        catch (Exception) { return false; }
    }

    public static int Status()
    {
        Console.WriteLine("Service: " + (ServiceInfo.Exists ? ServiceInfo.State() : "not set up"));
        if (ServiceInfo.Exists)
        {
            Console.WriteLine("Account: " + ServiceInfo.Account);
            Console.WriteLine("Start:   " + (ServiceInfo.StartType == 2 ? "with Windows" : ServiceInfo.StartType == 4 ? "disabled" : "manual"));
            Console.WriteLine("Folder:  " + (ServiceInfo.IsFor(Paths.Dir) ? "this one" : "another copy's"));
        }
        Console.WriteLine("Server answers at " + Paths.Url + ": " + (Paths.Answers() ? "yes" : "no"));
        Console.WriteLine("Keep Plex Running: " + (KeepPlex.On ? "on" : "off") + " (Plex is " + (KeepPlex.Running ? "running" : "not running") + ")");
        foreach (var w in Warnings()) Console.WriteLine("Note: " + w);
        return 0;
    }

    static IEnumerable<string> Warnings()
    {
        // Plex is usually an app that starts at sign-in, so signing out stops it, whatever StormAmp does.
        bool plexAtSignIn = false, plexService = false;
        using (var k = Registry.CurrentUser.OpenSubKey(RunKey)) plexAtSignIn = k != null && k.GetValue("Plex Media Server") != null;
        try { plexService = ServiceController.GetServices().Any(s => s.ServiceName.IndexOf("PlexService", StringComparison.OrdinalIgnoreCase) >= 0 || s.DisplayName.Equals("Plex Media Server", StringComparison.OrdinalIgnoreCase)); }
        catch (Exception) { }
        if (plexAtSignIn && !plexService)
            yield return "Plex Media Server on this PC starts when you sign in, and stops when you sign out. StormAmp will keep running then, but it can't play your Plex library until Plex is back.";
    }

    static void StartTray()
    {
        try { Process.Start(new ProcessStartInfo(Paths.Tray) { UseShellExecute = true, WorkingDirectory = Paths.Dir }); }
        catch (Exception e) { Console.WriteLine("Couldn't start StormAmp: " + e.Message); }
    }

    static bool QuitTray()
    {
        if (!File.Exists(Paths.Tray)) return true;
        using (var p = Process.Start(new ProcessStartInfo(Paths.Tray, "--quit") { UseShellExecute = false, CreateNoWindow = true }))
        {
            p.WaitForExit(45000);
            return p.HasExited && p.ExitCode == 0;
        }
    }

    static bool WaitAnswers(int seconds)
    {
        for (int i = 0; i < seconds / 2; i++) { if (Paths.Answers()) return true; Thread.Sleep(2000); }
        return false;
    }

    // (an earlier build took the sign-in entry away under the service: the tray icon is wanted either way)
    static void RestoreRun()
    {
        using (var k = Registry.CurrentUser.CreateSubKey(SavedKey))
        {
            string was = k.GetValue("RunBeforeService") as string;
            if (!string.IsNullOrEmpty(was))
                using (var run = Registry.CurrentUser.CreateSubKey(RunKey)) run.SetValue(RunValue, was);
            k.DeleteValue("RunBeforeService", false);
        }
    }

    static string Swap(string value, string from)
    {
        string old = Path.Combine(from, "StormAmp.exe");
        return value != null && value.Trim().Trim('"').Equals(old, StringComparison.OrdinalIgnoreCase) ? "\"" + Paths.Tray + "\"" : null;
    }

    /// <summary>The program was in `from` until Setup put it here. 0: nothing names the old folder any more.</summary>
    public static int MovedFrom(string from)
    {
        from = Path.GetFullPath(from).TrimEnd('\\');
        if (from.Equals(Paths.Dir, StringComparison.OrdinalIgnoreCase)) return 0;
        using (var k = Registry.CurrentUser.OpenSubKey(SavedKey, true))
        {
            string v = k == null ? null : Swap(k.GetValue("RunBeforeService") as string, from);
            if (v != null) k.SetValue("RunBeforeService", v);
        }
        using (var k = Registry.CurrentUser.OpenSubKey(RunKey, true))
        {
            string v = k == null ? null : Swap(k.GetValue(RunValue) as string, from);
            if (v != null) k.SetValue(RunValue, v);
        }
        if (!ServiceInfo.Exists || !ServiceInfo.IsFor(from)) return 0;
        int rc = Admin.Run("--repoint --from \"" + from + "\" --for " + Sid);
        Paths.Log(rc == 0 ? "The service runs from " + Paths.Dir + " now, not " + from : "The service still runs from " + from + " (" + rc + ")");
        return rc;
    }

    static string WasIn()
    {
        try { return (File.ReadAllLines(Path.Combine(Paths.Dir, "moved-from.txt")).FirstOrDefault() ?? "").Trim(); }
        catch (Exception) { return ""; }
    }

    public static int Run(string want)
    {
        Console.WriteLine("StormAmp Service Mode\n");
        string was = WasIn();
        if (was.Length > 0 && ServiceInfo.Exists && ServiceInfo.IsFor(was))
        {
            Console.WriteLine("StormAmp moved here from " + was + ", but its Windows service still runs from there.");
            if (Yes("Bring the service here? Windows asks for admin."))
            {
                QuitTray();
                bool ok = MovedFrom(was) == 0 && ServiceInfo.Start(45) && WaitAnswers(90);
                StartTray();
                Console.WriteLine(ok ? "Done: the service runs from this folder." : "That didn't work: service.log says why.");
                Ask("Press Enter to close.");
                return ok ? 0 : 1;
            }
        }
        if (ServiceInfo.Exists && !ServiceInfo.IsFor(Paths.Dir))
        {
            Console.WriteLine("The StormAmp service on this PC belongs to another copy of StormAmp, so this one leaves it alone.");
            Ask("Press Enter to close.");
            return 3;
        }
        bool active = ServiceInfo.Active(Paths.Dir);
        int rc;
        if (want == "on" && active) { Console.WriteLine("StormAmp already runs as a Windows service."); rc = 0; }
        else if (want == "off" && !ServiceInfo.Exists) { Console.WriteLine("StormAmp already runs from the tray app."); rc = 0; }
        else if (want == "on") rc = TurnOn(true);
        else if (want == "off") rc = TurnOff(true);
        else rc = active ? TurnOff(false) : TurnOn(false);
        Ask("Press Enter to close.");
        return rc;
    }

    static int TurnOff(bool chosen)
    {
        Console.WriteLine("StormAmp runs as a Windows service now (" + ServiceInfo.State() + ", as " + ServiceInfo.Account + ").");
        if (!chosen && !Yes("Go back to the tray app, which runs only while you're signed in?")) return 0;
        if (Admin.Run("--uninstall") != 0) { Console.WriteLine("The service wasn't removed, so nothing changed."); return 1; }
        QuitTray();         // (the icon that was the service's: the one started below runs the server)
        if (Yes("Also put the program and data folders' access back as it was (only if you locked them)?"))
            Admin.Run("--unlock-folders --for " + Sid);
        RestoreRun();
        StartTray();
        Console.WriteLine(WaitAnswers(60) ? "Done: the tray app runs StormAmp again. Your data wasn't touched." : "The service is gone, but StormAmp isn't answering yet. Check its tray icon.");
        return 0;
    }

    static int TurnOn(bool chosen)
    {
        Console.WriteLine("As a service, StormAmp starts with the PC and keeps running when nobody is signed in.");
        Console.WriteLine("It has to run as your Windows account, because your saved sign-ins are encrypted for it.");
        Console.WriteLine("Windows will ask for admin, then you type your password into Windows' own Services window.");
        Console.WriteLine("StormAmp never sees it.\n");
        foreach (var w in Warnings()) Console.WriteLine("Note: " + w + "\n");
        if (!chosen && !Yes("Set it up?")) return 0;
        Console.WriteLine("\nOther people with accounts on this PC can change StormAmp's program folder unless it's locked, and");
        Console.WriteLine("a service would then run their changes as you, even while you're signed out.");
        bool lockIt = Yes("Lock the program and data folders to your account and administrators? (recommended)");

        int rc = Admin.Run("--install --for " + Sid);
        if (rc != 0) { Console.WriteLine(rc == -1 ? "Admin wasn't given, so nothing changed." : "The service couldn't be made (" + rc + "): see service.log. Nothing else changed."); return 1; }
        if (lockIt && Admin.Run("--lock-folders --for " + Sid) != 0) Console.WriteLine("The folders couldn't be locked: see service.log. Carrying on.");

        Console.WriteLine("\nIn the Services window that opens now:");
        Console.WriteLine("  1. Double-click \"" + ServiceInfo.Display + "\" and open the Log On tab.");
        Console.WriteLine("  2. Choose This account, enter " + Environment.UserDomainName + "\\" + Environment.UserName + " and your Windows password, and click OK.");
        Console.WriteLine("  3. Don't start it there. Come back here.\n");
        try { Process.Start(new ProcessStartInfo("services.msc") { UseShellExecute = true, Verb = "runas" }); }
        catch (Win32Exception) { Console.WriteLine("Open Services yourself (Start, type services.msc, Run as administrator)."); }

        while (ServiceInfo.IsBuiltIn(ServiceInfo.Account))
        {
            if (Ask("Press Enter when that's done, or type cancel:").ToLowerInvariant() == "cancel") return Undo(lockIt);
            if (ServiceInfo.IsBuiltIn(ServiceInfo.Account)) Console.WriteLine("Windows still has it on a built-in account: the Log On tab hasn't been saved yet.");
        }
        if (!SameAccount(ServiceInfo.Account) &&
            !Yes("It's set to " + ServiceInfo.Account + ", not you. That account can't read your saved sign-ins, so everyone would have to sign in again. Use it anyway?"))
            return Undo(lockIt);

        Console.WriteLine("\nSwitching over: stopping the tray app.");
        if (!QuitTray()) { Console.WriteLine("The tray app wouldn't close, so nothing was switched."); return Undo(lockIt); }
        if (Admin.Run("--finish") != 0 || !ServiceInfo.Start(45) || !WaitAnswers(90))
        {
            Console.WriteLine("The service didn't come up, so StormAmp is going back to the tray app. service.log says why.");
            Undo(lockIt);
            StartTray();
            return 1;
        }
        StartTray();        // (now the service's icon: it shows how it's doing, and closing it leaves the server running)
        Console.WriteLine("Done: StormAmp is running as a service, with its icon in the tray. Sign out or restart whenever you like to try it.");
        return 0;
    }

    static int Undo(bool locked)
    {
        Admin.Run("--uninstall");
        if (locked) Admin.Run("--unlock-folders --for " + Sid);
        Console.WriteLine("The service was removed. Nothing else changed.");
        return 1;
    }
}

static class Program
{
    static string Arg(string[] a, string name)
    {
        int i = Array.IndexOf(a, name);
        return i >= 0 && i + 1 < a.Length ? a[i + 1] : "";
    }

    static int Main(string[] args)
    {
        if (args.Length == 0) { ServiceBase.Run(new Host()); return 0; }
        string sid = Arg(args, "--for");
        try { if (sid.Length > 0) new SecurityIdentifier(sid); }
        catch (ArgumentException) { return 2; }
        switch (args[0])
        {
            case "--setup": return Setup.Run(args.Length > 1 ? args[1].ToLowerInvariant() : "");
            case "--status": return Setup.Status();
            case "--keep-plex":
                if (args.Length < 2 || (args[1] != "on" && args[1] != "off")) return 2;
                KeepPlex.On = args[1] == "on";
                Console.WriteLine("Keep Plex Running: " + args[1]);
                return 0;
            case "--install": return sid.Length > 0 ? Admin.Install(sid) : 2;
            case "--finish": return Admin.Finish();
            case "--moved-from": return args.Length > 1 ? Setup.MovedFrom(args[1]) : 2;
            case "--repoint": return sid.Length > 0 && Arg(args, "--from").Length > 0 ? Admin.Repoint(Arg(args, "--from"), sid) : 2;
            case "--uninstall": return Admin.Uninstall();
            case "--lock-folders": return sid.Length > 0 ? Admin.Lock(sid) : 2;
            case "--unlock-folders": return sid.Length > 0 ? Admin.Unlock(sid) : 2;
            case "--console":
                if (args.Length < 2) return 2;
                var sup = new Supervisor();
                using (var quit = new EventWaitHandle(false, EventResetMode.ManualReset, args[1]))
                {
                    sup.Start();
                    quit.WaitOne();
                    sup.Stop();
                }
                return 0;
        }
        Console.WriteLine("StormAmpService.exe --setup   turn service mode on or off\nStormAmpService.exe --status  what's set up now");
        return 2;
    }
}

// A job object that ends the server if this program ends for any reason, so a crashed host can't leave a server
// holding the port for the next one to fight with.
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
            SetInformationJobObject(job, 9, p, (uint)len);
        }
        finally { Marshal.FreeHGlobal(p); }
        return job;
    }

    public static void Add(IntPtr job, IntPtr process) { AssignProcessToJobObject(job, process); }
}
