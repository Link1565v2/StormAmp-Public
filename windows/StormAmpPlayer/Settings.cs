using System.Text.Json;

namespace StormAmpPlayer;

/// <summary>A server used before: its web address, and its home one ("" for none).</summary>
public sealed class SavedServer { public string Web { get; set; } = ""; public string Home { get; set; } = ""; }

/// <summary>The app's own settings (not StormAmp's: those are the person's, on the server), kept in
/// %LOCALAPPDATA%\StormAmp Player\settings.json, written whole to a new file and then put in place.</summary>
public sealed class Settings
{
    /// <summary>The StormAmp server's address, e.g. https://music.example.com (no slash at the end).</summary>
    public string Server { get; set; } = "";
    /// <summary>The same server at home, e.g. http://192.168.1.10:8765: the music comes from there while it answers
    /// (Home.cs). Empty: none.</summary>
    public string HomeServer { get; set; } = "";
    /// <summary>The servers used before (and this one), the last used first, for the drop-down in Settings › This App ›
    /// StormAmp Server. Only addresses: a sign-in stays with its own address in the web view.</summary>
    public List<SavedServer> Servers { get; set; } = new();
    public const int MaxServers = 8;
    /// <summary>This server from now on, the one before it remembered.</summary>
    public void Use(string web, string home)
    {
        Remember(Server, HomeServer); Remember(web, home);
        (Server, HomeServer) = (web, home);
    }
    void Remember(string web, string home)
    {
        if (string.IsNullOrWhiteSpace(web)) return;
        Forget(web);
        Servers.Insert(0, new SavedServer { Web = web, Home = home ?? "" });
        if (Servers.Count > MaxServers) Servers.RemoveRange(MaxServers, Servers.Count - MaxServers);
    }
    public void Forget(string web) => (Servers ??= new()).RemoveAll(s => s == null || string.Equals(s.Web, web, StringComparison.OrdinalIgnoreCase));
    /// <summary>What the home address is checked with before it's sent the sign-in (Home.cs IsOurs): the sign-in's
    /// name and its secret, as the web address (HomeSecretFor) gave them.</summary>
    public string HomeSid { get; set; } = "";
    public string HomeSecret { get; set; } = "";
    public string HomeSecretFor { get; set; } = "";
    /// <summary>Where downloaded songs go: chosen in Settings › App › Download Folder. Empty: the default.</summary>
    public string DownloadFolder { get; set; } = "";
    /// <summary>The window's ✕ hides it to the tray (the music carries on); Quit is in the tray icon's menu.</summary>
    public bool CloseToTray { get; set; } = true;
    /// <summary>Told once, the first time it's hidden to the tray.</summary>
    public bool ToldTray { get; set; }
    /// <summary>Music on this PC: the folders chosen for it (never the whole PC).</summary>
    public List<string> MusicFolders { get; set; } = new();
    /// <summary>Settings › Search Music on This PC.</summary>
    public bool LocalSearch { get; set; } = true;
    /// <summary>Show On Discord: "Listening to…" on the Discord app running on this PC (Discord.cs). Off until asked for.</summary>
    public bool Discord { get; set; }
    /// <summary>The Discord Application ID it posts as: the person's own, from the Discord Developer Portal.
    /// That application's name is what Discord shows after "Listening to". Empty: nothing is posted.</summary>
    public string DiscordAppId { get; set; } = "";
    /// <summary>Rip CD: the folder rips to a folder go in (Rip To Folder). Empty: Music\StormAmp Rips, until another's chosen.</summary>
    public string RipFolder { get; set; } = "";
    /// <summary>Thunderstorm's From My PC pictures: the folder linked in Your Pictures (StormPics.cs). Empty: none.</summary>
    public string StormFolder { get; set; } = "";
    /// <summary>Rip CD: each drive's read offset (by its maker and model), as last ripped with or set from AccurateRip.</summary>
    public Dictionary<string, int> RipOffsets { get; set; } = new();
    /// <summary>The window where it was: x, y, width, height.</summary>
    public int[]? Bounds { get; set; }
    public bool Maximized { get; set; }

    public static string DataDir
    {
        get
        {
            // (STORMAMP_PLAYER_DATA: another folder, for a test copy that leaves the real one alone)
            var d = Environment.GetEnvironmentVariable("STORMAMP_PLAYER_DATA") is { Length: > 0 } t ? t
                : Path.Combine(Environment.GetFolderPath(Environment.SpecialFolder.LocalApplicationData), "StormAmp Player");
            Directory.CreateDirectory(d);
            return d;
        }
    }
    static string FilePath => Path.Combine(DataDir, "settings.json");

    /// <summary>Music\StormAmp Downloads, unless another's been chosen.</summary>
    public static string DefaultDownloads =>
        Path.Combine(Environment.GetFolderPath(Environment.SpecialFolder.MyMusic), "StormAmp Downloads");
    public string Downloads => string.IsNullOrWhiteSpace(DownloadFolder) ? DefaultDownloads : DownloadFolder;
    public static string DefaultRips => Path.Combine(Environment.GetFolderPath(Environment.SpecialFolder.MyMusic), "StormAmp Rips");
    public string Rips => string.IsNullOrWhiteSpace(RipFolder) ? DefaultRips : RipFolder;

    static readonly JsonSerializerOptions Opts = new() { WriteIndented = true };

    public static Settings Load()
    {
        foreach (var f in new[] { FilePath, FilePath + ".bak" })
        {
            try { if (File.Exists(f)) return JsonSerializer.Deserialize<Settings>(File.ReadAllText(f)) ?? new Settings(); }
            catch { /* (the copy before, then the defaults) */ }
        }
        return new Settings();
    }

    readonly object _lock = new();
    public void Save()
    {
        lock (_lock)
        {
            var tmp = FilePath + ".tmp";
            File.WriteAllText(tmp, JsonSerializer.Serialize(this, Opts));
            if (File.Exists(FilePath)) File.Copy(FilePath, FilePath + ".bak", true);
            File.Move(tmp, FilePath, true);
        }
    }
}
