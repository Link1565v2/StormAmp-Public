using System.Diagnostics;
using System.IO.Compression;
using System.Security.Cryptography;
using System.Text;
using System.Text.RegularExpressions;

namespace StormAmp.TvSign;

/// <summary>
/// Signing the launcher with Samsung's packager (tizen package), exactly as samsungtv.py's _sign: a temporary folder
/// with only the launcher's own files, a temporary certificate profile ("StormAmpSign") with the person's two
/// certificates, and the passwords given to the packager without ever being on a command line:
/// - Windows: as Tizen's own password files (.pwd: a 4-byte length, then the password and a 0 byte encrypted with
///   DPAPI for this account, as `tizen security-profiles add` writes them), in the temporary folder.
/// - Linux: typed into the packager's own password prompts through a pseudo-terminal (util-linux `script`).
/// Tizen's default.profiles.path (tools/.tizen-cli-config) is pointed at the temporary profile while it signs, and put
/// back byte for byte afterwards (or taken away again, if it wasn't there), even if signing fails.
/// </summary>
public sealed partial class SamsungTv
{
    /// <summary>The temporary profile's name: never one of the person's own.</summary>
    public static string ProfileName { get; set; } = "StormAmpSign";
    static readonly object SignLock = new();

    void ForgetBuilds() => DeleteDir(Builds);

    string BuildKey(Profile p, string variant)
    {
        using var h = IncrementalHash.CreateHash(HashAlgorithmName.SHA256);
        h.AppendData(Encoding.UTF8.GetBytes($"{p.Name}|{variant}|{p.Folder}|{p.Since}"));
        foreach (var f in AppFiles.Append(Icons[variant]))
        {
            h.AppendData(Encoding.UTF8.GetBytes(f + "\0"));
            h.AppendData(SHA256.HashData(File.ReadAllBytes(Path.Combine(LauncherDir, f))));
        }
        foreach (var f in new[] { "author.p12", "distributor.p12" })
        {
            try
            {
                var fi = new FileInfo(Path.Combine(p.Folder, f));
                if (fi.Exists) h.AppendData(Encoding.UTF8.GetBytes($"{f}{fi.Length}{new DateTimeOffset(fi.LastWriteTimeUtc).ToUnixTimeSeconds()}"));
            }
            catch (IOException) { }
        }
        return Convert.ToHexString(h.GetHashAndReset())[..20].ToLowerInvariant();
    }

    /// <summary>The signed .wgt for this profile and kind of TV ("square": Tizen 6 and later; "wide": Tizen 5 and
    /// earlier, whose app bar tiles take icon-ru7100.png), made now if it isn't kept already.</summary>
    public string Build(string profile, string variant)
    {
        if (!LauncherOk()) throw new TvSignException("This app hasn't got the TV app's files from StormAmp yet: check it's signed in to your StormAmp server", 409);
        var p = Load().P(profile) ?? throw new TvSignException("Save the signing certificates first (Signing, above)", 409);
        var key = BuildKey(p, variant);
        var wgt = Path.Combine(Builds, key, "StormAmp.wgt");
        if (File.Exists(wgt)) return wgt;
        Say("signing", $"Signing the TV app ({(variant == "square" ? "Tizen 6 and later" : "Tizen 5")})…");
        var made = Sign(p, variant);
        Directory.CreateDirectory(Path.GetDirectoryName(wgt)!);
        File.Move(made, wgt, true);
        DeleteDir(Path.GetDirectoryName(made)!);
        return wgt;
    }

    string Sign(Profile prof, string variant)
    {
        var tools = Tools() ?? throw NoTools();
        var folder = prof.Folder;
        foreach (var f in new[] { "author.p12", "distributor.p12" })
            if (!File.Exists(Path.Combine(folder, f)))
                throw new TvSignException($"{f} isn't in {folder} any more: choose the certificates' folder again", 409);
        var (apw, dpw) = Passwords(prof.Name);
        if (apw.Length == 0 || dpw.Length == 0)
            throw new TvSignException("The certificates' passwords can't be read on this computer any more: save them again (Signing, above)", 409);
        var tmp = Path.Combine(Path.GetTempPath(), "stormamp-tvsign-" + Guid.NewGuid().ToString("N")[..12]);
        Directory.CreateDirectory(tmp);
        try
        {
            if (!Win) File.SetUnixFileMode(tmp, UnixFileMode.UserRead | UnixFileMode.UserWrite | UnixFileMode.UserExecute);
            string stage = Path.Combine(tmp, "app"), outDir = Path.Combine(tmp, "out");
            Directory.CreateDirectory(stage);
            Directory.CreateDirectory(outDir);
            foreach (var f in AppFiles) File.Copy(Path.Combine(LauncherDir, f), Path.Combine(stage, f));
            File.Copy(Path.Combine(LauncherDir, Icons[variant]), Path.Combine(stage, "icon.png"));
            string[] pw = ["", ""];
            if (Win)
            {
                var both = new[] { ("author.pwd", apw), ("distributor.pwd", dpw) };
                for (int i = 0; i < 2; i++)
                {
                    var path = Path.Combine(tmp, both[i].Item1);
                    File.WriteAllBytes(path, TizenPwd(both[i].Item2));
                    pw[i] = path;
                }
            }
            static string Q(string s) => s.Replace("&", "&amp;").Replace("\"", "&quot;").Replace("<", "&lt;");
            var xml = "<?xml version=\"1.0\" encoding=\"UTF-8\" standalone=\"no\"?>\n"
                + $"<profiles active=\"{ProfileName}\" version=\"3.1\">\n<profile name=\"{ProfileName}\">\n"
                + $"<profileitem ca=\"\" distributor=\"0\" key=\"{Q(Path.Combine(folder, "author.p12"))}\" password=\"{Q(pw[0])}\" rootca=\"\"/>\n"
                + $"<profileitem ca=\"\" distributor=\"1\" key=\"{Q(Path.Combine(folder, "distributor.p12"))}\" password=\"{Q(pw[1])}\" rootca=\"\"/>\n"
                + "<profileitem ca=\"\" distributor=\"2\" key=\"\" password=\"\" rootca=\"\"/>\n</profile>\n</profiles>\n";
            var profilesXml = Path.Combine(tmp, "profiles.xml");
            File.WriteAllText(profilesXml, xml, new UTF8Encoding(false));
            string[] args = ["package", "-t", "wgt", "-s", ProfileName, "-o", outDir, "--", stage];
            var clilog = Path.Combine(DataDirOf(tools.Root), "cli", "logs", "cli.log");
            long logged = 0;
            try { logged = new FileInfo(clilog).Exists ? new FileInfo(clilog).Length : 0; } catch (IOException) { }
            int rc;
            string text;
            lock (SignLock)
            {
                using (new ProfilesPath(tools.Root, profilesXml))
                    (rc, text) = Win ? Run(tools.Tizen, args, 300) : RunPty(tools.Tizen, args, apw, dpw, 300);
            }
            text = Scrub(text, apw, dpw);           // (a terminal can say back what was typed: never in a message)
            var wgt = Path.Combine(outDir, "StormAmp.wgt");
            bool signed = false;
            if (rc == 0 && File.Exists(wgt))
            {
                // (Samsung's packager makes an unsigned package, and says it went well, when it can't use the
                // profile: a TV refuses that, so it's never kept)
                signed = IsSigned(wgt);
                if (!signed)
                    throw new TvSignException("Samsung's packager didn't sign it (it couldn't use the certificates): "
                                              + "check the certificates' folder, and save the passwords again", 502);
            }
            if (rc != 0 || !signed)
            {
                try                                  // (what it wrote to its own log meanwhile: "An error has occurred" says little)
                {
                    using var f = new FileStream(clilog, FileMode.Open, FileAccess.Read, FileShare.ReadWrite | FileShare.Delete);
                    f.Seek(f.Length >= logged ? logged : 0, SeekOrigin.Begin);
                    var buf = new byte[200_000];
                    int n = f.Read(buf, 0, buf.Length);
                    text += "\n" + Encoding.UTF8.GetString(buf, 0, n);
                }
                catch (Exception e) when (e is IOException or UnauthorizedAccessException) { }
                text = Scrub(text, apw, dpw);
                var low = text.ToLowerInvariant();
                if (low.Contains("invaild password") || low.Contains("invalid password"))
                    throw new TvSignException("Samsung's packager says a certificate password is wrong: save them again (Signing, above)", 409);
                var m = Regex.Match(text, @"CertificationException: ([^\r\n]{1,160})");
                if (m.Success) throw new TvSignException("Samsung's packager couldn't use the certificates: " + m.Groups[1].Value, 409);
                if (low.Contains("password") && (low.Contains("invalid") || low.Contains("incorrect") || low.Contains("wrong") || low.Contains("mac")))
                    throw new TvSignException("Samsung's packager says a certificate password is wrong: save them again (Signing, above)", 409);
                throw new TvSignException("Signing didn't work: " + LastLine(text), 502);
            }
            var keep = Path.Combine(Path.GetTempPath(), "stormamp-tvwgt-" + Guid.NewGuid().ToString("N")[..12]);
            Directory.CreateDirectory(keep);
            File.Move(wgt, Path.Combine(keep, "StormAmp.wgt"));
            return Path.Combine(keep, "StormAmp.wgt");
        }
        finally { DeleteDir(tmp); }
    }

    internal static bool IsSigned(string wgt)
    {
        try
        {
            using var z = ZipFile.OpenRead(wgt);
            var names = z.Entries.Select(e => e.FullName).ToHashSet();
            return names.Contains("author-signature.xml") && names.Contains("signature1.xml");
        }
        catch (Exception e) when (e is InvalidDataException or IOException) { return false; }
    }

    static string Scrub(string text, params string[] secrets)
    {
        foreach (var s in secrets) if (s.Length > 0) text = text.Replace(s, "•••");
        return text;
    }

    /// <summary>A password as Tizen's own .pwd file has it (Windows): a 4-byte length, then the password and a 0 byte
    /// encrypted with DPAPI for this account, no extra entropy.</summary>
    internal static byte[] TizenPwd(string password)
    {
        if (!OperatingSystem.IsWindows()) throw new PlatformNotSupportedException();
        var blob = ProtectedData.Protect(Encoding.UTF8.GetBytes(password + "\0"), null, DataProtectionScope.CurrentUser);
        var o = new byte[4 + blob.Length];
        BitConverter.TryWriteBytes(o.AsSpan(0, 4), blob.Length);
        if (!BitConverter.IsLittleEndian) o.AsSpan(0, 4).Reverse();
        blob.CopyTo(o, 4);
        return o;
    }

    /// <summary>Tizen's default.profiles.path (tools/.tizen-cli-config, a Java properties file) pointed at a path for
    /// the time being, and put back byte for byte after, as was.</summary>
    internal sealed class ProfilesPath : IDisposable
    {
        readonly string _file;
        readonly byte[]? _was;

        public ProfilesPath(string root, string path)
        {
            _file = Path.Combine(root, "tools", ".tizen-cli-config");
            _was = File.Exists(_file) ? File.ReadAllBytes(_file) : null;
            // (a file without Tizen's own first line is ignored, and replaced with its defaults: so one made here has it)
            var text = _was is { Length: > 0 } ? Encoding.Latin1.GetString(_was) : "#This is generated by Tizen CLI! (1.2)\n";
            var esc = path.Replace("\\", "\\\\").Replace(":", "\\:").Replace("=", "\\=");
            esc = string.Concat(esc.Select(c => c < 128 ? c.ToString() : $"\\u{(int)c:x4}"));    // (Java's own way for other letters)
            var line = "default.profiles.path=" + esc;
            var re = new Regex(@"^default\.profiles\.path=.*$", RegexOptions.Multiline);
            // (a CRLF file keeps its \r: the line is matched up to it)
            var re2 = new Regex(@"^default\.profiles\.path=[^\r\n]*", RegexOptions.Multiline);
            text = re.IsMatch(text) ? re2.Replace(text, _ => line) : text + (text.EndsWith('\n') ? "" : "\n") + line + "\n";
            var bytes = Encoding.Latin1.GetBytes(text);
            File.WriteAllBytes(_file, bytes);
        }

        public void Dispose()
        {
            try
            {
                if (_was is null) File.Delete(_file);
                else File.WriteAllBytes(_file, _was);
            }
            catch (Exception e) when (e is IOException or UnauthorizedAccessException) { }
        }
    }

    static string? ScriptCommand()
    {
        foreach (var p in new[] { "/usr/bin/script", "/bin/script" }) if (File.Exists(p)) return p;
        foreach (var d in (Environment.GetEnvironmentVariable("PATH") ?? "").Split(':'))
            if (d.Length > 0 && File.Exists(Path.Combine(d, "script"))) return Path.Combine(d, "script");
        return null;
    }

    static string ShQuote(string s) => "'" + s.Replace("'", "'\\''") + "'";

    /// <summary>Run Samsung's packager under a pseudo-terminal, answering its password prompts (Linux): util-linux's
    /// `script` gives it one, with what's written here as its keyboard. The passwords are never on a command line.</summary>
    internal static (int rc, string text) RunPty(string exe, string[] args, string apw, string dpw, int timeoutSec)
    {
        var script = ScriptCommand()
            ?? throw new TvSignException("Signing on Linux needs the `script` command (from util-linux), which isn't on this computer: "
                                         + "install util-linux, then try again", 500);
        // (no echo: what's typed isn't said back)
        var cmd = "stty -echo 2>/dev/null; exec " + ShQuote(exe) + " " + string.Join(" ", args.Select(ShQuote));
        var psi = new ProcessStartInfo(script)
        {
            UseShellExecute = false, CreateNoWindow = true,
            RedirectStandardInput = true, RedirectStandardOutput = true, RedirectStandardError = true,
        };
        psi.ArgumentList.Add("-qec");
        psi.ArgumentList.Add(cmd);
        psi.ArgumentList.Add("/dev/null");
        psi.Environment["SHELL"] = "/bin/sh";
        psi.Environment.Remove("PROMPT_COMMAND");
        Process p;
        try { p = Process.Start(psi) ?? throw new TvSignException("Samsung's tizen wouldn't start", 500); }
        catch (System.ComponentModel.Win32Exception e) { throw new TvSignException("Samsung's tizen wouldn't start: " + e.Message, 500); }
        using (p)
        {
            var buf = new StringBuilder();
            var gate = new object();
            async Task Pump(Stream s)
            {
                var b = new byte[4096];
                var dec = Encoding.UTF8.GetDecoder();
                var chars = new char[8192];
                int n;
                while ((n = await s.ReadAsync(b)) > 0)
                {
                    int c = dec.GetChars(b, 0, n, chars, 0);
                    lock (gate) buf.Append(chars, 0, c);
                }
            }
            var o = Task.Run(() => Pump(p.StandardOutput.BaseStream));
            var er = Task.Run(() => Pump(p.StandardError.BaseStream));
            int said = 0;
            var end = DateTime.UtcNow.AddSeconds(timeoutSec);
            try
            {
                while (!p.HasExited)
                {
                    if (DateTime.UtcNow > end)
                    {
                        try { p.Kill(true); } catch { }
                        throw new TvSignException("Samsung's packager didn't finish in time", 504);
                    }
                    string tail;
                    lock (gate) tail = buf.ToString(said, buf.Length - said).ToLowerInvariant();
                    string? answer = null;
                    if (Regex.IsMatch(tail, @"author password:\s*$")) answer = apw;
                    else if (Regex.IsMatch(tail, @"distributor\d? password:\s*$")) answer = dpw;
                    else if (Regex.IsMatch(tail, @"\(n\)\s*\?\s*$")) answer = "n";
                    if (answer is not null)
                    {
                        lock (gate) said = buf.Length;
                        try { p.StandardInput.Write(answer + "\n"); p.StandardInput.Flush(); }
                        catch (IOException) { }
                    }
                    p.WaitForExit(100);
                }
                p.WaitForExit();
                Task.WaitAll([o, er], 10_000);
            }
            finally
            {
                try { p.StandardInput.Close(); } catch { }
            }
            lock (gate) return (p.ExitCode, buf.ToString());
        }
    }
}
