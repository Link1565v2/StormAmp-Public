using System.Text.Json;
using System.Text.Json.Nodes;

namespace StormAmpPlayer;

/// <summary>
/// Thunderstorm's From My PC pictures (26 Dec 2026, the user's): a folder of pictures on this PC, linked in Your
/// Pictures. The page (stormpics.js) reads the list from here and each picture at /__pc/storm/&lt;name&gt;, makes them
/// ready itself and offers them to the person's other devices over WebRTC on the home network: nothing here talks
/// to anything but the page. Each picture's strike points are kept beside it as "&lt;picture&gt;.storm.json".
/// Only the folder's own top level, and only JPEG, PNG, WebP and GIF files under MaxBytes.
/// </summary>
public class StormPics
{
    readonly MainForm _f;
    public StormPics(MainForm f) { _f = f; }
    static readonly string[] Kinds = { ".jpg", ".jpeg", ".png", ".webp", ".gif" };
    const long MaxBytes = 40L * 1024 * 1024;
    const int MaxFiles = 60;
    const string Tail = ".storm.json";

    string Folder => _f.Set.StormFolder ?? "";

    /// <summary>{folder, files: [{name, size, mtime, points?}], error?}</summary>
    public string List()
    {
        var o = new JsonObject { ["folder"] = Folder };
        var files = new JsonArray();
        o["files"] = files;
        if (string.IsNullOrEmpty(Folder)) return o.ToJsonString();
        if (!Directory.Exists(Folder)) { o["error"] = $"The linked folder isn't there: {Folder}"; return o.ToJsonString(); }
        try
        {
            foreach (var f in new DirectoryInfo(Folder).EnumerateFiles().Where(Ok).OrderBy(f => f.Name, StringComparer.CurrentCultureIgnoreCase).Take(MaxFiles))
            {
                var one = new JsonObject { ["name"] = f.Name, ["size"] = f.Length, ["mtime"] = new DateTimeOffset(f.LastWriteTimeUtc).ToUnixTimeSeconds() };
                var side = f.FullName + Tail;
                if (File.Exists(side))
                {
                    try { one["points"] = JsonNode.Parse(File.ReadAllText(side)); } catch { /* (a damaged one: as if none) */ }
                }
                files.Add(one);
            }
        }
        catch (Exception x) { o["error"] = $"The linked folder couldn't be read: {x.Message}"; }
        return o.ToJsonString();
    }

    static bool Ok(FileInfo f) =>
        Kinds.Contains(f.Extension.ToLowerInvariant()) && f.Length > 0 && f.Length <= MaxBytes &&
        (f.Attributes & (FileAttributes.Hidden | FileAttributes.System)) == 0;

    /// <summary>A picture's file, if it's one in the linked folder now (a bare name: never a path elsewhere).</summary>
    public string? FileFor(string name)
    {
        if (string.IsNullOrEmpty(Folder) || string.IsNullOrEmpty(name) || name.IndexOfAny(Path.GetInvalidFileNameChars()) >= 0 || name.Contains(".."))
            return null;
        var full = Path.GetFullPath(Path.Combine(Folder, name));
        if (!string.Equals(Path.GetDirectoryName(full)?.TrimEnd('\\'), Path.GetFullPath(Folder).TrimEnd('\\'), StringComparison.OrdinalIgnoreCase)) return null;
        var fi = new FileInfo(full);
        return fi.Exists && Ok(fi) ? full : null;
    }

    /// <summary>Strike points saved beside the picture: {name?, sites: [[x0,y0,x1,y1]...], plain}. Checked first.</summary>
    public bool SavePoints(string name, string json)
    {
        var file = FileFor(name);
        if (file == null) return false;
        try
        {
            var d = JsonNode.Parse(json)?.AsObject();
            if (d == null) return false;
            var sites = new JsonArray();
            if (d["sites"] is JsonArray a)
                foreach (var s in a.Take(24))
                    if (s is JsonArray q && q.Count == 4)
                        sites.Add(new JsonArray(q.Select(v => (JsonNode?)JsonValue.Create(Math.Round(Math.Clamp(v?.GetValue<double>() ?? 0, 0, 100), 1))).ToArray()));
            var o = new JsonObject { ["sites"] = sites, ["plain"] = d["plain"]?.GetValue<bool>() ?? sites.Count == 0 };
            var nm = d["name"]?.GetValue<string>()?.Trim();
            if (!string.IsNullOrEmpty(nm)) o["name"] = nm.Length > 60 ? nm[..60] : nm;
            var tmp = file + Tail + ".tmp";
            File.WriteAllText(tmp, o.ToJsonString(new JsonSerializerOptions { WriteIndented = true }));
            File.Move(tmp, file + Tail, true);
            return true;
        }
        catch { return false; }
    }

    public string Pick()
    {
        using var d = new FolderBrowserDialog
        {
            Description = "Choose a folder of pictures for Thunderstorm", UseDescriptionForTitle = true, ShowNewFolderButton = true,
            InitialDirectory = Directory.Exists(Folder) ? Folder : Environment.GetFolderPath(Environment.SpecialFolder.MyPictures),
        };
        if (d.ShowDialog(_f) != DialogResult.OK || string.IsNullOrEmpty(d.SelectedPath)) return """{"cancelled":true}""";
        _f.Set.StormFolder = d.SelectedPath;
        _f.Set.Save();
        return new JsonObject { ["ok"] = true, ["folder"] = d.SelectedPath }.ToJsonString();
    }

    public void Unlink() { _f.Set.StormFolder = ""; _f.Set.Save(); }
}
