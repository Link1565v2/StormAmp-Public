using System.Reflection;

namespace StormAmpPlayer;

/// <summary>What went wrong when the app met something it didn't expect (audit L16): written to crash.log beside
/// its settings, where its other logs go, newest at the end, so it can be looked at or sent on. Program sets it up
/// and says so to the person. Only what went wrong and where in the code: no sign-ins, and nothing is looked up to
/// put in it. But a fault's own words are written as they are, and one about a file names that file - so the path of
/// a download or of a song on this PC can be in it. It's a file on this PC: nothing sends it anywhere.</summary>
public static class Crash
{
    /// <summary>Past this the log is started again, the one before kept as crash.log.old.</summary>
    public const long Most = 1_000_000;
    public static string LogPath => Path.Combine(Settings.DataDir, "crash.log");

    static readonly object Lock = new();

    /// <summary>Written down (never throws). Returns the log's path, to tell the person.</summary>
    public static string Log(Exception e, string where)
    {
        var path = "crash.log";
        try
        {
            path = LogPath;          // (in here: making the settings folder can fail too, 2026-11-27)
            lock (Lock)
            {
                Directory.CreateDirectory(Path.GetDirectoryName(path)!);
                var f = new FileInfo(path);
                if (f.Exists && f.Length > Most) File.Move(path, path + ".old", true);   // (both the app's own)
                File.AppendAllText(path, $"---- {DateTime.Now:yyyy-MM-dd HH:mm:ss} ({where}) StormAmp Player {Version}{Environment.NewLine}{e}{Environment.NewLine}");
            }
        }
        catch { /* (nowhere to write it: the message still says what happened) */ }
        return path;
    }

    static string Version =>
        typeof(Crash).Assembly.GetCustomAttribute<AssemblyInformationalVersionAttribute>()?.InformationalVersion.Split('+')[0] ?? "?";
}
