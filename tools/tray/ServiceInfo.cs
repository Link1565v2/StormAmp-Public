// What Windows says about StormAmp's service. Shared by StormAmp.exe (the tray app and updater) and
// StormAmpService.exe (the service itself). Reading needs no admin. A test build (/define:TESTTRAY) has a service
// name of its own, so it never meets the real one.
using System;
using System.IO;
using System.ServiceProcess;
using Microsoft.Win32;

static class ServiceInfo
{
#if TESTTRAY
    public const string Name = "StormAmpTest", Display = "StormAmp Server (test)";
#else
    public const string Name = "StormAmp", Display = "StormAmp Server";
#endif
    const string Key = @"SYSTEM\CurrentControlSet\Services\" + Name;

    static object Value(string name)
    {
        try { using (var k = Registry.LocalMachine.OpenSubKey(Key)) return k == null ? null : k.GetValue(name); }
        catch (Exception) { return null; }
    }

    public static bool Exists { get { return Value("ImagePath") != null; } }
    public static string Account { get { return Value("ObjectName") as string ?? ""; } }

    /// <summary>2 automatic, 3 manual, 4 disabled; 0 if there's no service.</summary>
    public static int StartType { get { object v = Value("Start"); return v is int ? (int)v : 0; } }

    /// <summary>Is the service this program folder's? (Another copy's service is none of this copy's business.)</summary>
    public static bool IsFor(string dir)
    {
        string p = Value("ImagePath") as string;
        if (string.IsNullOrEmpty(p)) return false;
        p = Environment.ExpandEnvironmentVariables(p).Trim();
        if (p.StartsWith("\"")) { int e = p.IndexOf('"', 1); p = e > 0 ? p.Substring(1, e - 1) : p.Trim('"'); }
        try
        {
            return string.Equals(Path.GetFullPath(Path.GetDirectoryName(p)).TrimEnd('\\'),
                                 Path.GetFullPath(dir).TrimEnd('\\'), StringComparison.OrdinalIgnoreCase);
        }
        catch (Exception) { return false; }
    }

    public static bool IsBuiltIn(string account)
    {
        string a = (account ?? "").Trim().ToLowerInvariant();
        return a == "" || a == "localsystem" || a == "system" || a.StartsWith("nt authority\\") || a.StartsWith("nt service\\");
    }

    /// <summary>Is this folder's server run by the service (set up with a real account, not disabled)? While it's
    /// half set up, or disabled, the tray app carries on running the server as usual.</summary>
    public static bool Active(string dir)
    {
#if FAKESERVICE
        return true;        // (a test of the tray's companion mode, with no real service)
#else
        return IsFor(dir) && !IsBuiltIn(Account) && StartType != 4;
#endif
    }

    public static string State()
    {
#if FAKESERVICE
        return "Running";
#endif
#pragma warning disable 162
        try { using (var s = new ServiceController(Name)) return s.Status.ToString(); }
        catch (Exception) { return "NotInstalled"; }
#pragma warning restore 162
    }

    public static bool Stop(int seconds)
    {
        try
        {
            using (var s = new ServiceController(Name))
            {
                if (s.Status == ServiceControllerStatus.Stopped) return true;
                if (s.Status != ServiceControllerStatus.StopPending) s.Stop();
                s.WaitForStatus(ServiceControllerStatus.Stopped, TimeSpan.FromSeconds(seconds));
                return true;
            }
        }
        catch (Exception) { return false; }
    }

    public static bool Start(int seconds)
    {
        try
        {
            using (var s = new ServiceController(Name))
            {
                if (s.Status == ServiceControllerStatus.Running) return true;
                if (s.Status != ServiceControllerStatus.StartPending) s.Start();
                s.WaitForStatus(ServiceControllerStatus.Running, TimeSpan.FromSeconds(seconds));
                return true;
            }
        }
        catch (Exception) { return false; }
    }
}

/// <summary>Keep Plex Running (2026-11-23, the owner's idea): an opt-in setting. With it on, the StormAmp service starts
/// Plex Media Server when it isn't running, signed in or not. Only ever the copy in Program Files, which ordinary
/// programs can't change, since a service would run it as the owner.</summary>
static class KeepPlex
{
#if TESTTRAY
    const string AppKey = @"Software\StormAmpTest";
    public static int CheckMs { get { return 400; } }
    public static int GapMs { get { return 2500; } }
    public static string Exe { get { return System.Environment.GetEnvironmentVariable("STORMAMP_TEST_PLEX") ?? ""; } }
    public static string ProcessName { get { return System.IO.Path.GetFileNameWithoutExtension(Exe); } }
#else
    const string AppKey = @"Software\StormAmp";
    public static int CheckMs { get { return 30000; } }     // (missing at two checks in a row: a Plex update's restart is left be)
    public static int GapMs { get { return 300000; } }      // (one that won't stay up isn't started over and over)
    public const string ProcessName = "Plex Media Server";
    public static string Exe
    {
        get
        {
            string pf = System.Environment.GetEnvironmentVariable("ProgramW6432");
            if (string.IsNullOrEmpty(pf)) pf = System.Environment.GetFolderPath(System.Environment.SpecialFolder.ProgramFiles);
            return System.IO.Path.Combine(pf, @"Plex\Plex Media Server\Plex Media Server.exe");
        }
    }
#endif

    public static bool On
    {
        get
        {
            using (var k = Microsoft.Win32.Registry.CurrentUser.OpenSubKey(AppKey))
                return k != null && k.GetValue("KeepPlexRunning") is int && (int)k.GetValue("KeepPlexRunning") == 1;
        }
        set
        {
            using (var k = Microsoft.Win32.Registry.CurrentUser.CreateSubKey(AppKey)) k.SetValue("KeepPlexRunning", value ? 1 : 0);
        }
    }

    static bool Any(System.Func<string, bool> fits)
    {
        foreach (var p in System.Diagnostics.Process.GetProcesses())
            using (p) if (fits(p.ProcessName)) return true;
        return false;
    }

    public static bool Running { get { return Any(n => n.Equals(ProcessName, System.StringComparison.OrdinalIgnoreCase)); } }

    /// <summary>Plex's own installer is at work: it stops and starts Plex itself.</summary>
    public static bool Updating { get { return Any(n => n.StartsWith("Plex-Media-Server", System.StringComparison.OrdinalIgnoreCase)); } }
}
