using System.Net;
using System.Text;
using System.Text.Json;
using System.Text.Json.Nodes;
using System.Text.RegularExpressions;
using System.Xml.Linq;

namespace StormAmp.TvSign;

/// <summary>
/// The StormAmp server's side: the launcher's files (GET /api/tvapp/launcher, kept in &lt;data&gt;/tvsign/ so a TV can
/// be updated with the copy here when the server can't be asked), automatic updates, and the relay - an update or
/// check asked for with an API key ("tvapps") is handed to this app while it's open (GET /api/tvapp/relay/next, held
/// open by the server until there's something), and the app says how things stand and how each job went (POST
/// /api/tvapp/relay/state). Only while signed in to the server with the "tvapp" grant: a 401 or 403 is waited out
/// quietly (403: ten minutes), never shown as an error. What's said carries no secrets (Info()).
/// </summary>
public sealed partial class SamsungTv
{
    readonly Func<string> _base;
    readonly Func<string?> _cookie;
    volatile bool _relayConnected;
    volatile string _relayNote = "";
    volatile bool _stateDirty;
    volatile bool _relayAllowed;
    readonly SemaphoreSlim _stateKickSem = new(0, 1);
    readonly SemaphoreSlim _relayWakeSem = new(0, 1);
    StateKick _stateKick => new(_stateKickSem);
    readonly object _doneLock = new();
    readonly List<JsonObject> _doneToSay = [];

    /// <summary>A kick that's never more than one deep (Release on a full one is dropped, not thrown).</summary>
    readonly struct StateKick(SemaphoreSlim s)
    {
        public void Release() { try { if (s.CurrentCount == 0) s.Release(); } catch (SemaphoreFullException) { } }
    }

    public TimeSpan RelayRefusedWait { get; set; } = TimeSpan.FromMinutes(10);
    public TimeSpan RelaySignedOutWait { get; set; } = TimeSpan.FromSeconds(60);
    public TimeSpan StateEvery { get; set; } = TimeSpan.FromSeconds(60);

    static readonly HttpClient Http = new(new SocketsHttpHandler { UseCookies = false, AllowAutoRedirect = false, ConnectTimeout = TimeSpan.FromSeconds(10) })
        { Timeout = Timeout.InfiniteTimeSpan };

    /// <summary>The page looked, or the sign-in changed: ask the server again now rather than after a wait.</summary>
    public void RelayWake() { try { if (_relayWakeSem.CurrentCount == 0) _relayWakeSem.Release(); } catch (SemaphoreFullException) { } }

    async Task<(HttpStatusCode status, JsonNode? body)> AskAsync(HttpMethod how, string path, JsonObject? body, TimeSpan most, CancellationToken ct)
    {
        var b = (_base() ?? "").TrimEnd('/');
        if (b.Length == 0) throw new HttpRequestException("No StormAmp server yet");
        using var req = new HttpRequestMessage(how, b + path);
        if (_cookie() is { Length: > 0 } c) req.Headers.TryAddWithoutValidation("Cookie", c);
        req.Headers.TryAddWithoutValidation("User-Agent", "StormAmp-TvSign/1.0");
        req.Headers.TryAddWithoutValidation("X-PPE", "1");     // (StormAmp's own apps: a write without it is refused)
        if (body is not null) req.Content = new StringContent(body.ToJsonString(), Encoding.UTF8, "application/json");
        using var cts = CancellationTokenSource.CreateLinkedTokenSource(ct);
        cts.CancelAfter(most);
        using var r = await Http.SendAsync(req, cts.Token);
        var bytes = await r.Content.ReadAsByteArrayAsync(cts.Token);
        if (bytes.Length > 30 * 1024 * 1024) throw new HttpRequestException("StormAmp's answer was too big");
        JsonNode? j = null;
        try { j = bytes.Length > 0 ? JsonNode.Parse(bytes) : null; } catch (JsonException) { }
        return (r.StatusCode, j);
    }

    // ---------------------------------------------------------------- the launcher's files, from the server
    static readonly Regex VersionRe = new(@"^\d{1,4}(\.\d{1,4}){0,3}$");
    bool _playing;

    /// <summary>The launcher's version as last had from the server ("" if never).</summary>
    public string AppVersion()
    {
        try
        {
            var j = JsonNode.Parse(File.ReadAllText(Path.Combine(LauncherDir, "launcher.json"))) as JsonObject;
            if (S(j?["version"]) is { Length: > 0 } v) return v;
        }
        catch (Exception e) when (e is IOException or JsonException or UnauthorizedAccessException) { }
        try { return XDocument.Load(Path.Combine(LauncherDir, "config.xml")).Root?.Attribute("version")?.Value ?? ""; }
        catch (Exception e) when (e is IOException or System.Xml.XmlException or UnauthorizedAccessException) { return ""; }
    }

    public bool LauncherOk() => AppFiles.Concat(Icons.Values).All(f => File.Exists(Path.Combine(LauncherDir, f)));

    /// <summary>The launcher's files from the server, kept here: true if had now. <paramref name="quiet"/>: a server
    /// that can't be asked is no error (the copy kept here does).</summary>
    public bool RefreshLauncher(bool quiet = false) => RefreshLauncherAsync(quiet, CancellationToken.None).GetAwaiter().GetResult();

    async Task<bool> RefreshLauncherAsync(bool quiet, CancellationToken ct)
    {
        (HttpStatusCode status, JsonNode? body) a;
        try { a = await AskAsync(HttpMethod.Get, "/api/tvapp/launcher", null, TimeSpan.FromSeconds(60), ct); }
        catch (Exception e) when (e is HttpRequestException or TaskCanceledException or OperationCanceledException)
        {
            if (quiet) return false;
            throw new TvSignException("Couldn't reach your StormAmp server for the TV app's files", 502);
        }
        if (a.status != HttpStatusCode.OK || a.body is not JsonObject o)
        {
            if (quiet) return false;
            throw new TvSignException(a.status is HttpStatusCode.Forbidden or HttpStatusCode.Unauthorized
                ? "Your StormAmp account can't install the TV app from here: the server's owner can allow it (People)"
                : $"Your StormAmp server answered {(int)a.status} for the TV app's files", 502);
        }
        var version = S(o["version"]);
        if (!VersionRe.IsMatch(version)) return quiet ? false : throw new TvSignException("The TV app's files from StormAmp weren't right", 502);
        _playing = o["playing"] is JsonValue pv && pv.TryGetValue<bool>(out var pl) && pl;
        var files = o["files"] as JsonObject;
        var allowed = AppFiles.Concat(Icons.Values).ToHashSet();
        var got = new Dictionary<string, byte[]>();
        foreach (var (name, val) in files ?? [])
        {
            if (!allowed.Contains(name)) continue;            // (only the launcher's own names: never a path of the server's choosing)
            try
            {
                var bytes = Convert.FromBase64String(S(val));
                if (bytes.Length > 8 * 1024 * 1024) continue;
                got[name] = bytes;
            }
            catch (FormatException) { }
        }
        if (!allowed.All(got.ContainsKey))
            return quiet ? false : throw new TvSignException("The TV app's files from StormAmp weren't all there", 502);
        Directory.CreateDirectory(LauncherDir);
        bool changed = false;
        foreach (var (name, bytes) in got)
        {
            var path = Path.Combine(LauncherDir, name);
            if (File.Exists(path) && File.ReadAllBytes(path).AsSpan().SequenceEqual(bytes)) continue;
            File.WriteAllBytes(path + ".tmp", bytes);
            File.Move(path + ".tmp", path, true);
            changed = true;
        }
        var was = AppVersion();
        File.WriteAllText(Path.Combine(LauncherDir, "launcher.json"), new JsonObject { ["version"] = version, ["at"] = Now() }.ToJsonString());
        if (changed || was != version) Tell();
        return true;
    }

    // ---------------------------------------------------------------- automatic updates
    async Task AutoLoop(CancellationToken ct)
    {
        try
        {
            await Task.Delay(AutoFirst, ct);
            while (!ct.IsCancellationRequested)
            {
                try { await AutoOnce(ct); }
                catch (Exception e) when (e is not OperationCanceledException) { Trace("tvsign auto: " + e.Message); }
                await Task.Delay(AutoEvery, ct);
            }
        }
        catch (OperationCanceledException) { }
    }

    /// <summary>One look: the TVs behind the server's TV app, updated if they answer and nothing's playing on a TV.
    /// True if an update was started (its Task in <paramref name="started"/>).</summary>
    public async Task<bool> AutoOnce(CancellationToken ct = default)
    {
        var conf = Load();
        if (!conf.Auto || conf.Profiles.Count == 0 || Busy || Tools() is null) return false;
        // (the version, and whether a TV is playing, as the server says now: a server that can't be asked, no update)
        if (!await RefreshLauncherAsync(true, ct) || !LauncherOk()) return false;
        var version = AppVersion();
        var behind = conf.Tvs.Where(t => CompareVersions(t.Installed, version) < 0).ToList();
        if (behind.Count == 0 || _playing) return false;
        // (only those answering now: one switched off waits for the next look)
        var up = behind.Where(t => TvInfoFor(t.Host, 2) is not null).Select(t => t.Id).ToList();
        if (up.Count == 0) return false;
        try { _ = Job(() => UpdateNow(up, "auto"), "auto", "auto"); }
        catch (TvSignException) { return false; }
        return true;
    }

    // ---------------------------------------------------------------- the relay
    async Task WaitOrWake(TimeSpan most, CancellationToken ct)
    {
        try { await _relayWakeSem.WaitAsync(most, ct); }
        catch (OperationCanceledException) when (!ct.IsCancellationRequested) { }
    }

    async Task RelayLoop(CancellationToken ct)
    {
        var fails = 0;
        Task jobs = Task.CompletedTask;
        while (!ct.IsCancellationRequested)
        {
            try
            {
                if ((_base() ?? "").Length == 0) { await WaitOrWake(TimeSpan.FromSeconds(15), ct); continue; }
                var (status, body) = await AskAsync(HttpMethod.Get, "/api/tvapp/relay/next", null, TimeSpan.FromSeconds(40), ct);
                if (status == HttpStatusCode.OK)
                {
                    fails = 0;
                    var was = _relayConnected;
                    (_relayConnected, _relayAllowed, _relayNote) = (true, true, "");
                    if (!was) { Tell(); Trace("tvsign: relay connected"); }
                    if (body?["job"] is JsonObject job)
                    {
                        // (the jobs one after another, while asking goes on: asking is what keeps the app "open" there)
                        var j = (JsonObject)job.DeepClone();
                        jobs = jobs.ContinueWith(_ => RunRelayJob(j, ct), ct, TaskContinuationOptions.None, TaskScheduler.Default).Unwrap();
                    }
                    continue;
                }
                var wasOn = _relayConnected;
                (_relayConnected, _relayAllowed) = (false, false);
                if (status == HttpStatusCode.Forbidden)
                {
                    _relayNote = "Your StormAmp account doesn't have the Samsung TV app permission";
                    if (wasOn) Tell();
                    await WaitOrWake(RelayRefusedWait, ct);
                    continue;
                }
                _relayNote = "";
                if (wasOn) Tell();
                await WaitOrWake(status == HttpStatusCode.Unauthorized ? RelaySignedOutWait
                    : status == HttpStatusCode.NotFound ? RelayRefusedWait          // (a server without the relay)
                    : TimeSpan.FromSeconds(Math.Min(60, 5 << Math.Min(fails++, 4))), ct);
            }
            catch (OperationCanceledException) when (ct.IsCancellationRequested) { break; }
            catch (Exception e) when (e is HttpRequestException or TaskCanceledException or OperationCanceledException or IOException)
            {
                var wasOn = _relayConnected;
                (_relayConnected, _relayAllowed, _relayNote) = (false, false, "");
                if (wasOn) Tell();
                try { await WaitOrWake(TimeSpan.FromSeconds(Math.Min(60, 5 << Math.Min(fails++, 4))), ct); }
                catch (OperationCanceledException) { break; }
            }
        }
    }

    async Task RunRelayJob(JsonObject job, CancellationToken ct)
    {
        long id = L(job["id"]);
        var action = S(job["action"]);
        var done = new JsonObject { ["id"] = id, ["ok"] = false, ["error"] = "", ["results"] = new JsonArray() };
        try
        {
            // (one going already, the page's say: this one waits for it, up to ten minutes)
            var until = DateTime.UtcNow.AddMinutes(10);
            while (Busy && DateTime.UtcNow < until) await Task.Delay(1000, ct);
            Task t;
            if (action == "update")
            {
                List<string>? ids = job["tvs"] is JsonArray a ? [.. a.Select(S).Where(x => x.Length > 0)] : null;
                t = Update(ids, "key");
            }
            else if (action == "check") t = Check(S(job["tv"]) is { Length: > 0 } tv ? tv : null, "key");
            else throw new TvSignException("This app doesn't do that");
            await t.WaitAsync(TimeSpan.FromMinutes(60), ct);
            var st = Info();
            var phase = S(st["phase"]);
            var results = st["results"] as JsonArray ?? [];
            bool ok = action == "update" ? phase == "done" : phase == "checked";
            done["ok"] = ok;
            done["results"] = results.DeepClone();
            done["error"] = ok ? "" : S(st["error"]) is { Length: > 0 } err ? err : S(st["detail"]);
        }
        catch (TvSignException e) { done["error"] = e.Message; }
        catch (TimeoutException) { done["error"] = "It took too long"; }
        catch (OperationCanceledException) { return; }
        catch (Exception e) { done["error"] = e.Message; }
        lock (_doneLock) _doneToSay.Add(done);
        _stateKick.Release();
    }

    async Task StateLoop(CancellationToken ct)
    {
        var last = DateTime.MinValue;
        while (!ct.IsCancellationRequested)
        {
            try
            {
                await _stateKickSem.WaitAsync(StateEvery, ct);
                if (!_relayAllowed) continue;
                bool haveDone;
                lock (_doneLock) haveDone = _doneToSay.Count > 0;
                if (!haveDone && !_stateDirty && DateTime.UtcNow - last < StateEvery) continue;
                await Task.Delay(haveDone ? 200 : 1000, ct);          // (a burst of changes said once)
                _stateDirty = false;
                JsonObject? done;
                lock (_doneLock) { done = _doneToSay.FirstOrDefault(); }
                var body = new JsonObject { ["state"] = Info() };
                if (done is not null) body["done"] = done.DeepClone();
                var (status, _) = await AskAsync(HttpMethod.Post, "/api/tvapp/relay/state", body, TimeSpan.FromSeconds(30), ct);
                if (status == HttpStatusCode.OK)
                {
                    last = DateTime.UtcNow;
                    if (done is not null) { lock (_doneLock) _doneToSay.Remove(done); _stateKick.Release(); }
                }
                else if (status is HttpStatusCode.Unauthorized or HttpStatusCode.Forbidden) _relayAllowed = false;
            }
            catch (OperationCanceledException) when (ct.IsCancellationRequested) { break; }
            catch (Exception e) when (e is HttpRequestException or OperationCanceledException or IOException)
            {
                try { await Task.Delay(5000, ct); } catch (OperationCanceledException) { break; }
                _stateKick.Release();
            }
        }
    }
}
