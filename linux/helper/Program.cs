using System.Text;
using System.Text.Json;
using System.Text.Json.Nodes;

namespace StormAmp.Helper;

/// <summary>
/// The Linux StormAmp app's .NET half: code the Windows app already has, run unchanged, one job a process.
///   stormamp-helper ytm --data &lt;folder&gt;   YouTube Music uploads (Ytm.cs; ytmclient)
///   stormamp-helper rip --data &lt;folder&gt;   Rip CD (Rip.cs; the Windows app's CdRip with LinuxCdReader)
///   stormamp-helper tvsign --data &lt;folder&gt;   the Samsung TV app signed and installed from here (TvSign.cs; tvsign)
/// One JSON object a line both ways: each job's own lines are written out in its file. Every job also takes
/// {"set":{"base":..,"cookie":..,"web":..}}, the server's address now and the page's sign-in cookie, sent again by the
/// app whenever they change. stdin closing means the app has gone: the job stops.
/// </summary>
static class Program
{
    static readonly object _outLock = new();
    static TextWriter _out = TextWriter.Null;
    static volatile string _base = "", _web = "";
    static volatile string? _cookie;

    public static string Base => _base;
    public static string Web => _web;
    public static string? Cookie => _cookie;

    static async Task<int> Main(string[] args)
    {
        // the lines have stdout to themselves: anything else written to the console goes to stderr
        _out = new StreamWriter(Console.OpenStandardOutput(), new UTF8Encoding(false)) { AutoFlush = true, NewLine = "\n" };
        Console.SetOut(Console.Error);
        string job = args.Length > 0 ? args[0] : "";
        int at = Array.IndexOf(args, "--data");
        var data = at >= 0 && at + 1 < args.Length ? args[at + 1] : null;
        if (job is not ("ytm" or "rip" or "tvsign") || string.IsNullOrWhiteSpace(data))
        {
            Console.Error.WriteLine("usage: stormamp-helper ytm|rip|tvsign --data <folder>");
            return 2;
        }
        Directory.CreateDirectory(data);
        if (job == "ytm") await YtmJob.Run(data);
        else if (job == "tvsign") await TvSignJob.Run(data);
        else await RipJob.Run(data);
        return 0;
    }

    /// <summary>Each line the app sends, to <paramref name="handle"/> (after "set" is taken), until stdin closes.</summary>
    public static async Task Lines(Action<JsonObject> handle)
    {
        using var stdin = new StreamReader(Console.OpenStandardInput(), new UTF8Encoding(false));
        while (await stdin.ReadLineAsync() is { } line)
        {
            if (line.Length == 0) continue;
            JsonObject? m;
            try { m = JsonNode.Parse(line) as JsonObject; }
            catch (JsonException) { continue; }
            if (m is null) continue;
            try
            {
                if (m["set"] is JsonObject s)
                {
                    if (s["base"]?.GetValue<string>() is { } b) _base = b;
                    if (s["web"]?.GetValue<string>() is { } w) _web = w;
                    if (s.ContainsKey("cookie")) _cookie = s["cookie"]?.GetValue<string>();
                }
                handle(m);
            }
            catch (Exception e) { Console.Error.WriteLine("stormamp-helper: " + e.Message); }
        }
    }

    public static void Send(JsonObject o)
    {
        var text = o.ToJsonString();
        lock (_outLock) _out.WriteLine(text);
    }
}
