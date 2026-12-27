using System.Diagnostics;
using System.Runtime.InteropServices;
using System.Security.Cryptography;
using System.Text;
using System.Text.RegularExpressions;

namespace StormAmp.TvSign;

/// <summary>Samsung's command line tools (Tizen Studio's tizen and sdb): found where they are, or fetched.</summary>
public sealed partial class SamsungTv
{
    public sealed record InstallerFile(string Name, long Size, string Sha256);

    // Samsung's command line installers (download.tizen.org), and their size and SHA-256 as fetched on 27 Dec 2026
    // (samsungtv.py's INSTALLERS): anything else is never run. None for ARM: Samsung makes no Tizen Studio for it.
    static readonly InstallerFile WinInstaller = new("web-cli_Tizen_Studio_6.1_windows-64.exe", 295377744,
        "4055f0e4a30f34fd60b66b85aad4179d563b852419a8bdaea7cb924a040d0043");
    static readonly InstallerFile LinuxInstaller = new("web-cli_Tizen_Studio_6.1_ubuntu-64.bin", 280379318,
        "7f33fe09eda4eb5d50463cf997e8f676d455060720470070ae1932994413aaf4");
    const string InstallerBase = "https://download.tizen.org/sdk/Installer/tizen-studio_6.1/";
    public const string Licence = "https://developer.tizen.org/development/tizen-studio/download";

    static InstallerFile? Installer()
    {
        if (RuntimeInformation.OSArchitecture is not (Architecture.X64 or Architecture.X86)) return null;
        return OperatingSystem.IsWindows() ? WinInstaller : OperatingSystem.IsLinux() ? LinuxInstaller : null;
    }

    static bool Win => OperatingSystem.IsWindows();

    static ToolSet? ToolsIn(string? root, string where)
    {
        if (string.IsNullOrWhiteSpace(root)) return null;
        var tizen = Path.Combine(root, "tools", "ide", "bin", Win ? "tizen.bat" : "tizen");
        var sdb = Path.Combine(root, "tools", Win ? "sdb.exe" : "sdb");
        return File.Exists(tizen) && File.Exists(sdb) ? new ToolSet(root, tizen, sdb, where) : null;
    }

    IEnumerable<string> Homes()
    {
        var h = new List<string>(ExtraHomes);
        if (!LookAround) return h;
        var me = Environment.GetFolderPath(Environment.SpecialFolder.UserProfile);
        if (!string.IsNullOrEmpty(me)) h.Add(me);
        try
        {
            if (Win)
            {
                var users = Path.Combine((Environment.GetEnvironmentVariable("SystemDrive") ?? "C:") + Path.DirectorySeparatorChar, "Users");
                h.AddRange(Directory.GetDirectories(users));
            }
            else h.AddRange(Directory.GetDirectories("/home"));
        }
        catch (Exception e) when (e is IOException or UnauthorizedAccessException) { }
        return h;
    }

    List<(string where, string root)> Candidates()
    {
        var o = new List<(string, string)>();
        var chosen = Load().TizenPath.Trim();
        if (chosen.Length > 0) o.Add(("chosen", chosen));
        o.Add(("fetched", Own));
        if (!LookAround) return o;
        if (Win)
        {
            o.AddRange(Homes().Select(h => ("found", Path.Combine(h, "tizen-studio"))));
            foreach (var letter in "CDEFGHIJKLMNOPQRSTUVWXYZAB")
            {
                var drive = letter + ":\\";
                if (!Directory.Exists(drive)) continue;
                o.Add(("found", drive + "tizen-studio"));
                o.Add(("found", drive + "Tools\\tizen-studio"));
                o.Add(("found", drive + "Tizen\\tizen-studio"));
            }
        }
        else
        {
            o.AddRange(Homes().Select(h => ("found", Path.Combine(h, "tizen-studio"))));
            o.Add(("found", "/opt/tizen-studio"));
        }
        return o;
    }

    /// <summary>The Tizen tools to use, or null (<paramref name="where"/>: "chosen-missing" when the folder
    /// chosen hasn't got them).</summary>
    internal ToolSet? Tools(out string? where)
    {
        if (ToolsOverride is not null)
        {
            var t = ToolsOverride();
            where = t?.Where;
            return t;
        }
        var seen = new HashSet<string>(Win ? StringComparer.OrdinalIgnoreCase : StringComparer.Ordinal);
        foreach (var (w, root) in Candidates())
        {
            string key;
            try { key = Path.GetFullPath(root).TrimEnd('\\', '/'); } catch { continue; }
            if (!seen.Add(key)) continue;
            var t = ToolsIn(root, w);
            if (t is not null) { where = w; return t; }
            if (w == "chosen") { where = "chosen-missing"; return null; }
        }
        where = null;
        return null;
    }

    internal ToolSet? Tools() => Tools(out _);

    static TvSignException NoTools() =>
        new("Samsung's Tizen tools aren't on this computer yet: choose Get Tizen CLI first", 409);

    /// <summary>The Tizen tools' own data folder, as their sdk.info names it (else "&lt;folder&gt;-data" beside them).</summary>
    internal static string DataDirOf(string root)
    {
        try
        {
            var m = Regex.Match(File.ReadAllText(Path.Combine(root, "sdk.info")), @"TIZEN_SDK_DATA_PATH=(.+)");
            if (m.Success) return m.Groups[1].Value.Trim();
        }
        catch (Exception e) when (e is IOException or UnauthorizedAccessException) { }
        return root.TrimEnd('\\', '/') + "-data";
    }

    /// <summary>Run one of Samsung's tools: (exit code, everything it said). Nothing to type: stdin is closed.</summary>
    internal static (int rc, string text) Run(string exe, IEnumerable<string> args, int timeoutSec,
        string? input = null, IDictionary<string, string>? env = null)
    {
        var psi = new ProcessStartInfo(exe)
        {
            UseShellExecute = false, CreateNoWindow = true,
            RedirectStandardInput = true, RedirectStandardOutput = true, RedirectStandardError = true,
            StandardOutputEncoding = Encoding.UTF8, StandardErrorEncoding = Encoding.UTF8,
        };
        foreach (var a in args) psi.ArgumentList.Add(a);
        if (env is not null) foreach (var (k, v) in env) psi.Environment[k] = v;
        Process p;
        try { p = Process.Start(psi) ?? throw new TvSignException($"Samsung's {Path.GetFileName(exe)} wouldn't start", 500); }
        catch (System.ComponentModel.Win32Exception e) { throw new TvSignException($"Samsung's {Path.GetFileName(exe)} wouldn't start: {e.Message}", 500); }
        using (p)
        {
            var o = p.StandardOutput.ReadToEndAsync();
            var er = p.StandardError.ReadToEndAsync();
            try
            {
                if (input is not null) p.StandardInput.Write(input);
                p.StandardInput.Close();
            }
            catch (IOException) { }
            if (!p.WaitForExit(timeoutSec * 1000))
            {
                try { p.Kill(true); } catch { }
                var what = string.Join(' ', args.Take(2));
                throw new TvSignException($"Samsung's {Path.GetFileName(exe)} didn't answer in time ({what})", 504);
            }
            p.WaitForExit();
            Task.WaitAll([o, er], 10_000);
            return (p.ExitCode, (o.IsCompletedSuccessfully ? o.Result : "") + (er.IsCompletedSuccessfully ? er.Result : ""));
        }
    }

    (int rc, string text) Sdb(int timeoutSec, params string[] args)
    {
        var t = Tools() ?? throw NoTools();
        return Run(t.Sdb, args, timeoutSec);
    }

    // ---------------------------------------------------------------- getting Samsung's tools (Get Tizen CLI)
    public Task Fetch()
    {
        if (Installer() is null) throw new TvSignException("Samsung has no Tizen command line tools for this kind of computer", 409);
        return Job(FetchNow, "fetch");
    }

    static readonly HttpClient DownloadHttp = new(new SocketsHttpHandler { ConnectTimeout = TimeSpan.FromSeconds(20) })
        { Timeout = Timeout.InfiniteTimeSpan };

    void FetchNow()
    {
        var inst = Installer()!;
        Directory.CreateDirectory(_data);
        var part = Path.Combine(_data, inst.Name + ".part");
        Say("fetching", "Getting Samsung's Tizen command line tools…", progress: 0);
        long got = 0;
        using (var sha = IncrementalHash.CreateHash(HashAlgorithmName.SHA256))
        {
            using (var req = new HttpRequestMessage(HttpMethod.Get, InstallerBase + inst.Name))
            {
                req.Headers.TryAddWithoutValidation("User-Agent", "StormAmp");
                using var r = DownloadHttp.Send(req, HttpCompletionOption.ResponseHeadersRead);
                if (!r.IsSuccessStatusCode) throw new TvSignException($"Samsung's download site answered {(int)r.StatusCode}", 502);
                long total = r.Content.Headers.ContentLength ?? 0;
                using var s = r.Content.ReadAsStream();
                using var f = File.Create(part);
                var buf = new byte[1 << 16];
                int n;
                var last = DateTime.UtcNow;
                while (true)
                {
                    using var cts = new CancellationTokenSource(TimeSpan.FromSeconds(60));
                    n = s.ReadAsync(buf, cts.Token).AsTask().GetAwaiter().GetResult();
                    if (n <= 0) break;
                    f.Write(buf, 0, n);
                    sha.AppendData(buf, 0, n);
                    got += n;
                    if (got > inst.Size + (1 << 20))
                        throw new TvSignException("That download was bigger than Samsung's installer should be: stopped", 502);
                    if (total > 0) Progress((int)(got * 90 / total));
                }
            }
            if (got != inst.Size || Convert.ToHexString(sha.GetHashAndReset()).ToLowerInvariant() != inst.Sha256)
            {
                try { File.Delete(part); } catch (IOException) { }
                throw new TvSignException("Samsung's installer wasn't the file StormAmp expects (its size or SHA-256): nothing was run", 502);
            }
        }
        var exe = part[..^5];
        File.Move(part, exe, true);
        if (!Win) File.SetUnixFileMode(exe, UnixFileMode.UserRead | UnixFileMode.UserWrite | UnixFileMode.UserExecute);
        Say("fetching", "Installing Samsung's Tizen command line tools (a few minutes)…", progress: 92);
        var tmp = Own + ".new";
        DeleteDir(tmp);
        DeleteDir(tmp + "-data");
        var env = new Dictionary<string, string>();
        if (Win) env["__COMPAT_LAYER"] = "RunAsInvoker";     // (its own folder only: no administrator needed)
        (int rc, string text) ran;
        try { ran = Run(exe, ["--accept-license", tmp], 1800, "\n\n", env); }
        catch (TvSignException e) when (e.Status == 504)
        {
            throw new TvSignException("Samsung's installer didn't finish in half an hour: stopped", 504);
        }
        finally { try { File.Delete(exe); } catch (IOException) { } catch (UnauthorizedAccessException) { } }
        if (ToolsIn(tmp, "fetched") is null)
        {
            DeleteDir(tmp);
            throw new TvSignException("Samsung's installer didn't finish: " + LastLine(ran.text), 502);
        }
        // (its own data folder sits beside it as "<folder>-data", which sdk.info names: moved along with it)
        DeleteDir(Own);
        DeleteDir(Own + "-data");
        Directory.Move(tmp, Own);
        if (Directory.Exists(tmp + "-data")) Directory.Move(tmp + "-data", Own + "-data");
        var info = Path.Combine(Own, "sdk.info");
        try
        {
            var text = File.ReadAllText(info).Replace(tmp + "-data", Own + "-data").Replace(tmp, Own);
            File.WriteAllText(info, text);
        }
        catch (Exception e) when (e is IOException or UnauthorizedAccessException) { }
        Say("fetched", "Samsung's Tizen tools are ready", progress: 100);
    }

    static void DeleteDir(string d)
    {
        try { if (Directory.Exists(d)) Directory.Delete(d, true); }
        catch (Exception e) when (e is IOException or UnauthorizedAccessException)
        {
            // (a read-only file in it, as Samsung's installer leaves: made writable, then once more)
            try
            {
                foreach (var f in Directory.EnumerateFiles(d, "*", SearchOption.AllDirectories)) File.SetAttributes(f, FileAttributes.Normal);
                Directory.Delete(d, true);
            }
            catch (Exception e2) when (e2 is IOException or UnauthorizedAccessException) { }
        }
    }

    public void RemoveFetched()
    {
        if (Busy) throw new TvSignException("Still busy: wait for it to finish", 409);
        DeleteDir(Own);
        DeleteDir(Own + "-data");
        Tell();
    }

    public void SetPath(string? path)
    {
        path = (path ?? "").Trim().Trim('"');
        if (path.Length > 0)
        {
            if (path.Length > 400) throw new TvSignException("That path is too long");
            if (Path.GetFileName(path).ToLowerInvariant() is "tizen" or "tizen.bat" or "sdb" or "sdb.exe")
            {
                // (the tool itself given: its tizen-studio folder)
                path = Path.GetDirectoryName(path) ?? "";
                while (path.Length > 0 && Path.GetFileName(path).ToLowerInvariant() is "bin" or "ide" or "tools")
                    path = Path.GetDirectoryName(path) ?? "";
            }
            if (ToolsIn(path, "chosen") is null)
                throw new TvSignException("There's no Tizen Studio there: give the tizen-studio folder (with tools"
                                          + (Win ? "\\" : "/") + "sdb in it)");
        }
        var conf = Load();
        conf.TizenPath = path;
        Save(conf);
    }
}
