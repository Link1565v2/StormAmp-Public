using System.Formats.Asn1;
using System.Security.Cryptography;
using System.Security.Cryptography.X509Certificates;
using System.Text;
using System.Text.Json.Nodes;
using System.Text.RegularExpressions;
using System.Xml.Linq;

namespace StormAmp.TvSign;

/// <summary>The person's Samsung certificates: found, checked against their passwords, and saved as a profile
/// (the folder named, the two passwords in the secret store).</summary>
public sealed partial class SamsungTv
{
    public sealed record CertFolder(string Folder, string Name, List<string> Duids)
    {
        public JsonObject ToJson() => new()
        {
            ["folder"] = Folder, ["name"] = Name,
            ["duids"] = new JsonArray([.. Duids.Select(d => (JsonNode)JsonValue.Create(d)!)]),
        };
    }

    /// <summary>A folder with the two certificates in it, or null.</summary>
    internal static CertFolder? CertFolderAt(string folder)
    {
        Dictionary<string, string> names;
        try
        {
            names = Directory.EnumerateFiles(folder).Select(Path.GetFileName)
                .GroupBy(n => n!.ToLowerInvariant()).ToDictionary(g => g.Key, g => g.First()!);
        }
        catch (Exception e) when (e is IOException or UnauthorizedAccessException or ArgumentException or NotSupportedException) { return null; }
        if (!names.ContainsKey("author.p12") || !names.ContainsKey("distributor.p12")) return null;
        var duids = new List<string>();
        if (names.TryGetValue("device-profile.xml", out var dp))
        {
            try
            {
                duids = [.. XDocument.Load(Path.Combine(folder, dp)).Descendants()
                    .Where(e => e.Name.LocalName == "TestDevice").Select(e => e.Value.Trim()).Where(v => v.Length > 0).Take(50)];
            }
            catch (Exception e) when (e is IOException or System.Xml.XmlException or UnauthorizedAccessException) { }
        }
        var full = Path.GetFullPath(folder).TrimEnd('\\', '/');
        var name = Path.GetFileName(full);
        if (name.Length > 40) name = name[..40];
        return new CertFolder(full, name.Length > 0 ? name : "Samsung", duids);
    }

    /// <summary>Certificate folders this app can see: Samsung Certificate Manager's own place (SamsungCertificate in a
    /// home folder), those Tizen Studio's profiles point at, and a "Signing Keys" folder at the top of a drive.</summary>
    public List<CertFolder> DetectCerts()
    {
        var look = new List<string>();
        foreach (var h in Homes())
        {
            try { look.AddRange(Directory.GetDirectories(Path.Combine(h, "SamsungCertificate"))); }
            catch (Exception e) when (e is IOException or UnauthorizedAccessException) { }
        }
        // (Tizen Studio's own profiles: where the person's certificates already are, wherever that is)
        var roots = new HashSet<string>();
        if (ToolsOverride?.Invoke() is { } over) roots.Add(over.Root);
        foreach (var (w, r) in Candidates()) if (ToolsIn(r, w) is not null) roots.Add(r);
        foreach (var r in roots)
        {
            try
            {
                var x = XDocument.Load(Path.Combine(DataDirOf(r), "profile", "profiles.xml"));
                foreach (var item in x.Descendants("profileitem"))
                {
                    var k = (string?)item.Attribute("key") ?? "";
                    if (k.EndsWith("author.p12", StringComparison.OrdinalIgnoreCase) || k.EndsWith("distributor.p12", StringComparison.OrdinalIgnoreCase))
                        look.Add(Path.GetDirectoryName(k) ?? "");
                }
            }
            catch (Exception e) when (e is IOException or System.Xml.XmlException or UnauthorizedAccessException) { }
        }
        if (Win && LookAround)
        {
            foreach (var letter in "CDEFGHIJKLMNOPQRSTUVWXYZAB")
            {
                var top = letter + ":\\Signing Keys";
                if (!Directory.Exists(top)) continue;
                look.Add(top);
                try
                {
                    foreach (var a in Directory.GetDirectories(top))
                    {
                        look.Add(a);
                        try { look.AddRange(Directory.GetDirectories(a)); }
                        catch (Exception e) when (e is IOException or UnauthorizedAccessException) { }
                    }
                }
                catch (Exception e) when (e is IOException or UnauthorizedAccessException) { }
            }
        }
        var o = new List<CertFolder>();
        var seen = new HashSet<string>(Win ? StringComparer.OrdinalIgnoreCase : StringComparer.Ordinal);
        foreach (var f in look)
        {
            if (string.IsNullOrWhiteSpace(f)) continue;
            string key;
            try { key = Path.GetFullPath(f).TrimEnd('\\', '/'); } catch { continue; }
            if (!seen.Add(key)) continue;
            if (CertFolderAt(f) is { } c) o.Add(c);
        }
        return [.. o.Take(20)];
    }

    /// <summary>True/false whether the password opens this .p12, or null if it can't be told here (a file this
    /// can't read: then the packager's own error says it, as on the server without "cryptography").</summary>
    public static bool? Opens(string path, string password)
    {
        byte[] bytes;
        try { bytes = File.ReadAllBytes(path); }
        catch (Exception e) when (e is IOException or UnauthorizedAccessException) { return null; }
        var mac = Pkcs12Mac.Check(bytes, password);
        if (mac is not null) return mac;
        try
        {
            using var c = X509CertificateLoaderCompat.Load(bytes, password);
            return true;
        }
        catch (CryptographicException) { return null; }
    }

    public void SaveProfile(string? name, string? folder, string? authorPw, string? distPw)
    {
        name = OneSpace(name);
        folder = (folder ?? "").Trim().Trim('"');
        if (!NameRe.IsMatch(name)) throw new TvSignException("Give the certificates a short name (letters, numbers and spaces)");
        var c = folder.Length is > 0 and < 400 ? CertFolderAt(folder) : null;
        if (c is null)
            throw new TvSignException("That folder needs author.p12 and distributor.p12 in it (as Samsung's Certificate Manager makes them)");
        authorPw ??= "";
        distPw ??= "";
        var conf = Load();
        var old = conf.P(name);
        if (old is not null && SameFolder(old.Folder, c.Folder))
        {
            var (a, d) = Passwords(name);              // (keeping the saved ones)
            if (authorPw.Length == 0) authorPw = a;
            if (distPw.Length == 0) distPw = d;
        }
        if (authorPw.Length == 0 || distPw.Length == 0)
            throw new TvSignException("Type both passwords: the author certificate's and the distributor certificate's");
        foreach (var (which, f, pw) in new[] { ("author", "author.p12", authorPw), ("distributor", "distributor.p12", distPw) })
            if (Opens(Path.Combine(c.Folder, f), pw) == false)
                throw new TvSignException($"That password doesn't open the {which} certificate ({f})");
        _secrets.Write(SecretName(name, "author"), authorPw);
        _secrets.Write(SecretName(name, "dist"), distPw);
        conf = Load();
        var p = conf.P(name);
        if (p is null) conf.Profiles.Add(p = new Profile { Name = name });
        p.Folder = c.Folder;
        p.Duids = c.Duids;
        p.Since = Now();
        foreach (var t in conf.Tvs) if (t.Profile.Length == 0) t.Profile = name;
        Save(conf);
        ForgetBuilds();
    }

    static bool SameFolder(string a, string b) =>
        string.Equals(a.TrimEnd('\\', '/'), b.TrimEnd('\\', '/'), Win ? StringComparison.OrdinalIgnoreCase : StringComparison.Ordinal);

    public void ForgetProfile(string? name)
    {
        var conf = Load();
        if (conf.Profiles.RemoveAll(p => p.Name == name) == 0) throw new TvSignException("Those certificates aren't saved", 404);
        _secrets.Write(SecretName(name!, "author"), null);
        _secrets.Write(SecretName(name!, "dist"), null);
        foreach (var t in conf.Tvs) if (t.Profile == name) t.Profile = conf.Profiles.FirstOrDefault()?.Name ?? "";
        Save(conf);
        ForgetBuilds();
    }
}

/// <summary>X509Certificate2 from PKCS#12 bytes, not kept anywhere (net8.0 has no X509CertificateLoader yet).</summary>
static class X509CertificateLoaderCompat
{
    public static X509Certificate2 Load(byte[] bytes, string password) =>
#pragma warning disable SYSLIB0057
        new(bytes, password, OperatingSystem.IsWindows() ? X509KeyStorageFlags.EphemeralKeySet : X509KeyStorageFlags.DefaultKeySet);
#pragma warning restore SYSLIB0057
}

/// <summary>
/// A .p12's own password check, its MAC (RFC 7292: the key made from the password by PKCS#12's own derivation, then
/// an HMAC over the contents), so a wrong password is told from a file this can't read without opening any key.
/// True/false, or null when it can't be told (no MAC, or one of a kind this doesn't know).
/// </summary>
static class Pkcs12Mac
{
    public static bool? Check(byte[] pfx, string password)
    {
        try
        {
            var r = new AsnReader(pfx, AsnEncodingRules.BER);
            var top = r.ReadSequence();
            top.ReadInteger();                              // version 3
            var authSafe = top.ReadSequence();               // ContentInfo
            if (authSafe.ReadObjectIdentifier() != "1.2.840.113549.1.7.1") return null;   // (data: else signed, no password MAC)
            var explicit0 = authSafe.ReadSequence(new Asn1Tag(TagClass.ContextSpecific, 0));
            var content = explicit0.ReadOctetString();
            if (!top.HasData) return null;
            var macData = top.ReadSequence();
            var digestInfo = macData.ReadSequence();
            var alg = digestInfo.ReadSequence();
            var oid = alg.ReadObjectIdentifier();
            var digest = digestInfo.ReadOctetString();
            var salt = macData.ReadOctetString();
            int iterations = macData.HasData ? (int)macData.ReadInteger() : 1;
            if (iterations is < 1 or > 10_000_000) return null;
            (HashAlgorithmName h, int u, int v) = oid switch
            {
                "1.3.14.3.2.26" => (HashAlgorithmName.SHA1, 20, 64),
                "2.16.840.1.101.3.4.2.1" => (HashAlgorithmName.SHA256, 32, 64),
                "2.16.840.1.101.3.4.2.2" => (HashAlgorithmName.SHA384, 48, 128),
                "2.16.840.1.101.3.4.2.3" => (HashAlgorithmName.SHA512, 64, 128),
                _ => (default, 0, 0),
            };
            if (u == 0) return null;
            var key = Derive(h, u, v, password, salt, iterations, u);
            using var hmac = IncrementalHash.CreateHMAC(h, key);
            hmac.AppendData(content);
            return CryptographicOperations.FixedTimeEquals(hmac.GetHashAndReset(), digest);
        }
        catch (Exception e) when (e is AsnContentException or CryptographicException or ArgumentException or InvalidOperationException)
        {
            return null;
        }
    }

    /// <summary>RFC 7292 appendix B.2, ID 3 (a MAC key).</summary>
    static byte[] Derive(HashAlgorithmName h, int u, int v, string password, byte[] salt, int iterations, int n)
    {
        // the password as a BMPString with its two 0 bytes on the end
        var pw = new byte[(password.Length + 1) * 2];
        Encoding.BigEndianUnicode.GetBytes(password, 0, password.Length, pw, 0);
        byte[] Fill(byte[] src)
        {
            if (src.Length == 0) return [];
            var o = new byte[v * ((src.Length + v - 1) / v)];
            for (int i = 0; i < o.Length; i++) o[i] = src[i % src.Length];
            return o;
        }
        var d = Enumerable.Repeat((byte)3, v).ToArray();
        var I = Fill(salt).Concat(Fill(pw)).ToArray();
        var result = new List<byte>();
        while (result.Count < n)
        {
            var a = HashOf(h, d.Concat(I).ToArray());
            for (int i = 1; i < iterations; i++) a = HashOf(h, a);
            result.AddRange(a);
            if (result.Count >= n) break;
            var b = new byte[v];
            for (int i = 0; i < v; i++) b[i] = a[i % u];
            for (int j = 0; j < I.Length; j += v)
            {
                int carry = 1;
                for (int k = v - 1; k >= 0; k--)
                {
                    int sum = I[j + k] + b[k] + carry;
                    I[j + k] = (byte)sum;
                    carry = sum >> 8;
                }
            }
        }
        return [.. result.Take(n)];
    }

    static byte[] HashOf(HashAlgorithmName h, byte[] data) =>
        h == HashAlgorithmName.SHA1 ? SHA1.HashData(data)
        : h == HashAlgorithmName.SHA256 ? SHA256.HashData(data)
        : h == HashAlgorithmName.SHA384 ? SHA384.HashData(data)
        : SHA512.HashData(data);
}
