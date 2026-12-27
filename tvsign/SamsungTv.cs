using System.Diagnostics;
using System.Net;
using System.Net.NetworkInformation;
using System.Net.Sockets;
using System.Text.Json;
using System.Text.Json.Nodes;
using System.Text.RegularExpressions;
using StormAmp.YtmClient.Secrets;

namespace StormAmp.TvSign;

/// <summary>
/// The StormAmp launcher for Samsung TVs, signed with the person's own Samsung certificates and installed on their
/// own TVs, from the StormAmp Player app on their own computer (27 Dec 2026). A port of the server's samsungtv.py,
/// with its behaviour, its messages and its gotchas, written once for the Windows app and the Linux app's helper.
///
/// What stays here: the certificates (only the folder they're in is named, never copied) and their two passwords,
/// kept in the app's secret store (DPAPI for this Windows account; a file only this user can read on Linux), never
/// in the plain settings file and never sent anywhere. What the server is asked: the launcher's files (GET
/// /api/tvapp/launcher, so the TVs get the server's own version), and, while the person has the "tvapp" grant,
/// whether an API key asked for an update or a check (the relay, Server.cs). What it's told: how things stand
/// here (the TVs, the versions on them, how the last job went), never a secret.
///
/// Samsung's side, as on the server:
/// - Each TV's Developer Mode trusts one computer: Apps, then 1 2 3 4 5 (newer TVs: Apps › App Settings, then
///   1 2 3 4 5 on the on-screen 123 pad), Developer mode On, Host PC IP = this computer's address, then restart.
/// - The app must be signed with a Samsung certificate profile (author.p12 + distributor.p12, made with Tizen
///   Studio's Certificate Manager) whose distributor certificate lists the TV (its DUID).
/// - Samsung's own command line tools (tizen, sdb) sign and install: found where they are, or fetched (Get Tizen
///   CLI) into the app's data folder, checked against the size and SHA-256 written in Tizen.cs first.
/// </summary>
public sealed partial class SamsungTv
{
    public const string AppId = "StrmAmpTV1.StormAmp";
    public static readonly string[] AppFiles =
        ["config.xml", "index.html", "launcher.js", "setup.js", "launcher.css", "logo.png", "logo-ink.png", "logo-accent.png"];
    public static readonly Dictionary<string, string> Icons = new() { ["square"] = "icon.png", ["wide"] = "icon-ru7100.png" };
    public const int SdbPort = 26101;
    public const int MostTvs = 20;
    static readonly Regex HostRe = new(@"^[A-Za-z0-9.\-]{1,253}$");
    static readonly Regex NameRe = new(@"^[\w .,'()&+\-]{1,40}$");

    readonly string _data;
    readonly ISecretStore _secrets;
    readonly string _confFile;
    readonly object _lock = new();
    readonly object _confLock = new();
    bool _busy;
    Task _jobTask = Task.CompletedTask;
    JsonObject _state = new() { ["phase"] = "idle", ["detail"] = "", ["error"] = "", ["progress"] = 0, ["results"] = new JsonArray(), ["by"] = "", ["at"] = 0 };
    List<Found> _found = [];
    readonly CancellationTokenSource _closing = new();

    /// <summary>Something changed: the new state (<see cref="StateJson"/>), for the page's ppeTv.</summary>
    public event Action<string>? Changed;
    /// <summary>A line for the app's own trace (never a secret).</summary>
    public event Action<string>? Log;

    // ---- for the checks (selftest): Samsung's TV info, the tools, the home folders and the timings, swapped
    public Func<string, double, TvInfo?> TvInfoFor { get; set; } = TvInfoOnNetwork;
    public Func<ToolSet?>? ToolsOverride { get; set; }
    public List<string> ExtraHomes { get; } = [];
    /// <summary>False: only <see cref="ExtraHomes"/>, the folder chosen and the app's own copy are looked in - never
    /// the computer's home folders, drives or "Signing Keys" folders (the checks, which must not read real ones).</summary>
    public bool LookAround { get; set; } = true;
    public TimeSpan AutoFirst { get; set; } = TimeSpan.FromMinutes(2);
    public TimeSpan AutoEvery { get; set; } = TimeSpan.FromMinutes(30);

    /// <param name="dataDir">The app's own data folder: tvsign.json, the launcher's files (tvsign/), the builds
    /// (tvsign-builds/) and a fetched Tizen CLI (tizen-studio/) go in it.</param>
    /// <param name="secrets">Where the certificates' passwords are kept (SecretStore.ForThisComputer).</param>
    /// <param name="serverBase">The StormAmp server's address now (the home one while it answers).</param>
    /// <param name="cookie">The page's sign-in cookie, as the app last read it.</param>
    public SamsungTv(string dataDir, ISecretStore secrets, Func<string> serverBase, Func<string?> cookie)
    {
        _data = dataDir;
        _secrets = secrets;
        _base = serverBase;
        _cookie = cookie;
        _confFile = Path.Combine(dataDir, "tvsign.json");
        Own = Path.Combine(dataDir, "tizen-studio");
        Builds = Path.Combine(dataDir, "tvsign-builds");
        LauncherDir = Path.Combine(dataDir, "tvsign");
    }

    public string Own { get; }
    public string Builds { get; }
    public string LauncherDir { get; }
    public bool Busy { get { lock (_lock) return _busy; } }

    /// <summary>Start the background parts: automatic updates and the relay. Close stops them.</summary>
    public void Start()
    {
        _ = Task.Run(Tell);     // (the state worked out once off the window's thread, so tvState answers at once)
        _ = Task.Run(() => AutoLoop(_closing.Token));
        _ = Task.Run(() => RelayLoop(_closing.Token));
        _ = Task.Run(() => StateLoop(_closing.Token));
    }

    public void Close() => _closing.Cancel();

    void Trace(string line) { try { Log?.Invoke(line); } catch { } }

    // ---------------------------------------------------------------- settings (no secrets in them)
    internal sealed class Profile
    {
        public string Name = "", Folder = "";
        public List<string> Duids = [];
        public long Since;
    }

    internal sealed class Tv
    {
        public string Id = "", Host = "", Name = "", Model = "", Profile = "", Installed = "", Tizen = "";
        public long At;
    }

    internal sealed class Conf
    {
        public string TizenPath = "";
        public List<Profile> Profiles = [];
        public List<Tv> Tvs = [];
        public bool Auto;
        public Profile? P(string? name) => Profiles.FirstOrDefault(p => p.Name == name);
    }

    static string S(JsonNode? n) { try { return n?.GetValue<string>() ?? ""; } catch { return n?.ToString() ?? ""; } }
    static long L(JsonNode? n) { try { return n?.GetValue<long>() ?? 0; } catch { return long.TryParse(n?.ToString(), out var v) ? v : 0; } }

    internal Conf Load()
    {
        lock (_confLock)
        {
            var c = new Conf();
            JsonObject? o = null;
            try { if (File.Exists(_confFile)) o = JsonNode.Parse(File.ReadAllText(_confFile)) as JsonObject; }
            catch (Exception e) when (e is IOException or JsonException or UnauthorizedAccessException) { o = null; }
            if (o is null) return c;
            c.TizenPath = S(o["tizenPath"]);
            c.Auto = o["auto"] is JsonValue a && a.TryGetValue<bool>(out var on) && on;
            foreach (var p in o["profiles"] as JsonArray ?? [])
            {
                if (p is not JsonObject po || S(po["name"]) is not { Length: > 0 } name) continue;
                c.Profiles.Add(new Profile
                {
                    Name = name, Folder = S(po["folder"]), Since = L(po["since"]),
                    Duids = [.. (po["duids"] as JsonArray ?? []).Select(S).Where(d => d.Length > 0)],
                });
            }
            foreach (var t in o["tvs"] as JsonArray ?? [])
            {
                if (t is not JsonObject to || S(to["id"]) is not { Length: > 0 } id) continue;
                c.Tvs.Add(new Tv
                {
                    Id = id, Host = S(to["host"]), Name = S(to["name"]), Model = S(to["model"]), Profile = S(to["profile"]),
                    Installed = S(to["installed"]), Tizen = S(to["tizen"]), At = L(to["at"]),
                });
            }
            return c;
        }
    }

    internal void Save(Conf c)
    {
        var o = new JsonObject
        {
            ["tizenPath"] = c.TizenPath,
            ["auto"] = c.Auto,
            ["profiles"] = new JsonArray([.. c.Profiles.Select(p => (JsonNode)new JsonObject
            {
                ["name"] = p.Name, ["folder"] = p.Folder, ["since"] = p.Since,
                ["duids"] = new JsonArray([.. p.Duids.Select(d => (JsonNode)JsonValue.Create(d)!)]),
            })]),
            ["tvs"] = new JsonArray([.. c.Tvs.Select(t => (JsonNode)new JsonObject
            {
                ["id"] = t.Id, ["host"] = t.Host, ["name"] = t.Name, ["model"] = t.Model, ["profile"] = t.Profile,
                ["installed"] = t.Installed, ["at"] = t.At, ["tizen"] = t.Tizen,
            })]),
        };
        lock (_confLock)
        {
            Directory.CreateDirectory(_data);
            var tmp = _confFile + ".tmp";
            File.WriteAllText(tmp, o.ToJsonString(new JsonSerializerOptions { WriteIndented = true }));
            File.Move(tmp, _confFile, true);
        }
        Tell();
    }

    // ---- the passwords: in the secret store, by a name made from the profile's (never in tvsign.json)
    static string SecretName(string profile, string which) =>
        "tvsign." + Convert.ToHexString(System.Security.Cryptography.SHA256.HashData(System.Text.Encoding.UTF8.GetBytes(profile)))[..16].ToLowerInvariant()
        + "." + which;

    internal (string author, string dist) Passwords(string profile) =>
        (_secrets.Read(SecretName(profile, "author")) ?? "", _secrets.Read(SecretName(profile, "dist")) ?? "");

    // ---------------------------------------------------------------- TVs
    static string CleanHost(string? host)
    {
        host = (host ?? "").Trim();
        if (host.EndsWith(":" + SdbPort)) host = host[..^(SdbPort.ToString().Length + 1)];
        if (host.Length == 0 || !HostRe.IsMatch(host) || host.StartsWith('-') || host.StartsWith('.'))
            throw new TvSignException("Type the TV's address, such as 192.168.1.40");
        return host;
    }

    static string OneSpace(string? s) => Regex.Replace(s ?? "", @"\s+", " ").Trim();

    public void AddTv(string? host, string? name = "")
    {
        var h = CleanHost(host);
        var conf = Load();
        if (conf.Tvs.Any(t => t.Host == h)) throw new TvSignException("That TV is on the list already");
        if (conf.Tvs.Count >= MostTvs) throw new TvSignException($"That's {MostTvs} TVs: remove one first");
        var info = TvInfoFor(h, 2.5);
        var n = OneSpace(string.IsNullOrWhiteSpace(name) ? info?.Name : name);
        if (n.Length > 40) n = n[..40];
        conf = Load();         // (read again: Samsung's info can take a moment)
        if (conf.Tvs.Any(t => t.Host == h)) throw new TvSignException("That TV is on the list already");
        conf.Tvs.Add(new Tv
        {
            Id = Guid.NewGuid().ToString("N")[..10], Host = h, Name = n.Length > 0 ? n : $"Samsung TV {h}",
            Model = info?.Model ?? "", Profile = conf.Profiles.FirstOrDefault()?.Name ?? "",
        });
        Save(conf);
    }

    public void EditTv(string? id, string? name = null, string? host = null, string? profile = null)
    {
        var conf = Load();
        var t = conf.Tvs.FirstOrDefault(t => t.Id == id) ?? throw new TvSignException("That TV isn't on the list", 404);
        if (name is not null)
        {
            var n = OneSpace(name);
            if (n.Length > 40) n = n[..40];
            if (n.Length > 0) t.Name = n;
        }
        if (host is not null) t.Host = CleanHost(host);
        if (profile is not null)
        {
            if (profile.Length > 0 && conf.P(profile) is null) throw new TvSignException("Those certificates aren't saved");
            t.Profile = profile;
        }
        Save(conf);
    }

    /// <summary>What a TV last got from here, set (the checks: a TV made "behind").</summary>
    internal void SetInstalled(string id, string version)
    {
        var conf = Load();
        foreach (var t in conf.Tvs) if (t.Id == id) t.Installed = version;
        Save(conf);
    }

    public void RemoveTv(string? id)
    {
        var conf = Load();
        if (conf.Tvs.RemoveAll(t => t.Id == id) == 0) throw new TvSignException("That TV isn't on the list", 404);
        Save(conf);
    }

    public sealed record TvInfo(string Name, string Model, string Os, bool DevMode, string DevIp);
    public sealed record Found(string Host, string Name, string Model);

    static readonly HttpClient TvHttp = new(new SocketsHttpHandler { UseCookies = false, AllowAutoRedirect = false, ConnectTimeout = TimeSpan.FromSeconds(3) })
        { Timeout = Timeout.InfiniteTimeSpan };

    /// <summary>Samsung's own device info (port 8001, open on the network), or null.</summary>
    public static TvInfo? TvInfoOnNetwork(string host, double timeout)
    {
        try
        {
            using var cts = new CancellationTokenSource(TimeSpan.FromSeconds(timeout));
            using var r = TvHttp.GetAsync($"http://{host}:8001/api/v2/", HttpCompletionOption.ResponseHeadersRead, cts.Token).GetAwaiter().GetResult();
            using var s = r.Content.ReadAsStream(cts.Token);
            var buf = new byte[200_000];
            int got = 0, n;
            while (got < buf.Length && (n = s.ReadAsync(buf.AsMemory(got), cts.Token).AsTask().GetAwaiter().GetResult()) > 0) got += n;
            var d = (JsonNode.Parse(System.Text.Encoding.UTF8.GetString(buf, 0, got)) as JsonObject)?["device"] as JsonObject;
            if (d is null || d.Count == 0) return null;
            string Cut(string v, int most) => v.Length > most ? v[..most] : v;
            var name = Regex.Replace(S(d["name"]), @"^\[TV\]\s*", "").Trim();
            return new TvInfo(Cut(name, 40), Cut(S(d["modelName"]), 40), S(d["OS"]), S(d["developerMode"]) == "1", Cut(S(d["developerIP"]), 45));
        }
        catch { return null; }
    }

    static (string[] all, DateTime at) _addrCache = ([], DateTime.MinValue);

    /// <summary>This computer's home-network addresses, the one its traffic leaves by first.</summary>
    public static string[] OwnAddresses()
    {
        lock (typeof(SamsungTv))
            if (DateTime.UtcNow - _addrCache.at < TimeSpan.FromSeconds(30)) return _addrCache.all;
        string first = "";
        var ips = new HashSet<string>();
        try
        {
            using var s = new Socket(AddressFamily.InterNetwork, SocketType.Dgram, ProtocolType.Udp);
            s.Connect(IPAddress.Parse("192.0.2.1"), 9);     // (no packet goes anywhere: it only picks the address to the LAN)
            first = ((IPEndPoint)s.LocalEndPoint!).Address.ToString();
        }
        catch (SocketException) { }
        try
        {
            foreach (var ni in NetworkInterface.GetAllNetworkInterfaces())
            {
                if (ni.OperationalStatus != OperationalStatus.Up) continue;
                foreach (var a in ni.GetIPProperties().UnicastAddresses)
                    if (a.Address.AddressFamily == AddressFamily.InterNetwork) ips.Add(a.Address.ToString());
            }
        }
        catch (Exception e) when (e is NetworkInformationException or PlatformNotSupportedException) { }
        static bool Ok(string ip)
        {
            if (!IPAddress.TryParse(ip, out var a) || ip.StartsWith("127.") || ip.StartsWith("169.254.")) return false;
            var b = a.GetAddressBytes();
            return b[0] == 10 || (b[0] == 172 && b[1] >= 16 && b[1] <= 31) || (b[0] == 192 && b[1] == 168);
        }
        var rest = ips.Where(ip => Ok(ip) && ip != first).OrderBy(ip => ip, StringComparer.Ordinal);
        string[] all = [.. (first.Length > 0 && Ok(first) ? new[] { first } : []), .. rest];
        lock (typeof(SamsungTv)) _addrCache = (all, DateTime.UtcNow);
        return all;
    }

    volatile bool _stopFind;
    public Task Find() { _stopFind = false; return Job(FindNow, "find"); }
    /// <summary>Cancel on Look on the Network: what's found so far is kept.</summary>
    public void StopFind() => _stopFind = true;

    void FindNow()
    {
        Say("looking", "Looking for Samsung TVs on the network…");
        var nets = new List<string>();
        foreach (var ip in OwnAddresses())
        {
            var p = ip.Split('.');
            var net = $"{p[0]}.{p[1]}.{p[2]}.";
            if (!nets.Contains(net)) nets.Add(net);
        }
        var hosts = nets.Take(4).SelectMany(n => Enumerable.Range(1, 254).Select(i => n + i)).ToList();
        var found = new System.Collections.Concurrent.ConcurrentBag<Found>();
        int done = 0;
        Parallel.ForEach(hosts, new ParallelOptions { MaxDegreeOfParallelism = 48 }, (h, loop) =>
        {
            if (_stopFind) { loop.Stop(); return; }
            var i = TvInfoFor(h, 1.2);
            if (i is not null && (i.Os.Contains("tizen", StringComparison.OrdinalIgnoreCase) || i.Model.Length > 0))
                found.Add(new Found(h, i.Name, i.Model));
            Progress(Interlocked.Increment(ref done) * 100 / Math.Max(1, hosts.Count));
        });
        var list = found.OrderBy(f => IpKey(f.Host)).ToList();
        lock (_lock) _found = list;
        if (_stopFind)
        {
            Say("found", $"Stopped looking: {list.Count} Samsung TV{(list.Count != 1 ? "s" : "")} found so far");
            return;
        }
        Say("found", list.Count > 0 ? $"{list.Count} Samsung TV{(list.Count != 1 ? "s" : "")} found"
            : "No Samsung TVs answered. Type a TV's address instead (on the TV: Settings › General › Network › "
              + "Network Status › IP Settings).");
    }

    static long IpKey(string ip)
    {
        long k = 0;
        foreach (var part in ip.Split('.')) k = k * 256 + (int.TryParse(part, out var v) ? v : 0);
        return k;
    }

    string Connect(string host)
    {
        var target = $"{host}:{SdbPort}";
        var (_, outp) = Sdb(40, "connect", target);
        var low = outp.ToLowerInvariant();
        // ("connected to …", or "… is already connected" when sdb already has it: both are connected)
        if (!(low.Contains("connected to") || low.Contains("already connected")) || low.Contains("failed") || low.Contains("unable"))
        {
            var via = AddressFor(host);
            var mine = string.Join(", ", OwnAddresses());
            throw new TvSignException("Couldn't reach it. Check it's switched on, and that its Developer Mode Host PC IP is "
                                      + (via.Length > 0 ? via + ", the address this computer reaches it from"
                                         : "this computer's address (" + (mine.Length > 0 ? mine : "this computer") + ")"), 502);
        }
        return target;
    }

    /// <summary>This computer's own address that the TV sees it come from (the one its Developer Mode must trust): the
    /// one the system routes to it by. A computer with several on one network (a virtual switch, say) has one of them.</summary>
    public static string AddressFor(string host)
    {
        try
        {
            using var s = new System.Net.Sockets.Socket(System.Net.Sockets.AddressFamily.InterNetwork,
                System.Net.Sockets.SocketType.Dgram, System.Net.Sockets.ProtocolType.Udp);
            s.Connect(host, SdbPort);           // (nothing is sent: this only picks the route)
            return (s.LocalEndPoint as System.Net.IPEndPoint)?.Address.ToString() ?? "";
        }
        catch (Exception) { return ""; }
    }

    string Capability(string target)
    {
        var (_, outp) = Sdb(30, "-s", target, "capability");
        var m = Regex.Match(outp, @"platform_version:([\d.]+)");
        return m.Success ? m.Groups[1].Value : "";
    }

    public Task Check(string? id = null, string by = "app") => Job(() => CheckNow(id), "check", by);

    void CheckNow(string? id)
    {
        var conf = Load();
        var tvs = conf.Tvs.Where(t => id is null || t.Id == id).ToList();
        if (id is not null && tvs.Count == 0) throw new TvSignException("That TV isn't on the list", 404);
        var results = new JsonArray();
        foreach (var t in tvs)
        {
            Say("checking", $"{t.Name}: checking…");
            var r = new JsonObject { ["id"] = t.Id, ["name"] = t.Name, ["ok"] = false, ["msg"] = "" };
            var info = TvInfoFor(t.Host, 2.5);
            try
            {
                var target = Connect(t.Host);
                var ver = Capability(target);
                var (_, apps) = Sdb(40, "-s", target, "shell", "0", "applist");
                var has = apps.Contains(AppId);
                if (ver.Length > 0) t.Tizen = ver;
                if (info is { Model.Length: > 0 }) t.Model = info.Model;
                r["ok"] = true; r["tizen"] = ver; r["has"] = has;
                r["msg"] = $"Reached ✓ Tizen {(ver.Length > 0 ? ver : "?")}, " + (has ? "StormAmp is on it" : "StormAmp isn't on it yet");
            }
            catch (TvSignException e)
            {
                r["msg"] = info is not null ? e.Message : "Not answering: it may be off, or at another address now";
            }
            results.Add(r);
        }
        StoreTvFields(tvs);
        Say("checked", "", results: results);
    }

    void StoreTvFields(List<Tv> tvs)
    {
        var conf = Load();
        foreach (var t in conf.Tvs)
        {
            var b = tvs.FirstOrDefault(x => x.Id == t.Id);
            if (b is null) continue;
            (t.Tizen, t.Model, t.Installed, t.At) = (b.Tizen, b.Model, b.Installed, b.At);
        }
        Save(conf);
    }

    internal static int[] VersionTuple(string? v)
    {
        var ns = Regex.Matches(v ?? "", @"\d+").Take(4).Select(m => int.TryParse(m.Value, out var i) ? i : int.MaxValue).ToArray();
        return ns.Length > 0 ? ns : [0];
    }

    internal static int CompareVersions(string? a, string? b)
    {
        var x = VersionTuple(a);
        var y = VersionTuple(b);
        for (int i = 0; i < Math.Max(x.Length, y.Length); i++)
        {
            if (i >= x.Length) return -1;        // (as Python's tuples: (1, 0) < (1, 0, 7))
            if (i >= y.Length) return 1;
            if (x[i] != y[i]) return x[i].CompareTo(y[i]);
        }
        return 0;
    }

    // ---------------------------------------------------------------- installing
    public Task Update(IReadOnlyCollection<string>? ids = null, string by = "app")
    {
        var conf = Load();
        var tvs = conf.Tvs.Where(t => ids is null || ids.Count == 0 || ids.Contains(t.Id)).ToList();
        if (tvs.Count == 0) throw new TvSignException(conf.Tvs.Count == 0 ? "Add a TV first" : "None of those TVs are on the list", 409);
        if (conf.Profiles.Count == 0) throw new TvSignException("Save the signing certificates first (Signing, above)", 409);
        var want = tvs.Select(t => t.Id).ToList();
        return Job(() => UpdateNow(want, by), by, by);
    }

    void UpdateNow(List<string> ids, string by)
    {
        // the launcher as the server has it now (the copy kept here if it can't be asked)
        Say("connecting", "Getting the TV app from StormAmp…");
        RefreshLauncher(quiet: true);
        var version = AppVersion();
        if (!LauncherOk()) throw new TvSignException("This app hasn't got the TV app's files from StormAmp yet: check it's signed in to your StormAmp server", 409);
        var results = new JsonArray();
        var conf = Load();
        var tvs = conf.Tvs.Where(t => ids.Contains(t.Id)).ToList();
        foreach (var t in tvs)
        {
            var r = new JsonObject { ["id"] = t.Id, ["name"] = t.Name, ["ok"] = false, ["msg"] = "" };
            try
            {
                Say("connecting", $"{t.Name}: connecting…", results: results);
                var target = Connect(t.Host);
                var ver = Capability(target);
                if (ver.Length > 0) t.Tizen = ver;
                var variant = ver.Length > 0 && CompareVersions(ver, "6") < 0 ? "wide" : "square";
                var profile = t.Profile.Length > 0 ? t.Profile : conf.Profiles.FirstOrDefault()?.Name ?? "";
                var wgt = Build(profile, variant);
                Say("installing", $"{t.Name}: installing StormAmp {version}…", results: results);
                var tools = Tools() ?? throw NoTools();
                var (_, outp) = Run(tools.Tizen, ["install", "-n", "StormAmp.wgt", "-s", target, "--", Path.GetDirectoryName(wgt)!], 300);
                var low = outp.ToLowerInvariant();
                if (!low.Contains("install completed") && !low.Contains("successfully installed"))
                {
                    if (low.Contains("download failed[116]") || low.Contains("[116]"))
                        throw new TvSignException("The TV's storage is full: remove an app on it, then try again", 507);
                    if (low.Contains("certificate") || low.Contains("signature") || low.Contains("author"))
                        throw new TvSignException("The TV refused the signature: its DUID may not be in these certificates "
                                                  + "(make them again in Certificate Manager with this TV connected)", 409);
                    throw new TvSignException("Installing didn't work: " + LastLine(outp), 502);
                }
                (t.Installed, t.At) = (version, Now());
                r["ok"] = true;
                r["msg"] = $"StormAmp {version} installed ✓";
            }
            catch (TvSignException e) { r["msg"] = e.Message; }
            results.Add(r);
        }
        StoreTvFields(tvs);
        int ok = results.Count(x => x?["ok"]?.GetValue<bool>() == true);
        Say(ok == results.Count ? "done" : "partly", $"Updated {ok} of {results.Count} TV{(results.Count != 1 ? "s" : "")}",
            results: results, by: by, at: Now());
    }

    static long Now() => DateTimeOffset.UtcNow.ToUnixTimeSeconds();

    static string LastLine(string text)
    {
        var l = text.Trim().Split('\n').Select(x => x.Trim()).LastOrDefault(x => x.Length > 0) ?? "no answer";
        return l.Length > 200 ? l[..200] : l;
    }

    public void SetAuto(bool on)
    {
        var conf = Load();
        conf.Auto = on;
        Save(conf);
    }

    // ---------------------------------------------------------------- the job, and where it's at
    void Say(string phase, string detail = "", string error = "", JsonArray? results = null, string? by = null, long? at = null, int? progress = null)
    {
        lock (_lock)
        {
            _state["phase"] = phase;
            _state["detail"] = detail;
            _state["error"] = error;
            if (results is not null) _state["results"] = results.DeepClone();
            if (by is not null) _state["by"] = by;
            if (at is not null) _state["at"] = at;
            if (progress is not null) _state["progress"] = progress;
        }
        Tell();
    }

    void Progress(int p)
    {
        lock (_lock)
        {
            if ((_state["progress"]?.GetValue<int>() ?? -1) == p) return;
            _state["progress"] = p;
        }
        Tell();
    }

    Task Job(Action fn, string what, string? by = null)
    {
        lock (_lock)
        {
            if (_busy) throw new TvSignException("Still busy with the last one: wait for it to finish", 409);
            _busy = true;
            _state["phase"] = "working"; _state["detail"] = ""; _state["error"] = ""; _state["progress"] = 0; _state["job"] = what;
            if (what is not ("check" or "find")) _state["results"] = new JsonArray();
        }
        Tell();
        var t = Task.Run(() =>
        {
            try { fn(); }
            catch (TvSignException e) { Say("error", error: e.Message); }
            catch (Exception e) { Say("error", error: $"{e.GetType().Name}: {e.Message}"); Trace("tvsign: " + e); }
            finally
            {
                lock (_lock) _busy = false;
                Tell();
            }
        });
        lock (_lock) _jobTask = t;
        return t;
    }

    /// <summary>Wait for the job going now, if one is (the checks).</summary>
    public void Wait(TimeSpan most)
    {
        Task t;
        lock (_lock) t = _jobTask;
        t.Wait(most);
    }

    /// <summary>The state as the page wants it (samsungtv.py's info(), "where": "app"): never a secret.</summary>
    public JsonObject Info()
    {
        var tools = Tools(out var where);
        var conf = Load();
        var version = AppVersion();
        JsonObject st;
        List<Found> found;
        bool busy;
        lock (_lock)
        {
            st = (JsonObject)_state.DeepClone();
            found = [.. _found];
            busy = _busy;
        }
        var listed = conf.Tvs.Select(t => t.Host).ToHashSet();
        var inst = Installer();
        st["busy"] = busy;
        st["tizen"] = tools?.Root ?? "";
        st["tizenFrom"] = where ?? "";
        st["chosen"] = conf.TizenPath;
        st["canFetch"] = inst is not null;
        st["fetchMB"] = inst is null ? 0 : inst.Size / (1 << 20);
        st["licence"] = Licence;
        st["docker"] = false;
        st["where"] = "app";
        st["app"] = version;
        st["appOk"] = LauncherOk();
        st["addresses"] = new JsonArray([.. OwnAddresses().Select(a => (JsonNode)JsonValue.Create(a)!)]);
        st["auto"] = conf.Auto;
        st["profiles"] = new JsonArray([.. conf.Profiles.Select(p => (JsonNode)new JsonObject
        {
            ["name"] = p.Name, ["folder"] = p.Folder, ["duids"] = p.Duids.Count, ["since"] = p.Since,
        })]);
        st["tvs"] = new JsonArray([.. conf.Tvs.Select(t => (JsonNode)new JsonObject
        {
            ["id"] = t.Id, ["name"] = t.Name, ["host"] = t.Host, ["model"] = t.Model, ["profile"] = t.Profile,
            ["installed"] = t.Installed, ["at"] = t.At, ["tizen"] = t.Tizen,
            ["behind"] = version.Length > 0 && CompareVersions(t.Installed, version) < 0,
        })]);
        st["found"] = new JsonArray([.. found.Where(f => !listed.Contains(f.Host)).Select(f => (JsonNode)new JsonObject
        {
            ["host"] = f.Host, ["name"] = f.Name, ["model"] = f.Model,
        })]);
        st["relay"] = new JsonObject { ["connected"] = _relayConnected, ["note"] = _relayNote };
        return st;
    }

    public string StateJson()
    {
        try { return Info().ToJsonString(); }
        catch (Exception e) { return new JsonObject { ["phase"] = "error", ["error"] = e.Message, ["where"] = "app" }.ToJsonString(); }
    }

    volatile string? _last;

    /// <summary>The state as last worked out (the bridge's tvState, which must answer at once); the page looking is
    /// also a moment to ask the server again for relayed jobs.</summary>
    public string Last()
    {
        if (!_relayConnected && DateTime.UtcNow - _woken > TimeSpan.FromSeconds(10))
        {
            _woken = DateTime.UtcNow;
            RelayWake();
        }
        return _last ??= StateJson();
    }
    DateTime _woken;

    int _telling;
    void Tell()
    {
        _stateDirty = true;
        _stateKick.Release();
        // (one thread tells at a time; a change meanwhile is told again by it, so the last word is always the latest)
        _tellAgain = true;
        while (_tellAgain && Interlocked.Exchange(ref _telling, 1) == 0)
        {
            try
            {
                while (_tellAgain) { _tellAgain = false; var j = StateJson(); _last = j; Changed?.Invoke(j); }
            }
            catch (Exception e) { Trace("tvsign: telling the page: " + e.Message); }
            finally { Interlocked.Exchange(ref _telling, 0); }
        }
    }
    volatile bool _tellAgain;

    // ---------------------------------------------------------------- what the page asks for (the bridge's tvCall)
    /// <summary>One of the page's actions: the new state on success, or {"error": "..."}. A long job (update,
    /// check, find, getting Tizen's tools) answers once it has started: how it goes comes by Changed.</summary>
    public string Call(string? action, string? json)
    {
        try
        {
            JsonObject a;
            try { a = (string.IsNullOrWhiteSpace(json) ? null : JsonNode.Parse(json) as JsonObject) ?? []; }
            catch (JsonException) { a = []; }
            string? Str(string k) => a[k] is JsonValue v && v.TryGetValue<string>(out var s) ? s : null;
            switch (action)
            {
                case "update":
                    List<string>? ids = a["tvs"] is JsonArray arr ? [.. arr.Select(S).Where(x => x.Length > 0)] : null;
                    _ = Update(ids, "app");
                    break;
                case "check": _ = Check(Str("tv") is { Length: > 0 } tv ? tv : null); break;
                case "find": _ = Find(); break;
                case "findstop": StopFind(); break;
                case "tizen": _ = Fetch(); break;
                case "tizenremove": RemoveFetched(); break;
                case "tizenpath": SetPath(Str("path")); break;
                case "certs":
                    return new JsonObject { ["found"] = new JsonArray([.. DetectCerts().Select(c => (JsonNode)c.ToJson())]) }.ToJsonString();
                case "profile": SaveProfile(Str("name"), Str("folder"), Str("author"), Str("distributor")); break;
                case "forgetprofile": ForgetProfile(Str("name")); break;
                case "addtv": AddTv(Str("host"), Str("name")); break;
                case "edittv": EditTv(Str("tv"), Str("name"), Str("host"), Str("profile")); break;
                case "removetv": RemoveTv(Str("tv")); break;
                case "auto": SetAuto(a["auto"] is JsonValue o1 && o1.TryGetValue<bool>(out var b1) ? b1 : a["on"] is JsonValue o2 && o2.TryGetValue<bool>(out var b2) && b2); break;
                default: throw new TvSignException("That isn't something this app does");
            }
            return StateJson();
        }
        catch (TvSignException e) { return Error(e.Message); }
        catch (Exception e) when (e is IOException or UnauthorizedAccessException or InvalidOperationException)
        {
            return Error(e.Message);
        }
    }

    static string Error(string msg) => new JsonObject { ["error"] = msg }.ToJsonString();
}

public sealed class TvSignException(string message, int status = 400) : Exception(message)
{
    public int Status { get; } = status;
}

/// <summary>Samsung's tools in one tizen-studio folder.</summary>
public sealed record ToolSet(string Root, string Tizen, string Sdb, string Where);
