using System.Diagnostics;
using System.Net.WebSockets;
using System.Text;
using System.Text.Json;
using System.Text.Json.Nodes;

namespace StormAmp.YtmClient;

/// <summary>A browser this can use for the sign-in window.</summary>
/// <param name="Name">What to call it to the person.</param>
/// <param name="Profile">The folder its profile goes in (never the person's everyday one).</param>
/// <param name="Windows">Where its program is on Windows, in the order to look.</param>
/// <param name="Linux">What its program is called on Linux (looked for on PATH).</param>
public sealed record BrowserKind(string Key, string Name, string Profile, string[] Windows, string[] Linux);

/// <summary>
/// Signing in to YouTube Music in a real browser on this computer, and keeping the cookies it
/// ends up with.
///
/// Why a real browser, and why in two steps. Google refuses a sign-in inside an app's own web
/// view ("This browser or app may not be secure"), and it also refuses one in a browser that's
/// being remote-controlled. So the window the person signs in at is a plain browser, started with
/// a profile of this app's own and nothing else turned on. Only once they've closed it is the
/// same browser started again on that same profile - hidden, loading no page, with its debugging
/// port open - purely to read the cookies the sign-in left behind. That's the same two-step the
/// StormAmp server does for the owner (ytmusic.BrowserSignIn).
///
/// Reading the cookies goes through the browser's own DevTools protocol over a WebSocket, which
/// works the same on every operating system. Reading the browser's cookie database directly would
/// not: it's encrypted differently on Windows, macOS and Linux, and differently again per browser.
/// </summary>
public sealed class BrowserSignIn
{
    public static readonly string SignInUrl =
        "https://accounts.google.com/ServiceLogin?service=youtube&continue="
        + Uri.EscapeDataString(Endpoints.Origin + "/");

    /// <summary>The browsers that can be the sign-in window, in the order they're tried. All
    /// Chromium ones: the cookies are read over Chromium's DevTools protocol. Firefox speaks
    /// WebDriver BiDi instead, which this doesn't do yet - if Firefox is the only browser here,
    /// <see cref="Pick"/> finds nothing and says so, rather than opening a window that then
    /// can't be read.</summary>
    public static readonly BrowserKind[] Kinds =
    [
        new("edge", "Microsoft Edge", "ytm-edge",
            [@"%ProgramFiles(x86)%\Microsoft\Edge\Application\msedge.exe", @"%ProgramFiles%\Microsoft\Edge\Application\msedge.exe"],
            ["microsoft-edge", "microsoft-edge-stable"]),
        new("chrome", "Google Chrome", "ytm-chrome",
            [@"%ProgramFiles%\Google\Chrome\Application\chrome.exe", @"%ProgramFiles(x86)%\Google\Chrome\Application\chrome.exe",
             @"%LOCALAPPDATA%\Google\Chrome\Application\chrome.exe"],
            ["google-chrome", "google-chrome-stable"]),
        new("brave", "Brave", "ytm-brave",
            [@"%ProgramFiles%\BraveSoftware\Brave-Browser\Application\brave.exe",
             @"%ProgramFiles(x86)%\BraveSoftware\Brave-Browser\Application\brave.exe",
             @"%LOCALAPPDATA%\BraveSoftware\Brave-Browser\Application\brave.exe"],
            ["brave-browser", "brave"]),
        new("chromium", "Chromium", "ytm-chromium",
            [@"%LOCALAPPDATA%\Chromium\Application\chrome.exe"],
            ["chromium", "chromium-browser"]),
    ];

    readonly string _folder;
    public BrowserKind Kind { get; }
    public string Program { get; }
    /// <summary>Where this browser's StormAmp profile is.</summary>
    public string Profile { get; }

    BrowserSignIn(string folder, BrowserKind kind, string program)
    {
        _folder = folder;
        Kind = kind;
        Program = program;
        Profile = Path.Combine(folder, kind.Profile);
    }

    /// <summary>A sign-in window using the first usable browser on this computer, or null if
    /// there isn't one. <paramref name="folder"/> is where the profiles go.</summary>
    public static BrowserSignIn? Pick(string folder, string? key = null)
    {
        foreach (var kind in Kinds.Where(k => key is null || k.Key == key))
            if (Where(kind) is { } program) return new BrowserSignIn(folder, kind, program);
        return null;
    }

    /// <summary>What to tell the person when <see cref="Pick"/> found nothing.</summary>
    public const string NoBrowser =
        "Signing in to YouTube Music needs Microsoft Edge, Google Chrome, Brave or Chromium on this computer, "
        + "and none of them is installed. (Firefox can't be used for it yet.)";

    static string? Where(BrowserKind kind)
    {
        if (OperatingSystem.IsWindows())
            return kind.Windows.Select(Environment.ExpandEnvironmentVariables).FirstOrDefault(File.Exists);
        var path = Environment.GetEnvironmentVariable("PATH") ?? "";
        return (from name in kind.Linux
                from dir in path.Split(Path.PathSeparator)
                where dir.Length > 0
                let full = Path.Combine(dir, name)
                where File.Exists(full)
                select full).FirstOrDefault();
    }

    // ---------------------------------------------------------------- the window
    /// <summary>Is the browser running on this profile? (it holds a lock there while it is)</summary>
    public bool Open
    {
        get
        {
            if (!OperatingSystem.IsWindows())
            {
                // (Chromium leaves a symbolic link there while it runs; it points at nothing in
                // particular, so what's asked is whether the link itself is there)
                var lock_ = new FileInfo(Path.Combine(Profile, "SingletonLock"));
                return lock_.Exists || lock_.LinkTarget is not null;
            }
            var lockfile = Path.Combine(Profile, "lockfile");
            if (!File.Exists(lockfile)) return false;
            try
            {
                using var f = File.Open(lockfile, FileMode.Open, FileAccess.Write, FileShare.None);
                return false;
            }
            catch (IOException) { return true; }
            catch (UnauthorizedAccessException) { return true; }
        }
    }

    /// <summary>Open the sign-in window: a plain browser on this app's own profile, at Google's
    /// sign-in page. The person signs in there and closes it.</summary>
    public Process Start()
    {
        Directory.CreateDirectory(Profile);
        var p = new ProcessStartInfo(Program)
        {
            UseShellExecute = false,
            CreateNoWindow = false,
        };
        foreach (var arg in new[]
                 {
                     $"--user-data-dir={Profile}", "--no-first-run", "--no-default-browser-check",
                     "--disable-background-mode", "--window-size=520,760", $"--app={SignInUrl}",
                 })
            p.ArgumentList.Add(arg);
        return Process.Start(p) ?? throw new YtmException($"{Kind.Name} wouldn't start");
    }

    /// <summary>
    /// Wait for the window to be closed, then read the sign-in it left: the YouTube cookie
    /// header. Throws if it was closed without signing in to YouTube Music, or if the wait runs
    /// out (half an hour, so a window left open doesn't sit there for ever).
    /// </summary>
    public async Task<string> WaitAndReadAsync(TimeSpan? patience = null, CancellationToken ct = default)
    {
        var until = DateTimeOffset.UtcNow + (patience ?? TimeSpan.FromMinutes(30));
        // (it takes a moment to take its lock: don't read an empty profile the instant it starts)
        await Task.Delay(TimeSpan.FromSeconds(2), ct);
        while (Open)
        {
            if (DateTimeOffset.UtcNow > until)
                throw new YtmException("The sign-in window was open for half an hour, so it was given up on. "
                                       + "Try again, and close the window once you have signed in.");
            await Task.Delay(TimeSpan.FromSeconds(1), ct);
        }
        var cookies = await ReadCookiesAsync(ct);
        var mine = cookies.Where(c => Domain(c) is "youtube.com" or "music.youtube.com").ToList();
        var header = Cookies.OnlyNeeded(Cookies.Write(
            mine.Select(c => new KeyValuePair<string, string>(c.Name, c.Value))));
        if (Cookies.Missing(header).Length > 0)
            throw new YtmException("The sign-in window was closed without signing in to YouTube Music. "
                                   + "Open it again and sign in with the Google account your uploads should go to.");
        return header;
    }

    static string Domain(CookieRow c) => c.Domain.TrimStart('.');

    public sealed record CookieRow(string Name, string Value, string Domain);

    // ---------------------------------------------------------------- reading the cookies
    /// <summary>
    /// Every cookie the profile holds, read from the browser started hidden on it with its
    /// debugging port open. No page is loaded: it starts, is asked, and is closed.
    /// </summary>
    public async Task<List<CookieRow>> ReadCookiesAsync(CancellationToken ct = default)
    {
        var portFile = Path.Combine(Profile, "DevToolsActivePort");
        try { File.Delete(portFile); } catch (IOException) { /* (not there) */ }
        var p = new ProcessStartInfo(Program) { UseShellExecute = false, CreateNoWindow = true };
        foreach (var arg in new[]
                 {
                     $"--user-data-dir={Profile}", "--headless=new", "--remote-debugging-port=0",
                     "--no-first-run", "--disable-background-mode", "about:blank",
                 })
            p.ArgumentList.Add(arg);
        using var proc = Process.Start(p) ?? throw new YtmException($"{Kind.Name} wouldn't start to read the sign-in");
        try
        {
            var ws = await ConnectAsync(portFile, ct);
            await using (ws.ConfigureAwait(false))
            {
                // Storage.getCookies works on the browser itself, which is all that's running
                // here; Network.getAllCookies is the same list, for a browser that only has that.
                var answer = await ws.CallAsync("Storage.getCookies", ct)
                             ?? await ws.CallAsync("Network.getAllCookies", ct)
                             ?? throw new YtmException($"{Kind.Name} wouldn't say what cookies the sign-in left");
                var rows = new List<CookieRow>();
                foreach (var c in answer["cookies"] as JsonArray ?? [])
                    if (c?["name"]?.GetValue<string>() is { } name)
                        rows.Add(new CookieRow(name, c["value"]?.GetValue<string>() ?? "",
                                               c["domain"]?.GetValue<string>() ?? ""));
                try { await ws.CallAsync("Browser.close", ct); } catch (Exception) { /* (it's going anyway) */ }
                return rows;
            }
        }
        finally
        {
            try
            {
                if (!proc.WaitForExit(15_000)) proc.Kill(true);
            }
            catch (Exception e) when (e is InvalidOperationException or SystemException) { /* (already gone) */ }
            // (the profile is let go of a moment after the browser goes; waited for even when
            // the person has given up, so the next sign-in doesn't find the profile still held)
            await Task.Delay(TimeSpan.FromSeconds(1), CancellationToken.None);
        }
    }

    /// <summary>Wait for the hidden browser to write down the port it took, then connect to it.</summary>
    async Task<Cdp> ConnectAsync(string portFile, CancellationToken ct)
    {
        for (var tries = 0; tries < 100; tries++)
        {
            await Task.Delay(TimeSpan.FromMilliseconds(200), ct);
            string[] lines;
            try { lines = await File.ReadAllLinesAsync(portFile, ct); }
            catch (Exception e) when (e is IOException or UnauthorizedAccessException) { continue; }
            if (lines.Length < 2 || !int.TryParse(lines[0].Trim(), out var port)) continue;
            try { return await Cdp.OpenAsync($"ws://127.0.0.1:{port}{lines[1].Trim()}", ct); }
            catch (WebSocketException) { /* (not quite up yet) */ }
        }
        throw new YtmException($"Couldn't read the sign-in: {Kind.Name} didn't start with its debugging port open");
    }
}

/// <summary>Just enough of a browser's DevTools protocol to ask it one question: a WebSocket, a
/// numbered request, and the answer with that number.</summary>
sealed class Cdp : IAsyncDisposable
{
    readonly ClientWebSocket _ws;
    int _id;

    Cdp(ClientWebSocket ws) => _ws = ws;

    public static async Task<Cdp> OpenAsync(string url, CancellationToken ct)
    {
        var ws = new ClientWebSocket();
        using var cts = CancellationTokenSource.CreateLinkedTokenSource(ct);
        cts.CancelAfter(TimeSpan.FromSeconds(15));
        await ws.ConnectAsync(new Uri(url), cts.Token);
        return new Cdp(ws);
    }

    /// <summary>Ask, and wait for the answer to this question (anything else the browser says
    /// meanwhile is passed over). null if the browser said it doesn't know that question.</summary>
    public async Task<JsonObject?> CallAsync(string method, CancellationToken ct)
    {
        var id = ++_id;
        var ask = new JsonObject { ["id"] = id, ["method"] = method, ["params"] = new JsonObject() };
        using var cts = CancellationTokenSource.CreateLinkedTokenSource(ct);
        cts.CancelAfter(TimeSpan.FromSeconds(30));
        await _ws.SendAsync(Encoding.UTF8.GetBytes(ask.ToJsonString()), WebSocketMessageType.Text, true, cts.Token);
        while (true)
        {
            var text = await ReadAsync(cts.Token);
            JsonObject? said;
            try { said = JsonNode.Parse(text) as JsonObject; }
            catch (JsonException) { continue; }
            if (said?["id"]?.GetValue<int>() != id) continue;        // (an event, or another answer)
            if (said["error"] is not null) return null;              // (this browser hasn't that question)
            return said["result"] as JsonObject ?? new JsonObject();
        }
    }

    async Task<string> ReadAsync(CancellationToken ct)
    {
        var buf = new byte[1 << 16];
        var sb = new StringBuilder();
        while (true)
        {
            var got = await _ws.ReceiveAsync(buf, ct);
            if (got.MessageType == WebSocketMessageType.Close)
                throw new YtmException("The browser closed before it said what cookies the sign-in left");
            sb.Append(Encoding.UTF8.GetString(buf, 0, got.Count));
            if (got.EndOfMessage) return sb.ToString();
        }
    }

    public async ValueTask DisposeAsync()
    {
        try
        {
            if (_ws.State == WebSocketState.Open)
                await _ws.CloseAsync(WebSocketCloseStatus.NormalClosure, "done", CancellationToken.None);
        }
        catch (Exception e) when (e is WebSocketException or OperationCanceledException or ObjectDisposedException) { }
        _ws.Dispose();
    }
}
