using System.Diagnostics;
using System.Security.Cryptography;
using System.Text.Json.Nodes;

namespace StormAmpPlayer;

/// <summary>
/// The app updating itself from the StormAmp server (2026-11-13; app.py /api/app/windows, the exe windows\publish.ps1
/// put there), as the Android app's Updater.kt: asked 2 minutes after it starts and every 6 hours (or Settings' Check for
/// Updates); a newer version is offered ("available": the page asks, and a Windows notification says so), downloaded when
/// the person says (checked against the server's size and SHA-256), then installed when they say (StormAmp restarts as
/// the new one) or when they Quit. Installing: the running exe renamed out of the way (Windows allows that), the new one
/// put in its place and started with --after-update (it waits for this one to finish, then deletes the old file).
/// </summary>
public sealed class Updater
{
    static readonly TimeSpan EVERY = TimeSpan.FromHours(6);
    readonly MainForm _f;
    readonly ServerApi _api;
    readonly string _dir = Path.Combine(Settings.DataDir, "update");
    readonly object _lock = new();
    volatile bool _busy;
    string _state = "idle", _name = "", _error = "";
    long _size;
    DateTime _last = DateTime.MinValue;
    string _toldOf = "";
    /// <summary>The update notification was clicked: the page asks now, even after a Later (updateAskDone).</summary>
    public volatile bool Asked;
    /// <summary>Where it's at, to the page (ppeUpdate).</summary>
    public event Action<string>? Status;

    public Updater(MainForm f, ServerApi api) { _f = f; _api = api; }

    /// <summary>The public half of private\release-signing\windows-app-key.pem (ECDSA P-256), which windows\publish.ps1
    /// signs each published version with (windows\sign_player.py). An update is only offered and installed when the
    /// server's description of it is signed with that key: the size and SHA-256 come over the same connection as the
    /// file (plain http at home), so on their own they'd prove only that it wasn't damaged, not who made it
    /// (audit 2026-11-17).</summary>
    public const string PublicKey = "MFkwEwYHKoZIzj0CAQYIKoZIzj0DAQcDQgAEARNhHF0plZoffIiDDGvBtOjOD4GFUsYBCG6lyAnXZmxnQPaKKz1pJGvWcY7++wMssYstl6eQ1MwjpeQDnXx+8w==";

    /// <summary>Is this version's description signed with <see cref="PublicKey"/>?</summary>
    public static bool Signed(string version, long size, string sha256, string signature)
    {
        try
        {
            using var key = ECDsa.Create();
            key.ImportSubjectPublicKeyInfo(Convert.FromBase64String(PublicKey), out _);
            var data = System.Text.Encoding.ASCII.GetBytes($"StormAmpPlayer|{version}|{size}|{sha256.ToLowerInvariant()}");
            return key.VerifyData(data, Convert.FromBase64String(signature), HashAlgorithmName.SHA256,
                                  DSASignatureFormat.Rfc3279DerSequence);
        }
        catch (FormatException) { return false; }
        catch (CryptographicException) { return false; }
    }

    public static string Installed => Application.ProductVersion.Split('+')[0];
    static Version V(string s) => Version.TryParse(s, out var v) ? v : new Version(0, 0);

    string ReadyFile(string v) => Path.Combine(_dir, $"StormAmpPlayer-{v}.exe");
    /// <summary>The version downloaded and checked, waiting to be installed, or null.</summary>
    string? Ready()
    {
        try
        {
            if (!Directory.Exists(_dir)) return null;
            foreach (var f in Directory.GetFiles(_dir, "StormAmpPlayer-*.exe"))
            {
                var v = Path.GetFileNameWithoutExtension(f)["StormAmpPlayer-".Length..];
                if (V(v) > V(Installed)) return v;
            }
        }
        catch { }
        return null;
    }

    /// <summary>{installed, state, name, error, asked, size, pc} (as Updater.kt's info, with the download's size).</summary>
    public string Info()
    {
        lock (_lock)
        {
            var ready = Ready();
            var st = ready != null && _state != "installing" && _state != "downloading" ? "ready" : _state;
            return new JsonObject
            {
                ["installed"] = Installed, ["state"] = st, ["name"] = st == "ready" ? ready : _name, ["error"] = _error,
                ["asked"] = Asked, ["size"] = _size, ["pc"] = true,
            }.ToJsonString();
        }
    }
    void Tell(string state, string name = "", string error = "")
    {
        lock (_lock) { _state = state; _name = name; _error = error; }
        Status?.Invoke(Info());
    }

    /// <summary>Now and then (the timer), or now (<paramref name="force"/>: Check for Updates); <paramref name="fetch"/>: download one found.</summary>
    public void Check(bool force = false, bool fetch = false)
    {
        if (_busy) { Status?.Invoke(Info()); return; }
        if (_api.Base.Length == 0) return;
        if (!force && DateTime.UtcNow - _last < EVERY) return;
        _busy = true;
        Tell("checking");
        Task.Run(async () =>
        {
            try
            {
                _last = DateTime.UtcNow;
                var r = await _api.Get("/api/app/windows") as JsonObject;
                var v = r?["version"]?.GetValue<string>() ?? "0";
                long size = r?["size"] is JsonValue sv && sv.TryGetValue<long>(out var sz) ? sz : 0;
                var sha = r?["sha256"]?.GetValue<string>() ?? "";
                _size = size;
                Directory.CreateDirectory(_dir);
                foreach (var f in Directory.GetFiles(_dir))   // (old ones, or installed)
                    if (!Path.GetFileName(f).StartsWith($"StormAmpPlayer-{v}.")) try { File.Delete(f); } catch { }
                if (V(v) <= V(Installed)) { Tell("current"); return; }
                if (!Signed(v, size, sha, r?["signature"]?.GetValue<string>() ?? ""))
                {
                    Tell("error", error: $"StormAmp offers version {v}, but it isn't signed with StormAmp's key, so it wasn't taken");
                    return;
                }
                if (Ready() == v) { Tell("ready"); return; }
                if (!fetch)
                {
                    Tell("available", v);
                    if (_toldOf != v && _f.Notify.On("update"))
                    {
                        _toldOf = v;
                        _f.Toast("StormAmp Player " + v + " is out", "Click to update (about " + Mb(size) + ").", ToolTipIcon.Info, "update");
                    }
                    return;
                }
                Tell("downloading", v);
                var part = Path.Combine(_dir, $"StormAmpPlayer-{v}.part");
                // (audit 4 Dec: the app closed after the download finished but before it was checked and renamed: the
                // whole file is there already, and asking for "the rest" got HTTP 416 every time after. A whole one
                // goes straight to the check below; one that's too long is thrown away and fetched again.)
                long hadPart = File.Exists(part) ? new FileInfo(part).Length : 0;
                if (size > 0 && hadPart > size) { File.Delete(part); hadPart = 0; }
                if (size <= 0 || hadPart != size)
                    await _api.Download("/api/app/windows.exe?v=" + Uri.EscapeDataString(v), part, _ => { });
                string sum;
                using (var fs = File.OpenRead(part)) sum = Convert.ToHexString(SHA256.HashData(fs));
                if (new FileInfo(part).Length != size || !sum.Equals(sha, StringComparison.OrdinalIgnoreCase))
                {
                    File.Delete(part);
                    throw new IOException("the download didn't match the server's copy");
                }
                File.Move(part, ReadyFile(v), true);
                Tell("ready");
            }
            catch (Exception e)
            {
                Tell("error", error: e is HttpRequestException { StatusCode: System.Net.HttpStatusCode.Unauthorized } ? "Sign in first"
                    : e is HttpRequestException h && h.StatusCode != null ? "StormAmp said " + e.Message
                    : e is HttpRequestException || e is TaskCanceledException ? "no connection to StormAmp" : e.Message);
            }
            finally { _busy = false; }
        });
    }
    static string Mb(long n) => n <= 0 ? "a few MB" : $"{Math.Max(1, Math.Round(n / 1048576.0))} MB";

    public void Download() => Check(force: true, fetch: true);

    /// <summary>The waiting update put in place of this exe: true if it was (then <paramref name="restart"/>: started).</summary>
    public bool Install(bool restart)
    {
        var v = Ready();
        if (v == null) return false;
        var exe = Environment.ProcessPath!;
        var old = exe + ".old";
        try
        {
            Tell("installing", v);
            if (File.Exists(old)) File.Delete(old);
            File.Move(exe, old);
            try { File.Copy(ReadyFile(v), exe); }
            catch { File.Move(old, exe); throw; }
            try { File.Delete(ReadyFile(v)); } catch { }
            if (restart) Process.Start(new ProcessStartInfo(exe, "--after-update") { UseShellExecute = false, WorkingDirectory = Path.GetDirectoryName(exe) });
            return true;
        }
        catch (Exception e)
        {
            Tell("error", error: e is UnauthorizedAccessException ? $"Windows won't let StormAmp change {Path.GetDirectoryName(exe)}: put the app in a folder of your own" : e.Message);
            return false;
        }
    }

    /// <summary>Installed by the setup (windows\setup.iss): its entry in Windows' Installed Apps says this version, the
    /// one it updated itself to.</summary>
    public static void NoteVersion()
    {
        try
        {
            using var k = Microsoft.Win32.Registry.CurrentUser.OpenSubKey(
                @"Software\Microsoft\Windows\CurrentVersion\Uninstall\{6E1F3C52-8A0B-4D7E-9C41-57A3B0F2D8E6}_is1", true);
            if (k?.GetValue("InstallLocation") is not string loc || k.GetValue("DisplayVersion") as string == Installed) return;
            if (!string.Equals(Path.GetFullPath(loc).TrimEnd('\\'), Path.GetDirectoryName(Environment.ProcessPath)!.TrimEnd('\\'), StringComparison.OrdinalIgnoreCase)) return;
            k.SetValue("DisplayVersion", Installed);
        }
        catch { }
    }

    /// <summary>Each start: the old version's file gone (an update installed at Quit leaves it); <paramref name="wait"/>
    /// (--after-update): once the old app's let go of it.</summary>
    public static void TidyAfterUpdate(bool wait)
    {
        var old = Environment.ProcessPath + ".old";
        for (int i = 0; i < (wait ? 40 : 1) && File.Exists(old); i++)
        {
            try { File.Delete(old); } catch { Thread.Sleep(500); }
        }
    }
}
